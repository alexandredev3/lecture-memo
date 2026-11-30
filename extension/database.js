import { api, postJson, toBackground } from "./config.js";

const $ = (id) => document.getElementById(id);
const panelView = new URLSearchParams(location.search).get("view") === "panel";

if (panelView) document.body.classList.add("panel");

let info = null;
let recording = false;
let busy = false;
let copiedTimer = null;

const canSwitchDatabase = () => !recording && !busy;
const plural = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

function sizeText(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function setStatus(id, text, { error = false } = {}) {
  $(id).textContent = text;
  $(id).className = error ? "error" : "muted";
  $(id).hidden = !text;
}

function fileRow(file) {
  const name = document.createElement("div");
  name.className = "file-name";
  name.textContent = file.isDefault ? `${file.name} (default)` : file.name;
  const where = document.createElement("div");
  where.className = "file-path";
  where.textContent = file.path;
  where.title = file.path;
  const details = document.createElement("div");
  details.className = "file-info";
  details.append(name, where);

  const li = document.createElement("li");
  li.append(details);
  if (file.inUse) {
    const label = document.createElement("span");
    label.className = "muted";
    label.textContent = "In use";
    li.append(label);
  } else {
    const button = document.createElement("button");
    button.textContent = "Open";
    button.disabled = !canSwitchDatabase();
    button.addEventListener("click", () => openPath(file.path));
    li.append(button);
  }
  return li;
}

function render() {
  $("offline").hidden = info !== null;
  $("current").hidden = info === null;
  $("open").hidden = info === null;
  $("warning").hidden = !info?.warning;
  $("recent-box").hidden = !info || info.recent.length < 2;
  if (!info) return;

  $("name").textContent = info.name;
  $("default-badge").hidden = !info.isDefault;
  $("path").textContent = info.path;
  $("counts").textContent = [
    plural(info.lectures, "lecture", "lectures"),
    plural(info.quizzes, "quiz", "quizzes"),
    plural(info.answers, "answer", "answers"),
    sizeText(info.sizeBytes),
  ].join(" · ");
  $("reveal").hidden = !info.canUseFinder;
  $("warning").textContent = info.warning ?? "";

  $("recording-note").hidden = !recording;
  $("choose").hidden = !info.canUseFinder;
  $("choose").disabled = !canSwitchDatabase();
  $("path-input").disabled = !canSwitchDatabase();
  $("path-submit").disabled = !canSwitchDatabase();
  $("recent").replaceChildren(...info.recent.map(fileRow));
}

async function run(task, statusId = "open-status") {
  busy = true;
  render();
  try {
    await task();
  } catch (error) {
    setStatus(statusId, error.message, { error: true });
  } finally {
    busy = false;
    render();
  }
}

async function openFile(path) {
  setStatus("open-status", "Opening…");
  info = await postJson("/database/open", { path });
  $("path-input").value = "";
  setStatus("open-status", `Now using ${info.name}. The popup lists the lectures in it.`);
}

function openPath(path) {
  return run(() => openFile(path));
}

function chooseFile() {
  return run(async () => {
    setStatus("open-status", "Pick the file in the Open window.");
    const picked = await postJson("/database/choose", {});
    if (picked.canceled) setStatus("open-status", "");
    else await openFile(picked.path);
  });
}

function reveal() {
  return run(() => postJson("/database/reveal", {}), "current-status");
}

async function copyPath() {
  try {
    await navigator.clipboard.writeText(info.path);
    $("copy").textContent = "Copied";
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => ($("copy").textContent = "Copy path"), 1500);
  } catch (error) {
    setStatus("current-status", `Couldn't copy the path: ${error.message}`, { error: true });
  }
}

function watchRecording() {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "session" || !changes.state) return;
    recording = Boolean(changes.state.newValue?.recording);
    render();
  });
  return toBackground({ type: "status" }).then(
    (state) => (recording = Boolean(state?.recording)),
    () => {},
  );
}

async function load() {
  await watchRecording();
  try {
    info = await api("/database");
  } catch {
    info = null;
  }
  render();
}

$("open-tab").hidden = !panelView;
$("open-tab").addEventListener("click", () => chrome.tabs.create({ url: chrome.runtime.getURL("database.html") }));
$("reveal").addEventListener("click", reveal);
$("copy").addEventListener("click", copyPath);
$("choose").addEventListener("click", chooseFile);
$("path-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const path = $("path-input").value.trim();
  if (path) openPath(path);
});
load();
