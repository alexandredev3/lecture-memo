(() => {
  if (globalThis.__lectureMemoInjected) return;
  globalThis.__lectureMemoInjected = true;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function pickVideo() {
    const videos = [...document.querySelectorAll("video")].filter((v) => v.readyState > 0);
    const area = (v) => v.clientWidth * v.clientHeight;
    // Prefer the one that is playing, then the biggest (ads and previews are small).
    return videos.sort((a, b) => Number(a.paused) - Number(b.paused) || area(b) - area(a))[0] ?? null;
  }

  // Panda Video plays in a cross-origin iframe the extension can't enter, but the player takes
  // commands and reports its state over postMessage: https://docs.pandavideo.com/reference/send-events
  const PANDA_ORIGIN = /^https:\/\/[^/]+\.pandavideo\.com(\.br)?$/;
  const PANDA_REPLY_MS = 750;
  const panda = { currentTime: null, playbackRate: 1, paused: true, reported: false };
  const pandaListeners = new Set();
  const pandaTimeOf = (data) => data.currentTime ?? data.playerData?.currentTime;

  window.addEventListener("message", (event) => {
    const data = event.data;
    if (!PANDA_ORIGIN.test(event.origin) || typeof data?.message !== "string") return;
    const time = pandaTimeOf(data);
    if (typeof time === "number") panda.currentTime = time;
    // panda_allData follows every event with the whole player state.
    if (data.playerData) {
      panda.paused = Boolean(data.playerData.paused);
      panda.playbackRate = data.playerData.speed?.selected ?? 1;
      panda.reported = true;
    }
    for (const listener of pandaListeners) listener(data);
  });

  /** Resolves with the next Panda message that passes `test`, or null after `ms`. */
  function nextPandaMessage(test, ms) {
    return new Promise((resolve) => {
      const done = (data) => {
        clearTimeout(timer);
        pandaListeners.delete(listener);
        resolve(data);
      };
      const listener = (data) => test(data) && done(data);
      const timer = setTimeout(() => done(null), ms);
      pandaListeners.add(listener);
    });
  }

  function pandaFrame() {
    const area = (f) => f.clientWidth * f.clientHeight;
    return (
      [...document.querySelectorAll('iframe[src*=".pandavideo.com"]')].sort((a, b) => area(b) - area(a))[0] ?? null
    );
  }

  async function pandaTime() {
    // Nothing has arrived since this script was injected. A playing video reports within 250 ms.
    if (!panda.reported) await nextPandaMessage((data) => data.playerData !== undefined, PANDA_REPLY_MS * 2);
    if (panda.currentTime === null) return null;
    return { currentTime: panda.currentTime, playbackRate: panda.playbackRate, paused: panda.paused };
  }

  /** A player that is still loading ignores commands, so this repeats the jump until it reports the new position. */
  async function seekPanda(frame, time, deadline) {
    const origin = new URL(frame.src).origin;
    const send = (command) => frame.contentWindow?.postMessage(command, origin);
    do {
      send({ type: "currentTime", parameter: time });
      if (await nextPandaMessage((data) => Math.abs(pandaTimeOf(data) - time) < 1.5, PANDA_REPLY_MS)) {
        send({ type: "play" });
        return true;
      }
    } while (performance.now() < deadline);
    return false;
  }

  /** Jumps to `time`, waiting up to `timeoutMs` for a page that is still loading its player. */
  async function seekTo(time, timeoutMs) {
    const deadline = performance.now() + timeoutMs;
    for (;;) {
      const video = pickVideo();
      if (video) {
        video.currentTime = time;
        video.play().catch(() => {});
        return true;
      }
      const frame = pandaFrame();
      if (frame && (await seekPanda(frame, time, deadline))) return true;
      if (performance.now() >= deadline) return false;
      await sleep(250);
    }
  }

  function setPlaying(play) {
    const video = pickVideo();
    if (video) {
      if (play) video.play().catch(() => {});
      else video.pause();
      return { ok: true, time: video.currentTime };
    }
    const frame = pandaFrame();
    if (!frame) return null;
    frame.contentWindow?.postMessage({ type: play ? "play" : "pause" }, new URL(frame.src).origin);
    return { ok: true, time: panda.currentTime };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "lecture-memo:get-time") {
      const video = pickVideo();
      if (video) {
        sendResponse({ currentTime: video.currentTime, playbackRate: video.playbackRate, paused: video.paused });
        return false;
      }
      // No player in this frame: stay quiet so the frame that has one can answer.
      if (!pandaFrame()) return false;
      pandaTime().then(sendResponse);
      return true;
    }

    if (message?.type === "lecture-memo:get-url") {
      sendResponse(location.href);
      return false;
    }

    if (message?.type === "lecture-memo:seek") {
      const top = window === window.top;
      // Only the top frame waits for a player and reports failure. Other frames answer only when they have one.
      if (!top && !pickVideo() && !pandaFrame()) return false;
      seekTo(Math.max(0, message.time), top ? (message.timeoutMs ?? 0) : 0).then((ok) => {
        if (ok || top) sendResponse({ ok });
      });
      return true;
    }

    if (message?.type === "lecture-memo:playback") {
      // Frames without a player stay quiet so the frame that has one can answer.
      const result = setPlaying(message.play === true);
      if (result) sendResponse(result);
      return false;
    }

    return false;
  });
})();
