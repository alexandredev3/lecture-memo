import { exportToAnki } from "./anki-export.js";
import { api, postJson, quizPath, toBackground } from "./config.js";
import { lectureRows } from "./lecture-list.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const panelView = params.get("view") === "panel";
/** The tab whose side panel this is. The quiz pages opened from here stay in it and rewatch there. */
const panelTab = panelView ? params.get("tab") : null;

const ALL = "all";
const NO_SUBJECT = "none";
const SEARCH_DELAY_MS = 200;

let lectures = [];
let found = null;
let searchTimer = null;
let searchCount = 0;
let exporting = false;
/** The lecture being recorded. It can't be deleted while chunks of it are still on their way. */
let recordingId = null;

if (panelView) document.body.classList.add("panel");

const plural = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

function listText(items) {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

function openQuiz(session) {
  location.assign(quizPath(session.id, { view: panelView ? "panel" : null, tab: panelTab }));
}

function showStatus(text, { error = false } = {}) {
  $("status").textContent = text;
  $("status").className = error ? "error" : "muted";
  $("status").hidden = !text;
}

function subjects() {
  return [...new Set(lectures.flatMap((s) => (s.subject ? [s.subject] : [])))].sort((a, b) => a.localeCompare(b));
}

function inFilter(session) {
  const filter = $("subject-filter").value;
  if (filter === ALL) return true;
  if (filter === NO_SUBJECT) return !session.subject;
  return session.subject === filter.slice("subject:".length);
}

function shownLectures() {
  return (found ?? lectures).filter((s) => s.words > 0 && inFilter(s));
}

function renderSubjectFilter() {
  const select = $("subject-filter");
  const current = select.value || ALL;
  const count = (test) => lectures.filter(test).length;
  const option = (value, label) => Object.assign(document.createElement("option"), { value, textContent: label });
  const options = [
    option(ALL, `All subjects (${lectures.length})`),
    ...subjects().map((subject) => option(`subject:${subject}`, `${subject} (${count((s) => s.subject === subject)})`)),
  ];
  const unsorted = count((s) => !s.subject);
  if (unsorted > 0) options.push(option(NO_SUBJECT, `No subject (${unsorted})`));
  select.replaceChildren(...options);
  select.value = options.some((o) => o.value === current) ? current : ALL;

  $("subjects").replaceChildren(...subjects().map((subject) => option(subject, "")));
}

function renderUnsorted() {
  const unsorted = lectures.filter((s) => s.hasQuiz && !s.subject);
  $("unsorted").hidden = unsorted.length === 0;
  if (unsorted.length === 0) return;
  $("unsorted-text").textContent =
    `${plural(unsorted.length, "lecture has", "lectures have")} questions but no subject yet, ` +
    `so their cards would go to a deck called ${unsorted[0].deck}.`;
}

function render() {
  const shown = shownLectures();
  const exportable = shown.filter((s) => s.hasQuiz);
  const questions = exportable.reduce((sum, s) => sum + s.questions, 0);
  $("sessions").replaceChildren(...lectureRows(shown, openQuiz, { subject: subjectButton, actions: deleteButton }));
  $("shown").textContent =
    `${plural(shown.length, "lecture", "lectures")} · ${plural(questions, "question", "questions")}`;
  $("export").disabled = exporting || questions === 0;
  $("export").textContent = exporting ? "Exporting…" : "Export to Anki";
  $("no-matches").hidden = shown.length > 0;
  $("history").hidden = lectures.length === 0;
  $("empty").hidden = lectures.length > 0;
}

function replaceLecture(updated) {
  const merge = (s) => (s.id === updated.id ? { ...s, ...updated } : s);
  lectures = lectures.map(merge);
  found = found?.map(merge) ?? null;
  renderSubjectFilter();
  renderUnsorted();
  render();
}

function removeLecture(deleted) {
  const kept = (s) => s.id !== deleted.id;
  lectures = lectures.filter(kept);
  found = found?.filter(kept) ?? null;
  renderSubjectFilter();
  renderUnsorted();
  render();
}

function deleteButton(session) {
  const recording = session.id === recordingId;
  const button = document.createElement("button");
  button.className = "link delete-link";
  button.textContent = "Delete";
  button.title = recording ? "Stop recording this lecture before you delete it" : "Delete this lecture";
  // An export in progress has this lecture's id and would fail if it went missing.
  button.disabled = recording || exporting;
  button.addEventListener("click", () => {
    button.hidden = true;
    button.closest("li").append(deleteConfirmation(session, button));
  });
  return [button];
}

function deleteText(session) {
  if (session.questions === 0) return "Delete this lecture and its transcript? This can't be undone.";
  return (
    `Delete this lecture, its transcript, its ${plural(session.questions, "question", "questions")} ` +
    "and your answers? This can't be undone. Cards you exported to Anki stay there."
  );
}

/** Asked inside the row rather than with confirm(), so it works the same in the side panel. */
function deleteConfirmation(session, ask) {
  const box = document.createElement("div");
  box.className = "confirm-delete";
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", "Delete this lecture?");
  const text = document.createElement("p");
  text.textContent = deleteText(session);
  const remove = Object.assign(document.createElement("button"), {
    className: "danger",
    textContent: "Delete lecture",
  });
  const cancel = Object.assign(document.createElement("button"), { textContent: "Cancel" });
  const buttons = document.createElement("div");
  buttons.className = "confirm-actions";
  buttons.append(remove, cancel);
  box.append(text, buttons);

  function close() {
    box.remove();
    ask.hidden = false;
    ask.focus();
  }

  async function confirmDelete() {
    remove.disabled = true;
    cancel.disabled = true;
    remove.textContent = "Deleting…";
    try {
      await api(`/sessions/${encodeURIComponent(session.id)}`, { method: "DELETE" });
    } catch (error) {
      remove.disabled = false;
      cancel.disabled = false;
      remove.textContent = "Delete lecture";
      showStatus(`Couldn't delete the lecture. ${error.message}`, { error: true });
      return;
    }
    removeLecture(session);
    showStatus(`Deleted ${session.title || session.url || "the lecture"}.`);
  }

  remove.addEventListener("click", confirmDelete);
  cancel.addEventListener("click", close);
  box.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !cancel.disabled) close();
  });
  requestAnimationFrame(() => cancel.focus());
  return box;
}

function subjectButton(session) {
  const button = document.createElement("button");
  button.className = session.subject ? "subject" : "subject none";
  button.textContent = session.subject ?? "No subject";
  button.title = "Change the subject. Its cards go to the Anki deck with this name.";
  button.addEventListener("click", () => button.replaceWith(subjectInput(session, button)));
  return button;
}

function subjectInput(session, button) {
  const input = document.createElement("input");
  input.className = "subject-input";
  input.value = session.subject ?? "";
  input.placeholder = "Subject";
  input.setAttribute("list", "subjects");
  input.setAttribute("aria-label", "Subject");
  let finished = false;

  async function finish(save) {
    if (finished) return;
    finished = true;
    const subject = input.value.trim() || null;
    if (!save || subject === session.subject) {
      input.replaceWith(button);
      button.focus();
      return;
    }
    input.disabled = true;
    try {
      replaceLecture(await postJson(`/sessions/${encodeURIComponent(session.id)}/subject`, { subject }));
    } catch (error) {
      showStatus(`Couldn't change the subject. ${error.message}`, { error: true });
      input.replaceWith(button);
    }
  }

  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") finish(true);
    else if (event.key === "Escape") finish(false);
  });
  input.addEventListener("blur", () => finish(true));
  requestAnimationFrame(() => {
    input.focus();
    input.select();
  });
  return input;
}

async function search() {
  const query = $("search").value.trim();
  const count = ++searchCount;
  if (!query) {
    found = null;
    render();
    return;
  }
  try {
    const results = await api(`/sessions?search=${encodeURIComponent(query)}`);
    if (count === searchCount) found = results;
  } catch (error) {
    showStatus(`Couldn't search. ${error.message}`, { error: true });
  }
  if (count === searchCount) render();
}

async function sortSubjects() {
  $("sort-subjects").disabled = true;
  $("sort-subjects").textContent = "Sorting…";
  try {
    const { sorted } = await postJson("/subjects/sort", {});
    showStatus(`Claude gave ${plural(sorted, "lecture", "lectures")} a subject. Click one to change it.`);
    await load();
  } catch (error) {
    showStatus(`Couldn't sort the lectures. ${error.message}`, { error: true });
  } finally {
    $("sort-subjects").disabled = false;
    $("sort-subjects").textContent = "Sort with Claude";
  }
}

async function exportShown() {
  const sessions = shownLectures().filter((s) => s.hasQuiz);
  exporting = true;
  render();
  try {
    const { file, cards, decks } = await exportToAnki(
      sessions.map((s) => s.id),
      (text) => showStatus(text),
    );
    showStatus(
      `Saved ${file} with ${plural(cards, "card", "cards")} for the ${listText(decks)} ${decks.length === 1 ? "deck" : "decks"}. ` +
        "Open it to add them to Anki. Cards you exported before are skipped.",
    );
  } catch (error) {
    showStatus(`Couldn't export. ${error.message}`, { error: true });
  } finally {
    exporting = false;
    render();
  }
}

/** Recording updates the state with every chunk, so the list is redrawn only when another lecture starts or stops. */
function watchRecording() {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "session" || !changes.state) return;
    const id = changes.state.newValue?.recording?.sessionId ?? null;
    if (id === recordingId) return;
    recordingId = id;
    render();
  });
  return toBackground({ type: "status" }).then(
    (state) => (recordingId = state?.recording?.sessionId ?? null),
    () => {},
  );
}

async function load() {
  let sessions;
  try {
    sessions = await api("/sessions");
  } catch {
    $("offline").hidden = false;
    return;
  }
  lectures = sessions.filter((s) => s.words > 0);
  renderSubjectFilter();
  renderUnsorted();
  if ($("search").value.trim()) await search();
  else render();
}

$("open-tab").hidden = !panelView;
$("open-tab").addEventListener("click", () => chrome.tabs.create({ url: chrome.runtime.getURL("lectures.html") }));
$("search").addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(search, SEARCH_DELAY_MS);
});
$("subject-filter").addEventListener("change", render);
$("sort-subjects").addEventListener("click", sortSubjects);
$("export").addEventListener("click", exportShown);
watchRecording().then(load);
