import { api, formatTime, isYouTube, postJson, toBackground } from "./config.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const sessionId = params.get("session");
/** A review shows only the questions that are due today, and hides the choices until you've tried to recall. */
const reviewMode = params.get("mode") === "review";

let session = null;
/** The questions on the page: the whole quiz, or the ones due in a review. */
let questions = [];
let results = [];
/** The review schedule as of the last saved answer. */
let review = null;
/** Answers are saved one after another, so the last reply has the schedule with all of them. */
let saving = Promise.resolve();
let toastTimer = null;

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
    let reply = await toBackground({ type: "seek", tabId: session.tabId, url, time, reopen: false });
    if (reply?.ok) return;
    // The lecture tab is closed or was reloaded, which the extension can only fix with site access.
    await requestSiteAccess(url);
    reply = await toBackground({ type: "seek", tabId: session.tabId, url, time });
    if (reply?.tabId) session.tabId = reply.tabId;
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
const inDaysText = (days) => (days === 1 ? "tomorrow" : `in ${days} days`);

function renderHeader() {
  const quiz = session.quiz;
  const title = quiz?.title || session.title || "Untitled lecture";
  $("title").textContent = title;
  document.title = `${reviewMode ? "Review: " : ""}${title} · Lecture Memo`;
  $("eyebrow").textContent = reviewMode ? "Lecture Memo · Review" : "Lecture Memo";

  const parts = [
    `${formatTime(session.summary.listenedSeconds)} listened`,
    `${session.summary.words.toLocaleString()} words`,
  ];
  // Older quizzes have one made-up idea per question, which isn't worth counting.
  if (quiz && !quiz.key_points) parts.push(plural(quiz.ideas.length, "idea", "ideas"));
  if (quiz) parts.push(`${quiz.questions.length} questions by ${quiz.model}`);
  $("meta").textContent = parts.join(" · ");

  if (session.url) {
    $("source").href = session.url;
    $("source").hidden = false;
  }
  $("regenerate").hidden = !quiz || reviewMode;
  $("stale").hidden = !quiz || reviewMode || session.summary.words <= (quiz.transcriptWords ?? 0) + 60;

  renderDueBanner();
}

function renderDueBanner() {
  const due = session.summary.review?.questionIds.length ?? 0;
  $("due").hidden = reviewMode || due === 0;
  $("due-text").textContent =
    `${plural(due, "question", "questions")} from this lecture ${due === 1 ? "is" : "are"} due for review.`;
}

function reviewUrl() {
  return `quiz.html?session=${encodeURIComponent(sessionId)}&mode=review`;
}

function renderTranscript() {
  const lines = session.transcript ?? [];
  $("transcript").replaceChildren(...lines.map((line) => transcriptLine(line)));
  $("transcript-summary").textContent = `Transcript (${session.summary.words.toLocaleString()} words)`;
  $("transcript-box").hidden = lines.length === 0;
}

function saveAnswer(question, correct) {
  const body = { quiz: session.quiz.generatedAt, question_id: question.id, correct };
  saving = saving.then(async () => {
    try {
      ({ review } = await postJson(`/sessions/${encodeURIComponent(sessionId)}/answers`, body));
      session.summary.review = review;
      session.quiz.answers.push({ question_id: question.id, correct, at: new Date().toISOString() });
      renderDueBanner();
    } catch (error) {
      toast(`Couldn't save your answer, so it won't count toward reviews. ${error.message}`);
    }
  });
  return saving;
}

function record(index, correct) {
  results[index] = correct;
  const answered = results.filter((r) => r !== null).length;
  const right = results.filter((r) => r === true).length;
  $("bar-fill").style.width = `${(answered / results.length) * 100}%`;
  $("progress-text").textContent = `${answered} of ${results.length} answered · ${right} right`;
  const saved = saveAnswer(questions[index], correct);
  if (answered === results.length) saved.then(renderSummary);
}

function multipleChoice(question, index) {
  const feedback = el("div", { class: "feedback", hidden: true });
  const options = shuffle([{ text: question.answer, why_wrong: "" }, ...question.wrong_choices]);
  const buttons = options.map((option) => {
    const button = el("button", { class: "choice", onclick: () => answer(option) }, option.text);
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
            el("p", {}, picked.why_wrong),
            el("p", { class: "label" }, "The answer"),
          ]
        : [];
    feedback.replaceChildren(
      el("p", { class: `verdict ${correct ? "good" : "bad"}` }, correct ? "Correct." : "Not quite."),
      ...aboutPick,
      el("p", {}, question.explanation),
      questionSource(question.timestamp_seconds),
    );
    feedback.hidden = false;
    record(index, correct);
  }

  if (!reviewMode) return [choices, feedback];

  // In a review the choices may look familiar, so recall first and recognize second.
  choices.hidden = true;
  const recall = el(
    "div",
    { class: "recall" },
    el(
      "button",
      {
        class: "primary",
        onclick: () => {
          recall.remove();
          choices.hidden = false;
        },
      },
      "Show choices",
    ),
    el("span", { class: "muted" }, "Think of the answer before you look."),
  );
  return [recall, choices, feedback];
}

/**
 * The model answer's key points as a checklist. Students judge a whole answer too kindly; ticking
 * each point they covered is more honest, and it only counts as right if they covered them all.
 */
function checklist(question, index) {
  const boxes = question.key_elements.map((point) => {
    const box = el("input", { type: "checkbox" });
    return { box, item: el("label", { class: "check" }, box, el("span", {}, point)) };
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
    record(index, correct);
  }

  return [
    el("p", { class: "label" }, "Tick what your answer covered"),
    el("div", { class: "checklist" }, ...boxes.map((b) => b.item)),
    done,
    verdict,
  ];
}

/** For questions without key points, written before the checklist existed. */
function selfGrade(index) {
  const gotIt = el("button", { onclick: () => grade(true) }, "I got it");
  const missed = el("button", { onclick: () => grade(false) }, "I missed it");
  function grade(correct) {
    gotIt.disabled = true;
    missed.disabled = true;
    (correct ? gotIt : missed).classList.add(correct ? "picked-good" : "picked-bad");
    record(index, correct);
  }
  return el("div", { class: "grade" }, el("span", { class: "muted" }, "How did you do?"), gotIt, missed);
}

function shortAnswer(question, index) {
  const input = el("textarea", { rows: "3", placeholder: "Answer in your own words first, then check." });
  const feedback = el("div", { class: "feedback", hidden: true });
  const reveal = el("button", { class: "primary", onclick: show }, "Show answer");

  function show() {
    reveal.hidden = true;
    input.readOnly = true;
    const hasChecklist = question.key_elements.length > 0;
    feedback.replaceChildren(
      el("p", { class: "label" }, "Model answer"),
      el("p", {}, question.answer),
      ...(hasChecklist ? checklist(question, index) : []),
      el("p", { class: "label" }, "Why"),
      el("p", {}, question.explanation),
      questionSource(question.timestamp_seconds),
      hasChecklist ? null : selfGrade(index),
    );
    feedback.hidden = false;
  }

  return [input, reveal, feedback];
}

function nextReviewText() {
  const next = review?.next;
  if (next) return `${plural(next.ideas, "idea comes", "ideas come")} back for review ${inDaysText(next.inDays)}.`;
  return "Nothing else is scheduled for review in this lecture.";
}

function renderNothingDue() {
  $("questions").replaceChildren();
  $("progress").hidden = true;
  $("summary").hidden = true;
  setStatus(
    el(
      "div",
      {},
      el("p", {}, el("strong", {}, "Nothing to review in this lecture today.")),
      el("p", { class: "muted" }, nextReviewText()),
      el(
        "p",
        {},
        el("a", { href: `quiz.html?session=${encodeURIComponent(sessionId)}` }, "Take the whole quiz instead"),
      ),
    ),
  );
}

function renderQuiz() {
  const quiz = session.quiz;
  review = session.summary.review;
  const due = new Set(review?.questionIds ?? []);
  questions = reviewMode ? quiz.questions.filter((q) => due.has(q.id)) : quiz.questions;
  results = questions.map(() => null);
  renderHeader();
  if (questions.length === 0) {
    renderNothingDue();
    return;
  }

  setStatus(null);
  $("summary").hidden = true;
  $("progress").hidden = false;
  $("bar-fill").style.width = "0";
  $("progress-text").textContent = `0 of ${results.length} answered`;

  $("questions").replaceChildren(
    ...questions.map((question, index) =>
      el(
        "li",
        { class: "card" },
        el(
          "div",
          { class: "question-head" },
          el(
            "span",
            {},
            `Question ${index + 1} · ${question.kind === "multiple_choice" ? "Multiple choice" : "Short answer"}`,
          ),
        ),
        el("p", { class: "question-text" }, question.question),
        ...(question.kind === "multiple_choice" ? multipleChoice(question, index) : shortAnswer(question, index)),
      ),
    ),
  );
}

function renderSummary() {
  const quiz = session.quiz;
  const right = results.filter(Boolean).length;
  const missed = questions.filter((_, i) => results[i] === false);
  const rewatch = missed.length > 0 ? "Rewatch the parts you missed. " : "";
  // Without a saved answer there's no schedule to report.
  const schedule = review ? `${nextReviewText()} Lectures with questions due are listed at the top of the popup.` : "";

  const note = `${rewatch}${schedule}`.trim();

  const children = [el("h2", {}, `You got ${right} of ${results.length}.`)];
  if (note) children.push(el("p", { class: "muted" }, note));
  if (missed.length > 0) {
    children.push(
      el("h3", {}, "Worth rewatching"),
      el(
        "ul",
        { class: "timed" },
        ...missed.map((q) => el("li", {}, timeButton(q.timestamp_seconds), el("span", {}, q.question))),
      ),
    );
  }
  if (quiz.key_points) {
    if (quiz.key_points.length > 0) {
      children.push(el("h3", {}, "Key points"), el("ul", {}, ...quiz.key_points.map((p) => el("li", {}, p))));
    }
  } else {
    const core = quiz.ideas.filter((idea) => idea.weight === "core");
    if (core.length > 0) {
      children.push(
        el("h3", {}, "Key ideas"),
        el(
          "ul",
          { class: "timed" },
          ...core.map((idea) => el("li", {}, timeButton(idea.timestamp_seconds), el("span", {}, idea.idea))),
        ),
      );
    }
  }
  $("summary").replaceChildren(...children);
  $("summary").hidden = false;
}

/** New questions replace the old ones and their answers, so the review schedule starts over. */
async function regenerate() {
  if (
    session.quiz?.answers.length > 0 &&
    !confirm("A new set of questions starts this lecture's review schedule over. Write new questions?")
  )
    return;
  await generate();
}

async function generate() {
  $("questions").replaceChildren();
  $("progress").hidden = true;
  $("summary").hidden = true;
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
    session = await api(`/sessions/${encodeURIComponent(sessionId)}`);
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

async function load() {
  if (!sessionId) {
    $("title").textContent = "No lecture selected";
    return;
  }
  try {
    session = await api(`/sessions/${encodeURIComponent(sessionId)}`);
  } catch (error) {
    $("title").textContent = "Couldn't load this lecture";
    setStatus(el("p", { class: "error" }, `${error.message}. Is the companion server running?`));
    return;
  }
  renderHeader();
  renderTranscript();
  if (session.quiz) renderQuiz();
  else if (!reviewMode) await generate();
  else {
    setStatus(
      el(
        "p",
        {},
        "This lecture has no questions yet. ",
        el("a", { href: `quiz.html?session=${encodeURIComponent(sessionId)}` }, "Write them now"),
      ),
    );
  }
}

$("regenerate").addEventListener("click", regenerate);
$("stale-regenerate").addEventListener("click", regenerate);
$("due-review").addEventListener("click", () => location.assign(reviewUrl()));
load();
