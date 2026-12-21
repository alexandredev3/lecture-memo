import { api, formatTime, isYouTube, pagePath, postJson, quizPath, toBackground } from "./config.js";
import { graphFigure } from "./graph/figure.js";
import { mathText } from "./math.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const sessionId = params.get("session");
const panelView = params.get("view") === "panel";
const panelTab = panelView ? Number.parseInt(params.get("tab") ?? "", 10) : NaN;
const waitForRecording = params.get("waitForRecording") === "1";
const pauseOnOpen = params.get("pause") === "1";

if (panelView) document.body.classList.add("panel");

let session = null;
let questions = [];
let results = [];
let toastTimer = null;
const RESULTS = "results";
let shown = 0;
let lectureTab = null;

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "class") node.className = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (value === true) node.setAttribute(key, "");
    else if (value !== false && value !== null && value !== undefined) node.setAttribute(key, value);
  }
  node.append(...children.filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

function shuffle(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function toast(text) {
  $("toast").textContent = text;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").hidden = true), 4000);
}

/**
 * Asks for access to the lecture's site, so a reopened page can be jumped to the right time.
 * Chrome prompts until access is granted, and only right after a click.
 */
async function requestSiteAccess(url) {
  try {
    const target = new URL(url);
    if (isYouTube(target)) return false; // the link carries the time
    return await chrome.permissions.request({ origins: [`${target.origin}/*`] });
  } catch {
    return false;
  }
}

async function seek(time) {
  const { url } = session;
  try {
    let reply = await toBackground({ type: "seek", tabId: lectureTab, url, time, reopen: false });
    if (reply?.ok) return;
    // The lecture tab is closed or was reloaded, which the extension can only fix with site access.
    await requestSiteAccess(url);
    reply = await toBackground({ type: "seek", tabId: lectureTab, url, time });
    if (reply?.tabId) lectureTab = reply.tabId;
    if (!reply?.ok) toast(`Couldn't find the lecture tab. Jump to ${formatTime(time)} yourself.`);
    else if (reply.opened && !reply.seeked) toast(`Opened the lecture page. Jump to ${formatTime(time)}.`);
  } catch (error) {
    toast(error.message);
  }
}

function timeButton(time, label = `▶ ${formatTime(time)}`) {
  return el("button", { class: "time", title: "Rewatch this part of the lecture", onclick: () => seek(time) }, label);
}

function transcriptLine(line, className = "line") {
  return el("div", { class: className }, timeButton(line.time, formatTime(line.time)), el("span", {}, line.text));
}

const EXCERPT_SECONDS = 60;

/** The line a question cites, the line before it for context, and about a minute after. */
function transcriptAround(time) {
  const lines = session.transcript ?? [];
  // Questions cite a line's [mm:ss] marker, which is its start time rounded down.
  const at = Math.max(
    0,
    lines.findLastIndex((line) => Math.floor(line.time) <= time),
  );
  const start = Math.max(0, at - 1);
  let end = at + 1;
  while (end < lines.length && lines[end].time < time + EXCERPT_SECONDS) end++;
  return lines.slice(start, end).map((line, i) => ({ ...line, leadIn: start + i < at }));
}

/** "Rewatch at" and a toggle that shows what the lecturer said at that point. */
function questionSource(time) {
  const rewatch = timeButton(time, `▶ Rewatch at ${formatTime(time)}`);
  const lines = transcriptAround(time);
  if (lines.length === 0) return el("div", { class: "source-actions" }, rewatch);

  const excerpt = el(
    "div",
    { class: "excerpt", hidden: true },
    ...lines.map((line) => transcriptLine(line, line.leadIn ? "line lead-in" : "line")),
  );
  const toggle = el(
    "button",
    {
      class: "time",
      "aria-expanded": "false",
      onclick: () => {
        excerpt.hidden = !excerpt.hidden;
        toggle.textContent = excerpt.hidden ? "Show transcript" : "Hide transcript";
        toggle.setAttribute("aria-expanded", String(!excerpt.hidden));
      },
    },
    "Show transcript",
  );
  return el("div", {}, el("div", { class: "source-actions" }, rewatch, toggle), excerpt);
}

function setStatus(content, { busy = false } = {}) {
  const status = $("status");
  if (!content) {
    status.hidden = true;
    return;
  }
  status.replaceChildren(...(busy ? [el("div", { class: "spinner" })] : []), ...[content].flat());
  status.hidden = false;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function renderHeader() {
  const quiz = session.quiz;
  const title = quiz?.title || session.title || "Untitled lecture";
  $("title").textContent = title;
  document.title = `${title} · Lecture Memo`;
  $("eyebrow").textContent = session.subject ? `Lecture Memo · ${session.subject}` : "Lecture Memo";

  const parts = [
    `${formatTime(session.summary.listenedSeconds)} listened`,
    `${session.summary.words.toLocaleString()} words`,
  ];
  // Older quizzes have one made-up idea per question, which isn't worth counting.
  if (quiz && !quiz.key_points && !panelView) parts.push(plural(quiz.ideas.length, "idea", "ideas"));
  if (quiz)
    parts.push(
      panelView
        ? plural(quiz.questions.length, "question", "questions")
        : `${quiz.questions.length} questions by ${quiz.model}`,
    );
  $("meta").textContent = parts.join(" · ");

  if (session.url && !panelView) {
    $("source").href = session.url;
    $("source").hidden = false;
  }
  $("open-tab").hidden = !panelView;
  $("regenerate").hidden = !quiz;
  $("stale").hidden = !quiz || session.summary.words <= (quiz.transcriptWords ?? 0) + 60;
}

function pageUrl({ inPanel = panelView } = {}) {
  return quizPath(sessionId, { view: inPanel ? "panel" : null, tab: inPanel ? panelTab : null });
}

function lecturesUrl() {
  return pagePath("lectures.html", { view: panelView ? "panel" : null, tab: panelView ? panelTab : null });
}

function renderTranscript() {
  const lines = session.transcript ?? [];
  $("transcript").replaceChildren(...lines.map((line) => transcriptLine(line)));
  $("transcript-summary").textContent = `Transcript (${session.summary.words.toLocaleString()} words)`;
  $("transcript-box").hidden = lines.length === 0;
}

async function saveAnswer(question, answer) {
  const body = { quiz: session.quiz.generatedAt, question_id: question.id, ...answer };
  try {
    await postJson(`/sessions/${encodeURIComponent(sessionId)}/answers`, body);
    session.quiz.answers.push({ question_id: question.id, at: new Date().toISOString(), ...answer });
  } catch (error) {
    toast(`Couldn't save your answer. ${error.message}`);
  }
}

function renderProgress() {
  const answered = results.filter((r) => r !== null).length;
  const right = results.filter((r) => r === true).length;
  const counts = `${answered} of ${results.length} answered${answered > 0 ? ` · ${right} right` : ""}`;
  if (!panelView) {
    $("bar-fill").style.width = `${(answered / results.length) * 100}%`;
    $("progress-text").textContent = counts;
    return;
  }
  const where = shown === RESULTS ? "Results" : `Question ${shown + 1} of ${questions.length}`;
  $("progress-text").textContent = answered > 0 ? `${where} · ${answered} answered · ${right} right` : where;
  [...$("steps").children].forEach((button, i) => {
    button.classList.toggle("good", results[i] === true);
    button.classList.toggle("bad", results[i] === false);
    button.classList.toggle("current", i === shown);
    if (i === shown) button.setAttribute("aria-current", "step");
    else button.removeAttribute("aria-current");
  });
}

function show(target) {
  shown = target;
  [...$("questions").children].forEach((item, i) => (item.hidden = i !== shown));
  if (shown === RESULTS) renderResults();
  $("summary").hidden = shown !== RESULTS;
  $("prev").disabled = shown === 0;
  $("next").hidden = shown === RESULTS;
  $("next").textContent = shown === questions.length - 1 ? "See results →" : "Next question →";
  renderProgress();
  window.scrollTo({ top: 0 });
}

function showNext() {
  if (shown !== RESULTS) show(shown === questions.length - 1 ? RESULTS : shown + 1);
}

function showPrevious() {
  if (shown === RESULTS) show(questions.length - 1);
  else if (shown > 0) show(shown - 1);
}

function record(question, answer) {
  results[questions.indexOf(question)] = answer.correct;
  renderProgress();
  saveAnswer(question, answer);
  if (results.every((r) => r !== null)) allAnswered();
}

function allAnswered() {
  if (panelView && shown !== RESULTS) return;
  renderSummary();
  $("summary").hidden = false;
}

function ideaGraphs(question) {
  return session.quiz.ideas
    .filter((idea) => idea.graph && question.idea_ids.includes(idea.id))
    .map((idea) => graphFigure(idea.graph));
}

function multipleChoice(question) {
  const feedback = el("div", { class: "feedback", hidden: true });
  const options = shuffle([{ text: question.answer, why_wrong: "" }, ...question.wrong_choices]);
  const buttons = options.map((option) => {
    const button = el("button", { class: "choice", onclick: () => answer(option) }, ...mathText(option.text));
    return { option, button };
  });
  const choices = el("div", { class: "choices" }, ...buttons.map((b) => b.button));

  function answer(picked) {
    const correct = picked.text === question.answer;
    for (const { option, button } of buttons) {
      button.disabled = true;
      if (option.text === question.answer) button.classList.add("correct");
      else if (option === picked) button.classList.add("wrong");
    }
    // Say what's wrong with the choice they made before explaining the right one.
    const aboutPick =
      !correct && picked.why_wrong
        ? [
            el("p", { class: "label" }, "Your choice"),
            el("p", {}, ...mathText(picked.why_wrong)),
            el("p", { class: "label" }, "The answer"),
          ]
        : [];
    feedback.replaceChildren(
      el("p", { class: `verdict ${correct ? "good" : "bad"}` }, correct ? "Correct." : "Not quite."),
      ...aboutPick,
      el("p", {}, ...mathText(question.explanation)),
      ...ideaGraphs(question),
      questionSource(question.timestamp_seconds),
    );
    feedback.hidden = false;
    record(question, { correct, response: picked.text });
  }

  return [choices, feedback];
}

/**
 * The model answer's key points as a checklist. Students judge a whole answer too kindly; ticking
 * each point they covered is more honest, and it only counts as right if they covered them all.
 */
function checklist(question, readWrittenAnswer) {
  const boxes = question.key_elements.map((point) => {
    const box = el("input", { type: "checkbox" });
    return { box, item: el("label", { class: "check" }, box, el("span", {}, ...mathText(point))) };
  });
  const verdict = el("p", { class: "verdict", hidden: true });
  const done = el("button", { class: "primary", onclick: grade }, "Done");

  function grade() {
    const covered = boxes.filter(({ box }) => box.checked).length;
    const correct = covered === boxes.length;
    for (const { box } of boxes) box.disabled = true;
    done.hidden = true;
    verdict.className = `verdict ${correct ? "good" : "bad"}`;
    verdict.textContent = correct ? "You covered every point." : `You covered ${covered} of ${boxes.length} points.`;
    verdict.hidden = false;
    const ticked = question.key_elements.filter((_, i) => boxes[i].box.checked);
    record(question, { correct, response: readWrittenAnswer(), covered_key_elements: ticked });
  }

  return [
    el("p", { class: "label" }, "Tick what your answer covered"),
    el("div", { class: "checklist" }, ...boxes.map((b) => b.item)),
    done,
    verdict,
  ];
}

/** For questions without key points, written before the checklist existed. */
function selfGrade(question, readWrittenAnswer) {
  const gotIt = el("button", { onclick: () => grade(true) }, "I got it");
  const missed = el("button", { onclick: () => grade(false) }, "I missed it");
  function grade(correct) {
    gotIt.disabled = true;
    missed.disabled = true;
    (correct ? gotIt : missed).classList.add(correct ? "picked-good" : "picked-bad");
    record(question, { correct, response: readWrittenAnswer() });
  }
  return el("div", { class: "grade" }, el("span", { class: "muted" }, "How did you do?"), gotIt, missed);
}

function shortAnswer(question) {
  const input = el("textarea", { rows: "3", placeholder: "Answer in your own words first, then check." });
  const feedback = el("div", { class: "feedback", hidden: true });
  const reveal = el("button", { class: "primary", onclick: show }, "Show answer");
  const readWrittenAnswer = () => input.value.trim();

  function show() {
    reveal.hidden = true;
    const hasChecklist = question.key_elements.length > 0;
    feedback.replaceChildren(
      el("p", { class: "label" }, "Model answer"),
      el("p", {}, ...mathText(question.answer)),
      ...(hasChecklist ? checklist(question, readWrittenAnswer) : []),
      el("p", { class: "label" }, "Why"),
      el("p", {}, ...mathText(question.explanation)),
      ...ideaGraphs(question),
      questionSource(question.timestamp_seconds),
      hasChecklist ? null : selfGrade(question, readWrittenAnswer),
    );
    feedback.hidden = false;
  }

  return [input, reveal, feedback];
}

function questionLabel(question, index) {
  return `Question ${index + 1} · ${question.kind === "multiple_choice" ? "Multiple choice" : "Short answer"}`;
}

/** Delete in the question's head, and the confirmation it opens in the card. */
function deleteControls(question) {
  const ask = el("button", { class: "link delete-question", onclick: open }, "Delete");
  const remove = el("button", { class: "danger", onclick: confirmDelete }, "Delete question");
  const cancel = el("button", { onclick: close }, "Cancel");
  const confirmation = el(
    "div",
    {
      class: "confirm-delete",
      role: "group",
      "aria-label": "Delete this question?",
      hidden: true,
      onkeydown: (event) => {
        if (event.key === "Escape" && !cancel.disabled) close();
      },
    },
    el(
      "p",
      {},
      "Delete this question and your answers to it? This can't be undone. If you exported it to Anki, its card stays there.",
    ),
    el("div", { class: "confirm-actions" }, remove, cancel),
  );

  function open() {
    ask.hidden = true;
    confirmation.hidden = false;
    cancel.focus();
  }

  function close() {
    confirmation.hidden = true;
    ask.hidden = false;
    ask.focus();
  }

  async function confirmDelete() {
    remove.disabled = true;
    cancel.disabled = true;
    remove.textContent = "Deleting…";
    const query = new URLSearchParams({ quiz: session.quiz.generatedAt });
    try {
      await api(`/sessions/${encodeURIComponent(sessionId)}/questions/${encodeURIComponent(question.id)}?${query}`, {
        method: "DELETE",
      });
    } catch (error) {
      remove.disabled = false;
      cancel.disabled = false;
      remove.textContent = "Delete question";
      toast(`Couldn't delete the question. ${error.message}`);
      return;
    }
    removeQuestion(question);
  }

  return { ask, confirmation };
}

/** Takes the card out without redrawing the others, so answers in progress stay as they are. */
function removeQuestion(question) {
  const index = questions.indexOf(question);
  // A new set of questions may have replaced this one while the request was out.
  if (index === -1) return;
  $("questions").children[index].remove();
  results.splice(index, 1);
  questions = questions.filter((q) => q !== question);
  session.quiz.questions = questions;
  session.quiz.answers = session.quiz.answers.filter((answer) => answer.question_id !== question.id);
  renderHeader();
  toast("Deleted the question.");
  if (questions.length === 0) {
    showNoQuestions();
    return;
  }
  [...$("questions").children].forEach((card, i) => {
    card.querySelector(".question-label").textContent = questionLabel(questions[i], i);
  });
  if (panelView) {
    renderSteps();
    show(Math.min(index, questions.length - 1));
    return;
  }
  renderProgress();
  if (results.every((r) => r !== null)) allAnswered();
}

function showNoQuestions() {
  $("progress").hidden = true;
  $("summary").hidden = true;
  $("pager").hidden = true;
  setStatus(
    el(
      "div",
      {},
      el("p", {}, "This lecture has no questions left."),
      el("p", {}, el("button", { class: "primary", onclick: generate }, "Write new questions")),
    ),
  );
}

function renderSteps() {
  $("steps").replaceChildren(
    ...questions.map((_, i) =>
      el("button", {
        class: "step",
        title: `Question ${i + 1}`,
        "aria-label": `Question ${i + 1}`,
        onclick: () => show(i),
      }),
    ),
  );
}

function renderQuiz() {
  questions = session.quiz.questions;
  results = questions.map(() => null);
  renderHeader();
  setStatus(null);
  $("summary").hidden = true;
  $("questions").replaceChildren(
    ...questions.map((question, index) => {
      const { ask, confirmation } = deleteControls(question);
      return el(
        "li",
        { class: "card" },
        el(
          "div",
          { class: "question-head" },
          el("span", { class: "question-label" }, questionLabel(question, index)),
          ask,
        ),
        confirmation,
        el("p", { class: "question-text" }, ...mathText(question.question)),
        ...(question.kind === "multiple_choice" ? multipleChoice(question) : shortAnswer(question)),
      );
    }),
  );
  if (questions.length === 0) {
    showNoQuestions();
    return;
  }
  $("progress").hidden = false;

  if (!panelView) {
    renderProgress();
    return;
  }
  renderSteps();
  $("steps").hidden = false;
  $("pager").hidden = false;
  show(0);
}

function renderResults() {
  if (results.every((r) => r !== null)) renderSummary();
  else renderUnfinished();
}

function renderSummary() {
  const right = results.filter(Boolean).length;
  const rewatch = results.includes(false) ? "Rewatch the parts you missed. " : "";
  $("summary").replaceChildren(
    el("h2", {}, `You got ${right} of ${results.length}.`),
    el(
      "p",
      { class: "muted" },
      rewatch,
      "To review these questions over the coming weeks, export them to Anki from ",
      el("a", { href: lecturesUrl() }, "All lectures"),
      ".",
    ),
    ...summaryDetails(),
  );
}

function renderUnfinished() {
  const answered = results.filter((r) => r !== null).length;
  const right = results.filter(Boolean).length;
  const skipped = questions
    .map((question, index) => ({ question, index }))
    .filter(({ index }) => results[index] === null);
  $("summary").replaceChildren(
    el("h2", {}, `You've answered ${answered} of ${results.length}.`),
    el("p", { class: "muted" }, answered > 0 ? `${right} right so far.` : "Try them whenever you're ready."),
    el("h3", {}, "Not answered yet"),
    el(
      "ul",
      { class: "timed" },
      ...skipped.map(({ question, index }) =>
        el(
          "li",
          {},
          el("button", { class: "time", onclick: () => show(index) }, `Question ${index + 1}`),
          el("span", {}, ...mathText(question.question)),
        ),
      ),
    ),
    ...summaryDetails(),
  );
}

function summaryDetails() {
  const quiz = session.quiz;
  const missed = questions.filter((_, i) => results[i] === false);
  const children = [];
  if (missed.length > 0) {
    children.push(
      el("h3", {}, "Worth rewatching"),
      el(
        "ul",
        { class: "timed" },
        ...missed.map((q) => el("li", {}, timeButton(q.timestamp_seconds), el("span", {}, ...mathText(q.question)))),
      ),
    );
  }
  if (quiz.key_points) {
    if (quiz.key_points.length > 0) {
      children.push(
        el("h3", {}, "Key points"),
        el("ul", {}, ...quiz.key_points.map((p) => el("li", {}, ...mathText(p)))),
      );
    }
  } else {
    const core = quiz.ideas.filter((idea) => idea.weight === "core");
    if (core.length > 0) {
      children.push(
        el("h3", {}, "Key ideas"),
        el(
          "ul",
          { class: "timed" },
          ...core.map((idea) =>
            el(
              "li",
              {},
              timeButton(idea.timestamp_seconds),
              el(
                "div",
                { class: "idea" },
                el("span", {}, ...mathText(idea.idea)),
                idea.graph ? graphFigure(idea.graph) : null,
              ),
            ),
          ),
        ),
      );
    }
  }
  return children;
}

async function regenerate() {
  if (
    session.quiz?.answers.length > 0 &&
    !confirm("Write a new set of questions? This page will show the new set. Cards you exported to Anki stay there.")
  )
    return;
  await generate();
}

async function generate() {
  $("questions").replaceChildren();
  $("progress").hidden = true;
  $("summary").hidden = true;
  $("pager").hidden = true;
  $("stale").hidden = true;
  $("regenerate").disabled = true;
  setStatus(
    el(
      "div",
      {},
      el("p", {}, el("strong", {}, "Claude is writing your questions…")),
      el(
        "p",
        { class: "muted" },
        `From ${session.summary.words.toLocaleString()} words of transcript. This usually takes under a minute.`,
      ),
    ),
    { busy: true },
  );
  try {
    await postJson(`/sessions/${sessionId}/quiz`, {});
    // The lecture may still be recording: reload so the transcript reaches what the new questions cite.
    session = await fetchSession();
    renderTranscript();
    renderQuiz();
  } catch (error) {
    setStatus(
      el(
        "div",
        {},
        el("p", { class: "error" }, error.message),
        el("p", {}, el("button", { onclick: generate }, "Try again")),
      ),
    );
  } finally {
    $("regenerate").disabled = false;
  }
}

function fetchSession() {
  return api(`/sessions/${encodeURIComponent(sessionId)}`);
}

const isRecording = (state) => state?.recording?.sessionId === sessionId;

function listenThenAsk(onState) {
  const listener = (changes, area) => {
    if (area === "session" && changes.state) onState(changes.state.newValue);
  };
  chrome.storage.onChanged.addListener(listener);
  toBackground({ type: "status" }).then(onState, () => onState(null));
  return () => chrome.storage.onChanged.removeListener(listener);
}

function recordingDone() {
  return new Promise((resolve) => {
    const unlisten = listenThenAsk((state) => {
      if (isRecording(state)) return;
      unlisten();
      resolve();
    });
  });
}

async function waitForLastChunk() {
  setStatus(
    el(
      "div",
      {},
      el("p", {}, el("strong", {}, "Finishing the recording…")),
      el("p", { class: "muted" }, "Transcribing the last chunk of audio. Claude writes your questions right after."),
    ),
    { busy: true },
  );
  await recordingDone();
  setStatus(null);
}

async function pauseLecture() {
  const reply = await toBackground({ type: "playback", tabId: lectureTab, url: session.url, play: false }).catch(
    () => null,
  );
  if (!reply?.ok) return;
  $("lecture-bar-text").textContent =
    typeof reply.time === "number"
      ? `Paused at ${formatTime(reply.time)} while you answer.`
      : "Paused while you answer.";
  $("lecture-bar").hidden = false;
}

async function refreshAfterRecording() {
  try {
    session = await fetchSession();
  } catch {
    return;
  }
  renderHeader();
  renderTranscript();
}

async function resumeLecture() {
  $("resume").disabled = true;
  const reply = await toBackground({ type: "playback", tabId: lectureTab, url: session.url, play: true }).catch(
    () => null,
  );
  $("resume").disabled = false;
  if (!reply?.ok) {
    toast("Couldn't reach the lecture's video. Press play on the page.");
    return;
  }
  $("lecture-bar").hidden = true;
  if (!panelView) toBackground({ type: "focus", tabId: lectureTab }).catch(() => {});
}

async function load() {
  if (!sessionId) {
    $("title").textContent = "No lecture selected";
    return;
  }
  let recording;
  try {
    session = await fetchSession();
    lectureTab = Number.isInteger(panelTab) ? panelTab : session.tabId;
    renderHeader();
    recording = isRecording(await toBackground({ type: "status" }).catch(() => null));
    if (waitForRecording && recording) {
      await waitForLastChunk();
      recording = false;
      session = await fetchSession();
    }
  } catch (error) {
    $("title").textContent = "Couldn't load this lecture";
    setStatus(el("p", { class: "error" }, `${error.message}. Is the companion server running?`));
    return;
  }
  if (pauseOnOpen && recording) void pauseLecture();
  if (recording) recordingDone().then(refreshAfterRecording);
  renderHeader();
  renderTranscript();
  if (session.quiz) renderQuiz();
  else await generate();
}

$("back").href = lecturesUrl();
$("regenerate").addEventListener("click", regenerate);
$("stale-regenerate").addEventListener("click", regenerate);
$("resume").addEventListener("click", resumeLecture);
$("prev").addEventListener("click", showPrevious);
$("next").addEventListener("click", showNext);
$("open-tab").addEventListener("click", () =>
  chrome.tabs.create({ url: chrome.runtime.getURL(pageUrl({ inPanel: false })) }),
);
document.addEventListener("keydown", (event) => {
  if ($("pager").hidden || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.target instanceof Element && event.target.closest("textarea, input, select")) return;
  if (event.key === "ArrowRight") showNext();
  else if (event.key === "ArrowLeft") showPrevious();
});
load();
