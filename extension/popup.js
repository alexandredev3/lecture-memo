import { SERVER_URL, api, formatTime, pagePath, postJson, toBackground } from "./config.js";

// Registered by scripts/install-native-host.sh; it launches the server in ../server.
const NATIVE_HOST = "lecture_memo";
// Enough to transcribe the last chunk or two.
const STOP_BEFORE_RELOAD_MS = 8000;

const $ = (id) => document.getElementById(id);
let elapsedTimer = null;
let state = null;
let serverUp = false;
let activeTab = null;

function showMessage(text) {
  $("message").textContent = text;
  $("message").hidden = !text;
}

/** Chrome only opens a side panel in response to a click, so call this before the click handler awaits anything. */
function openPage(page, { panelTab = null, ...options } = {}) {
  const openTab = () => chrome.tabs.create({ url: chrome.runtime.getURL(pagePath(page, options)) }).then(() => false);
  // chrome.sidePanel is missing while Chrome still runs a manifest from before the sidePanel
  // permission (edited, not reloaded). Calling it then threw, and Stop never sent the stop.
  if (panelTab === null || !chrome.sidePanel) return openTab();
  const path = pagePath(page, { ...options, view: "panel", tab: panelTab });
  // Not awaited: an await here would end the click before open() runs. Chrome applies the two in order.
  chrome.sidePanel.setOptions({ tabId: panelTab, path, enabled: true }).catch(() => {});
  return chrome.sidePanel.open({ tabId: panelTab }).then(() => true, openTab);
}

function openQuiz(sessionId, options = {}) {
  return openPage("quiz.html", { session: sessionId, ...options });
}

function uncoverPanel(inPanel) {
  if (inPanel) window.close();
}

function hostname(href) {
  try {
    return new URL(href).hostname;
  } catch {
    return null;
  }
}

function panelTabFor(session) {
  if (!activeTab?.id) return null;
  const site = hostname(session.url);
  return site && site === hostname(activeTab.url ?? "") ? activeTab.id : null;
}

function recordingPanelTab(recording) {
  return activeTab?.id === recording.tabId ? recording.tabId : null;
}

async function checkServer() {
  try {
    const res = await fetch(`${SERVER_URL}/health`, { signal: AbortSignal.timeout(2000) });
    const health = await res.json();
    return health.ok ? health : null;
  } catch {
    return null;
  }
}

function render() {
  const recording = state?.recording ?? null;
  $("offline").hidden = serverUp || Boolean(recording);
  $("idle").hidden = !serverUp || Boolean(recording);
  $("recording").hidden = !recording;
  $("stop-server").hidden = !serverUp || Boolean(recording);

  clearInterval(elapsedTimer);
  if (!recording) return;

  const tick = () => ($("elapsed").textContent = formatTime((Date.now() - recording.startedAt) / 1000));
  tick();
  elapsedTimer = setInterval(tick, 1000);

  $("rec-title").textContent = recording.title || recording.url;
  const pending = recording.sent - recording.done;
  const transcribed = recording.done - recording.skipped - recording.failed;
  $("rec-progress").textContent =
    recording.sent === 0
      ? "The first chunk is sent after about 30 seconds of audio."
      : `${transcribed} chunk${transcribed === 1 ? "" : "s"} transcribed` +
        (pending > 0 ? `, ${pending} in progress` : "") +
        (recording.skipped > 0 ? `, ${recording.skipped} silent` : "");
  $("last-text").textContent = recording.lastText ? `…${recording.lastText.slice(-220)}` : "";
  $("last-text").hidden = !recording.lastText;
  $("rec-error").textContent = recording.error ? `Last chunk failed: ${recording.error}` : "";
  $("rec-error").hidden = !recording.error;
}

function sessionRow(session, metaText, label, onClick) {
  const li = document.createElement("li");
  const info = document.createElement("div");
  info.className = "session-info";
  const title = document.createElement("div");
  title.className = "session-title";
  title.textContent = session.title || session.url || "Untitled lecture";
  title.title = title.textContent;
  const meta = document.createElement("div");
  meta.className = "session-meta";
  meta.textContent = metaText;
  info.append(title, meta);

  const button = document.createElement("button");
  button.textContent = label;
  button.addEventListener("click", onClick);
  li.append(info, button);
  return li;
}

async function renderHistory() {
  let sessions;
  try {
    sessions = await api("/sessions");
  } catch {
    return;
  }
  const dateOf = (session) =>
    new Date(session.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" });

  // Every lecture with questions due, however old: reviews only work if they happen.
  const due = sessions.filter((s) => (s.review?.questionIds.length ?? 0) > 0);
  $("due-sessions").replaceChildren(
    ...due.map((s) => {
      const count = s.review.questionIds.length;
      return sessionRow(s, `${count} question${count === 1 ? "" : "s"} due · ${dateOf(s)}`, "Review", () =>
        openQuiz(s.id, { mode: "review", panelTab: panelTabFor(s) }).then(uncoverPanel),
      );
    }),
  );
  $("reviews").hidden = due.length === 0;

  const recent = sessions.filter((s) => s.words > 0).slice(0, 6);
  $("sessions").replaceChildren(
    ...recent.map((s) =>
      sessionRow(
        s,
        `${dateOf(s)} · ${formatTime(s.listenedSeconds)} · ${s.words.toLocaleString()} words`,
        s.hasQuiz ? "Quiz" : "Make quiz",
        () => openQuiz(s.id, { panelTab: panelTabFor(s) }).then(uncoverPanel),
      ),
    ),
  );
  $("history").hidden = recent.length === 0;
}

async function startListening() {
  showMessage("");
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !/^https?:/.test(tab.url ?? "")) {
    showMessage("Open the lecture in this tab first, then click Start.");
    return;
  }
  $("start").disabled = true;
  try {
    const language = $("language").value;
    chrome.storage.local.set({ language }).catch(() => {});
    const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
    await toBackground({
      type: "start",
      tabId: tab.id,
      streamId,
      title: tab.title ?? "",
      url: tab.url ?? "",
      language,
    });
  } catch (error) {
    showMessage(error.message);
  } finally {
    $("start").disabled = false;
  }
}

async function stopListening() {
  const recording = state?.recording;
  if (!recording) return;
  const panelTab = recordingPanelTab(recording);
  if (panelTab !== null) openQuiz(recording.sessionId, { panelTab, waitForRecording: true }).then(uncoverPanel);
  $("stop").disabled = true;
  $("stop").textContent = "Finishing the last chunk…";
  try {
    const { sessionId } = await toBackground({ type: "stop" });
    if (sessionId && panelTab === null) openQuiz(sessionId);
  } catch (error) {
    showMessage(error.message);
  } finally {
    $("stop").disabled = false;
    $("stop").textContent = "Stop and quiz me";
  }
}

function showServer(health) {
  serverUp = Boolean(health);
  const pill = $("server-status");
  pill.textContent = health ? (health.whisper ? "Server ready" : "Whisper starting…") : "Server offline";
  pill.className = `pill ${health ? "ok" : "down"}`;
  pill.title = health ? `Questions by ${health.model} via ${health.providerLabel ?? health.provider}` : "";
  const database = health?.database;
  $("database").hidden = !database;
  $("database").textContent = database && !database.isDefault ? `Database: ${database.name}` : "Database";
  $("database").title = database ? `Lectures and answers are saved in ${database.path}` : "";
  if (database?.warning) showMessage(database.warning);
  render();
  if (health) renderHistory();
  else {
    $("history").hidden = true;
    $("reviews").hidden = true;
  }
}

async function startServer() {
  showMessage("");
  $("setup-hint").hidden = true;
  $("start-server").disabled = true;
  $("start-server").textContent = "Starting… loading Whisper";
  $("server-status").textContent = "Starting…";
  $("server-status").className = "pill";
  let reply;
  try {
    // The host replies once Whisper is loaded, or with the reason the server stopped.
    reply = await chrome.runtime.sendNativeMessage(NATIVE_HOST, { type: "start" });
  } catch (error) {
    // Chrome couldn't run the host: not installed, installed for another extension ID, or it crashed.
    $("setup-hint").hidden = false;
    reply = { error: error.message };
  }
  $("start-server").disabled = false;
  $("start-server").textContent = "Start server";
  if (reply?.error) showMessage(reply.error);
  showServer(await checkServer());
}

async function stopServer() {
  showMessage("");
  $("stop-server").disabled = true;
  try {
    await postJson("/shutdown", {});
    showServer(null);
  } catch (error) {
    showMessage(error.message);
    showServer(await checkServer());
  } finally {
    $("stop-server").disabled = false;
  }
}

/**
 * Pages like this one load the files on disk each time they open, but the service worker, the
 * offscreen document and the manifest keep the version Chrome loaded. Reloading brings them in line.
 * It also closes the extension's pages and ends any capture.
 */
async function reloadExtension() {
  $("reload-extension").disabled = true;
  $("reload-extension").textContent = "Reloading…";
  if (state?.recording) {
    // Stop first so the audio since the last chunk gets transcribed. A stuck stop may be the reason
    // for reloading, though, so don't wait on it for long.
    const timeout = new Promise((resolve) => setTimeout(resolve, STOP_BEFORE_RELOAD_MS));
    await Promise.race([toBackground({ type: "stop" }).catch(() => {}), timeout]);
  }
  chrome.runtime.reload();
}

// A click handler that fails would otherwise do nothing you can see.
const showFailure = (error) =>
  showMessage(`Something went wrong: ${error?.message ?? error}. Reload extension below may fix it.`);
window.addEventListener("error", (event) => showFailure(event.error ?? event.message));
window.addEventListener("unhandledrejection", (event) => showFailure(event.reason));

async function init() {
  const [initialState, health, saved, [tab]] = await Promise.all([
    toBackground({ type: "status" }).catch(() => null),
    checkServer(),
    chrome.storage.local.get("language").catch(() => ({})),
    chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []),
  ]);
  if (saved?.language) $("language").value = saved.language;
  state = initialState;
  activeTab = tab ?? null;
  showServer(health);

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "session" || !changes.state) return;
    state = changes.state.newValue;
    render();
  });

  $("start-server").addEventListener("click", startServer);
  $("stop-server").addEventListener("click", stopServer);
  $("reload-extension").addEventListener("click", reloadExtension);
  $("database").addEventListener("click", () =>
    openPage("database.html", { panelTab: activeTab?.id ?? null }).then(uncoverPanel),
  );
  $("start").addEventListener("click", startListening);
  $("stop").addEventListener("click", stopListening);
  $("quiz-so-far").addEventListener("click", () => {
    const recording = state?.recording;
    if (!recording) return;
    openQuiz(recording.sessionId, { panelTab: recordingPanelTab(recording), pause: true }).then(uncoverPanel);
  });
}

init();
