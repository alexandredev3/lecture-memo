import { SERVER_URL, api, formatTime, postJson, toBackground } from "./config.js";

// Registered by scripts/install-native-host.sh; it launches the server in ../server.
const NATIVE_HOST = "lecture_memo";

const $ = (id) => document.getElementById(id);
let elapsedTimer = null;
let state = null;
let serverUp = false;

function showMessage(text) {
  $("message").textContent = text;
  $("message").hidden = !text;
}

function openQuiz(sessionId, mode = null) {
  const query = `session=${encodeURIComponent(sessionId)}${mode ? `&mode=${mode}` : ""}`;
  chrome.tabs.create({ url: chrome.runtime.getURL(`quiz.html?${query}`) });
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
  $("server-footer").hidden = !serverUp || Boolean(recording);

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
        openQuiz(s.id, "review"),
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
        () => openQuiz(s.id),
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
  $("stop").disabled = true;
  $("stop").textContent = "Finishing the last chunk…";
  try {
    const { sessionId } = await toBackground({ type: "stop" });
    if (sessionId) openQuiz(sessionId);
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
  pill.title = health
    ? `Questions by ${health.model} via ${health.provider === "api" ? "the Claude API" : "Claude Code"}`
    : "";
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

async function init() {
  const [initialState, health, saved] = await Promise.all([
    toBackground({ type: "status" }).catch(() => null),
    checkServer(),
    chrome.storage.local.get("language").catch(() => ({})),
  ]);
  if (saved?.language) $("language").value = saved.language;
  state = initialState;
  showServer(health);

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "session" || !changes.state) return;
    state = changes.state.newValue;
    render();
  });

  $("start-server").addEventListener("click", startServer);
  $("stop-server").addEventListener("click", stopServer);
  $("start").addEventListener("click", startListening);
  $("stop").addEventListener("click", stopListening);
  $("quiz-so-far").addEventListener("click", async () => {
    const current = await toBackground({ type: "status" });
    if (current?.recording) openQuiz(current.recording.sessionId);
  });
}

init();
