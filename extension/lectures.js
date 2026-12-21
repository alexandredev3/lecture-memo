import { exportToAnki } from "./anki-export.js";
import { api, postJson, quizPath } from "./config.js";
import { lectureRows } from "./lecture-list.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const panelView = params.get("view") === "panel";
/** The tab whose side panel this is. The quiz pages opened from here stay in it and rewatch there. */
const panelTab = panelView ? params.get("tab") : null;

const ALL = "all";
const NO_SUBJECT = "none";
const SEARCH_DELAY_MS = 200;
// Lectures without a subject export to the deck the server names this.
const UNSORTED_DECK = "Lecture Memo";

/** Every lecture with a transcript. */
let lectures = [];
/** The lectures the search found, with how many of their questions match, or null without a search. */
let found = null;
let searchTimer = null;
let searchCount = 0;
let exporting = false;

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
  const unsorted = lectures.filter((s) => s.hasQuiz && !s.subject).length;
  $("unsorted").hidden = unsorted === 0;
  $("unsorted-text").textContent =
    `${plural(unsorted, "lecture has", "lectures have")} questions but no subject yet, ` +
    `so their cards would go to a deck called ${UNSORTED_DECK}.`;
}

function render() {
  const shown = shownLectures();
  const exportable = shown.filter((s) => s.hasQuiz);
  const questions = exportable.reduce((sum, s) => sum + s.questions, 0);
  $("sessions").replaceChildren(...lectureRows(shown, openQuiz, { subject: subjectButton }));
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
load();
