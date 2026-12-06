// Service worker: owns the recording state and the offscreen document that captures audio.
import { isYouTube, lectureKey, postJson } from "./config.js";

const OFFSCREEN_URL = "offscreen.html";
const IDLE = { recording: null, lastSessionId: null };

const SEEK_IN_PLACE_MS = 2500; // the player is already loaded
const SEEK_AFTER_OPEN_MS = 20000; // a page we just opened still has to load its player
const PAGE_LOAD_MS = 30000;

async function getState() {
  const { state } = await chrome.storage.session.get("state");
  return state ?? IDLE;
}

let stateWrites = Promise.resolve();

/**
 * Applies one change at a time. Pausing makes the offscreen document send a chunk, and that
 * chunk's progress report would otherwise write back the recording from before the pause.
 */
function setState(patch) {
  const write = stateWrites.then(async () => {
    const current = await getState();
    const state = { ...current, ...(typeof patch === "function" ? patch(current) : patch) };
    await chrome.storage.session.set({ state });
    return state;
  });
  stateWrites = write.catch(() => {});
  return write;
}

/** Changes the recording, if `sessionId` is still the one in progress. */
function updateRecording(sessionId, change) {
  return setState(({ recording }) =>
    recording?.sessionId === sessionId ? { recording: { ...recording, ...change(recording) } } : {},
  );
}

async function showBadge({ paused }) {
  await chrome.action.setBadgeBackgroundColor({ color: paused ? "#5f6368" : "#d93025" });
  await chrome.action.setBadgeText({ text: paused ? "||" : "REC" });
}

async function hasOffscreen() {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
  return contexts.length > 0;
}

async function ensureOffscreen() {
  if (await hasOffscreen()) return;
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    reasons: ["USER_MEDIA"],
    justification: "Capture the lecture tab's audio so it can be transcribed on this computer.",
  });
}

async function closeOffscreen() {
  if (await hasOffscreen()) await chrome.offscreen.closeDocument();
}

function toOffscreen(message) {
  return chrome.runtime.sendMessage({ target: "offscreen", ...message });
}

/** Returns false without access to the page: timestamps then fall back to listening time. */
async function injectContentScript(tabId) {
  // Every frame we're allowed into, since lecture players often sit in an iframe.
  try {
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ["content.js"] });
    return true;
  } catch {
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
      return true;
    } catch {
      return false;
    }
  }
}

async function start({ tabId, streamId, title, url, language }) {
  if ((await getState()).recording) throw new Error("Already listening to a tab. Stop that first.");

  const session = await postJson("/sessions", { title, url, tabId, language });
  await injectContentScript(tabId);
  await ensureOffscreen();
  await setState({
    recording: {
      tabId,
      sessionId: session.id,
      title,
      url,
      startedAt: Date.now(),
      // Paused time doesn't count as listening: the popup's clock leaves it out, like the chunks do.
      pausedAt: null,
      pausedMs: 0,
      sent: 0,
      done: 0,
      skipped: 0,
      failed: 0,
      lastText: "",
      error: null,
    },
  });

  const reply = await toOffscreen({ type: "start", streamId, sessionId: session.id });
  if (!reply || reply.error) {
    await finish(session.id);
    throw new Error(reply?.error ?? "Could not start capturing the tab");
  }
  await showBadge({ paused: false });
  return { sessionId: session.id };
}

async function pause() {
  const { recording } = await getState();
  if (!recording) throw new Error("Not listening to a tab.");
  if (recording.pausedAt !== null) return {};
  const reply = await toOffscreen({ type: "pause" });
  if (!reply || reply.error) throw new Error(reply?.error ?? "Could not pause the capture");
  const state = await updateRecording(recording.sessionId, () => ({ pausedAt: Date.now() }));
  if (state.recording?.sessionId === recording.sessionId) await showBadge({ paused: true });
  return {};
}

async function resume() {
  const { recording } = await getState();
  if (!recording) throw new Error("Not listening to a tab.");
  if (recording.pausedAt === null) return {};
  const reply = await toOffscreen({ type: "resume" });
  if (!reply || reply.error) throw new Error(reply?.error ?? "Could not resume the capture");
  const state = await updateRecording(recording.sessionId, (current) =>
    current.pausedAt === null ? {} : { pausedAt: null, pausedMs: current.pausedMs + Date.now() - current.pausedAt },
  );
  if (state.recording?.sessionId === recording.sessionId) await showBadge({ paused: false });
  return {};
}

async function stop() {
  const { recording } = await getState();
  if (!recording) return { sessionId: null };
  try {
    if (await hasOffscreen()) await toOffscreen({ type: "stop" });
  } finally {
    await finish(recording.sessionId);
  }
  return { sessionId: recording.sessionId };
}

async function finish(sessionId) {
  await closeOffscreen();
  await setState({ recording: null, lastSessionId: sessionId });
  await chrome.action.setBadgeText({ text: "" });
}

/** The popup asks on open; clears a recording whose offscreen document is gone. */
async function status() {
  const state = await getState();
  if (state.recording && !(await hasOffscreen())) {
    await finish(state.recording.sessionId);
    return getState();
  }
  return state;
}

async function progress(message) {
  const { sent, done, skipped, failed, lastText, error } = message;
  await updateRecording(message.sessionId, () => ({ sent, done, skipped, failed, lastText, error }));
  return {};
}

async function stopped(message) {
  const { recording } = await getState();
  if (recording?.sessionId === message.sessionId) await finish(message.sessionId);
  return {};
}

async function videoTime() {
  const { recording } = await getState();
  if (!recording) return null;
  try {
    return (await chrome.tabs.sendMessage(recording.tabId, { type: "lecture-memo:get-time" })) ?? null;
  } catch {
    return null; // no content script or no <video> in the page
  }
}

/** Resolves true once the tab has finished loading, false if it closes or takes too long. */
function tabLoaded(tabId) {
  return new Promise((resolve) => {
    const finish = (loaded) => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
      resolve(loaded);
    };
    const onUpdated = (id, change) => id === tabId && change.status === "complete" && finish(true);
    const onRemoved = (id) => id === tabId && finish(false);
    const timer = setTimeout(() => finish(false), PAGE_LOAD_MS);
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);
    chrome.tabs.get(tabId).then(
      (tab) => tab.status === "complete" && finish(true),
      () => finish(false),
    );
  });
}

async function focusTab(tabId) {
  const tab = await chrome.tabs.update(tabId, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
}

async function injectIntoLecture(tabId, url) {
  const ask = () => chrome.tabs.sendMessage(tabId, { type: "lecture-memo:get-url" }, { frameId: 0 }).catch(() => null);
  let href = await ask();
  if (typeof href !== "string" && (await injectContentScript(tabId))) href = await ask();
  return typeof href === "string" && lectureKey(href) === lectureKey(url);
}

async function seekInTab(tabId, url, time, timeoutMs) {
  if (!(await injectIntoLecture(tabId, url))) return false;
  const reply = await chrome.tabs.sendMessage(tabId, { type: "lecture-memo:seek", time, timeoutMs }).catch(() => null);
  return reply?.ok === true;
}

/**
 * Jumps the lecture tab to `time`. If that tab is gone, reopens the lecture page, unless `reopen`
 * is false. Outside YouTube, the jump in a reopened page needs site access (quiz.js asks for it).
 */
async function seek({ tabId, url, time, reopen = true }) {
  if (typeof tabId === "number" && (await seekInTab(tabId, url, time, SEEK_IN_PLACE_MS))) {
    await focusTab(tabId);
    return { ok: true, opened: false, tabId };
  }
  if (!reopen || !url) return { ok: false };

  const target = new URL(url);
  if (isYouTube(target)) {
    target.searchParams.set("t", String(Math.floor(time)));
    const tab = await chrome.tabs.create({ url: target.toString() });
    return { ok: true, opened: true, seeked: true, tabId: tab.id };
  }
  const tab = await chrome.tabs.create({ url });
  const seeked =
    (await chrome.permissions.contains({ origins: [`${target.origin}/*`] })) &&
    (await tabLoaded(tab.id)) &&
    (await seekInTab(tab.id, url, time, SEEK_AFTER_OPEN_MS));
  return { ok: true, opened: true, seeked, tabId: tab.id };
}

async function playback({ tabId, url, play }) {
  if (typeof tabId !== "number" || !(await injectIntoLecture(tabId, url))) return { ok: false };
  const reply = await chrome.tabs.sendMessage(tabId, { type: "lecture-memo:playback", play }).catch(() => null);
  return reply?.ok ? { ok: true, time: reply.time ?? null } : { ok: false };
}

async function focus({ tabId }) {
  await focusTab(tabId);
  return {};
}

const handlers = {
  start,
  stop,
  pause,
  resume,
  status,
  progress,
  stopped,
  seek,
  playback,
  focus,
  "video-time": videoTime,
};

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.target !== "background") return false;
  const handler = handlers[message.type];
  if (!handler) return false;
  Promise.resolve()
    .then(() => handler(message))
    .then(sendResponse, (error) => sendResponse({ error: error?.message ?? String(error) }));
  return true;
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const { recording } = await getState();
  if (recording?.tabId === tabId) await stop();
});
