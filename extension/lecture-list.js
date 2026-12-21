import { formatTime } from "./config.js";

function dateText(session) {
  return new Date(session.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

const plural = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** `details` are text or elements, shown in one line separated by dots. */
function sessionRow(session, details, label, onClick) {
  const li = document.createElement("li");
  const info = document.createElement("div");
  info.className = "session-info";
  const title = document.createElement("div");
  title.className = "session-title";
  title.textContent = session.title || session.url || "Untitled lecture";
  title.title = title.textContent;
  const meta = document.createElement("div");
  meta.className = "session-meta";
  details.forEach((detail, index) => meta.append(...(index > 0 ? [" · ", detail] : [detail])));
  info.append(title, meta);

  const button = document.createElement("button");
  button.textContent = label;
  button.addEventListener("click", onClick);
  li.append(info, button);
  return li;
}

/**
 * A row for each lecture with a transcript. `subject(session)` returns what to show for its
 * subject, its name by default. `open(session)` runs in the click, so it can still open a side panel.
 */
export function lectureRows(sessions, open, { limit = Infinity, subject = (session) => session.subject } = {}) {
  return sessions
    .filter((s) => s.words > 0)
    .slice(0, limit)
    .map((s) => {
      const details = [dateText(s), formatTime(s.listenedSeconds), plural(s.words, "word", "words")];
      const shownSubject = subject(s);
      if (shownSubject) details.unshift(shownSubject);
      if (s.matchingQuestions) details.push(plural(s.matchingQuestions, "matching question", "matching questions"));
      return sessionRow(s, details, s.hasQuiz ? "Quiz" : "Make quiz", () => open(s));
    });
}
