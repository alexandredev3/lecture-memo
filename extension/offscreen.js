// Offscreen document: captures the tab's audio, cuts it into ~30 s chunks at quiet moments,
// and sends each one (16 kHz WAV) to the companion server for transcription.
import { SERVER_URL } from "./config.js";

const TARGET_RATE = 16000;
const MIN_CHUNK_SECONDS = 24;
const MAX_CHUNK_SECONDS = 30;
const MIN_FINAL_CHUNK_SECONDS = 2;
const SILENT_CHUNK_RMS = 0.002; // a paused video: nothing worth transcribing
const RETRY_DELAYS_MS = [2000, 5000, 15000];

let recording = null;

const handlers = { start, stop, pause, resume };

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.target !== "offscreen") return false;
  const handler = handlers[message.type];
  if (!handler) return false;
  handler(message).then(sendResponse, (error) => sendResponse({ error: error?.message ?? String(error) }));
  return true;
});

function toBackground(message) {
  return chrome.runtime.sendMessage({ target: "background", ...message }).catch(() => null);
}

async function start({ streamId, sessionId }) {
  if (recording) throw new Error("Already capturing a tab");

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: streamId } },
    video: false,
  });
  const context = new AudioContext();
  if (context.state === "suspended") await context.resume();
  const source = context.createMediaStreamSource(stream);
  // Capturing a tab mutes it. Route the audio back out so the lecture stays audible.
  source.connect(context.destination);

  await context.audioWorklet.addModule("pcm-worklet.js");
  const capture = new AudioWorkletNode(context, "pcm-capture");
  source.connect(capture);
  capture.connect(context.destination); // writes silence; keeps the node in the render graph

  const r = {
    sessionId,
    stream,
    context,
    capture,
    sampleRate: context.sampleRate,
    blocks: [],
    levels: [],
    frames: 0,
    chunkIndex: 0,
    chunkStart: 0,
    chunkVideo: await askVideoTime(),
    videoAsks: 0,
    paused: false,
    queue: Promise.resolve(),
    stats: { sent: 0, done: 0, skipped: 0, failed: 0, lastText: "", error: null },
  };
  recording = r;

  capture.port.onmessage = (event) => onBlock(r, event.data);
  stream.getAudioTracks()[0]?.addEventListener("ended", async () => {
    // The tab was closed or navigated away. (stop() itself never fires "ended".)
    await stop();
    toBackground({ type: "stopped", sessionId, reason: "tab-ended" });
  });
  return { ok: true };
}

async function stop() {
  const r = recording;
  if (!r) return { ok: true };
  recording = null;
  r.capture.port.onmessage = null;
  flush(r);
  r.stream.getTracks().forEach((track) => track.stop());
  await r.context.close();
  await r.queue; // let the last chunks finish transcribing
  return { ok: true, sessionId: r.sessionId };
}

/**
 * Ends the chunk and drops the audio until resume(). The capture stays open, so the tab keeps
 * playing through the AudioContext, and resuming needs no new stream ID from a click in the popup.
 */
async function pause() {
  const r = recording;
  if (!r) throw new Error("Not capturing a tab");
  if (r.paused) return { ok: true };
  r.paused = true;
  flush(r);
  return { ok: true };
}

async function resume() {
  const r = recording;
  if (!r) throw new Error("Not capturing a tab");
  if (!r.paused) return { ok: true };
  // The video may have moved while paused, so the next chunk asks where it is now.
  r.chunkVideo = null;
  askChunkVideo(r, 0);
  r.paused = false;
  return { ok: true };
}

function onBlock(r, block) {
  if (recording !== r || r.paused) return;
  r.blocks.push(block);
  r.levels.push(rms(block));
  r.frames += block.length;
  if (r.frames / r.sampleRate >= MAX_CHUNK_SECONDS) emit(r, quietestCut(r));
}

/** Index of the block to end the chunk after: the quietest one past MIN_CHUNK_SECONDS. */
function quietestCut(r) {
  let frames = 0;
  let best = r.blocks.length;
  let bestLevel = Infinity;
  for (let i = 0; i < r.blocks.length; i++) {
    frames += r.blocks[i].length;
    if (frames / r.sampleRate >= MIN_CHUNK_SECONDS && r.levels[i] < bestLevel) {
      best = i + 1;
      bestLevel = r.levels[i];
    }
  }
  return best;
}

/**
 * Ends the chunk with everything buffered. Under 2 seconds isn't worth transcribing, but it still
 * counts as listening time.
 */
function flush(r) {
  if (r.frames / r.sampleRate >= MIN_FINAL_CHUNK_SECONDS) {
    emit(r, r.blocks.length);
    return;
  }
  r.chunkStart += r.frames / r.sampleRate;
  r.blocks = [];
  r.levels = [];
  r.frames = 0;
}

/** Sends blocks[0, end) as one chunk and keeps the rest for the next one. */
function emit(r, end) {
  const head = r.blocks.slice(0, end);
  const headFrames = head.reduce((sum, b) => sum + b.length, 0);
  const meta = {
    index: r.chunkIndex++,
    captureTime: r.chunkStart,
    duration: headFrames / r.sampleRate,
    video: r.chunkVideo,
  };

  r.blocks = r.blocks.slice(end);
  r.levels = r.levels.slice(end);
  r.frames -= headFrames;
  r.chunkStart += meta.duration;
  r.chunkVideo = null;

  if (recording === r && !r.paused) askChunkVideo(r, r.frames / r.sampleRate);

  const samples = concat(head, headFrames);
  r.stats.sent++;
  report(r);
  r.queue = r.queue.then(() => upload(r, samples, meta));
}

async function upload(r, samples, meta) {
  if (rms(samples) < SILENT_CHUNK_RMS) {
    r.stats.skipped++;
    r.stats.done++;
    report(r);
    return;
  }

  const wav = encodeWav(await resample(samples, r.sampleRate, TARGET_RATE), TARGET_RATE);
  const params = new URLSearchParams({
    index: String(meta.index),
    captureTime: meta.captureTime.toFixed(2),
    duration: meta.duration.toFixed(2),
  });
  if (meta.video) {
    params.set("videoTime", meta.video.currentTime.toFixed(2));
    params.set("rate", String(meta.video.playbackRate));
  }

  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(`${SERVER_URL}/sessions/${r.sessionId}/chunks?${params}`, {
        method: "POST",
        headers: { "Content-Type": "audio/wav" },
        body: wav,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `Server returned ${res.status}`);
      r.stats.done++;
      r.stats.lastText = body.text || r.stats.lastText;
      r.stats.error = null;
      report(r);
      return;
    } catch (error) {
      if (attempt >= RETRY_DELAYS_MS.length) {
        r.stats.failed++;
        r.stats.done++;
        r.stats.error = error?.message ?? String(error);
        report(r);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
    }
  }
}

function report(r) {
  toBackground({ type: "progress", sessionId: r.sessionId, ...r.stats });
}

/**
 * Asks where the video is for the next chunk. It's now at the end of the `carried` seconds of
 * buffered audio, so step back to where the chunk starts.
 */
function askChunkVideo(r, carried) {
  // An answer that arrives after a newer ask, from a resume, is out of date.
  const ask = ++r.videoAsks;
  askVideoTime().then((video) => {
    if (video && ask === r.videoAsks)
      r.chunkVideo = { ...video, currentTime: Math.max(0, video.currentTime - carried * video.playbackRate) };
  });
}

async function askVideoTime() {
  const reply = await toBackground({ type: "video-time" });
  return reply && typeof reply.currentTime === "number" ? reply : null;
}

function rms(samples) {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / Math.max(1, samples.length));
}

function concat(blocks, frames) {
  const out = new Float32Array(frames);
  let offset = 0;
  for (const block of blocks) {
    out.set(block, offset);
    offset += block.length;
  }
  return out;
}

/** Resamples with the browser's own resampler (proper anti-aliasing, no hand-rolled filter). */
async function resample(samples, fromRate, toRate) {
  if (fromRate === toRate) return samples;
  const offline = new OfflineAudioContext(1, Math.ceil((samples.length * toRate) / fromRate), toRate);
  const buffer = offline.createBuffer(1, samples.length, fromRate);
  buffer.copyToChannel(samples, 0);
  const source = offline.createBufferSource();
  source.buffer = buffer;
  source.connect(offline.destination);
  source.start();
  return (await offline.startRendering()).getChannelData(0);
}

function encodeWav(samples, rate) {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (offset, s) => [...s].forEach((ch, i) => view.setUint8(offset + i, ch.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([view], { type: "audio/wav" });
}
