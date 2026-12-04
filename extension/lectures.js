import { api, quizPath } from "./config.js";
import { dueRows, lectureRows } from "./lecture-list.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const panelView = params.get("view") === "panel";
/** The tab whose side panel this is. The quiz pages opened from here stay in it and rewatch there. */
const panelTab = panelView ? params.get("tab") : null;

if (panelView) document.body.classList.add("panel");

function openQuiz(session, mode) {
  location.assign(quizPath(session.id, { mode, view: panelView ? "panel" : null, tab: panelTab }));
}

async function load() {
  let sessions;
  try {
    sessions = await api("/sessions");
  } catch {
    $("offline").hidden = false;
    return;
  }
  const due = dueRows(sessions, openQuiz);
  $("due-sessions").replaceChildren(...due);
  $("reviews").hidden = due.length === 0;

  const lectures = lectureRows(sessions, openQuiz);
  $("sessions").replaceChildren(...lectures);
  $("history").hidden = lectures.length === 0;
  $("empty").hidden = lectures.length > 0;
}

$("open-tab").hidden = !panelView;
$("open-tab").addEventListener("click", () => chrome.tabs.create({ url: chrome.runtime.getURL("lectures.html") }));
load();
