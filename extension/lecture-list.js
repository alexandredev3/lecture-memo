import { formatTime } from "./config.js";

function dateText(session) {
  return new Date(session.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" });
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

/**
 * Rows for every lecture with questions due, however old: reviews only work if they happen.
 * `open(session, mode)` runs in the click, so it can still open a side panel.
 */
export function dueRows(sessions, open) {
  return sessions
    .filter((s) => (s.review?.questionIds.length ?? 0) > 0)
    .map((s) => {
      const count = s.review.questionIds.length;
      return sessionRow(s, `${count} question${count === 1 ? "" : "s"} due · ${dateText(s)}`, "Review", () =>
        open(s, "review"),
      );
    });
}

export function lectureRows(sessions, open, limit = Infinity) {
  return sessions
    .filter((s) => s.words > 0)
    .slice(0, limit)
    .map((s) =>
      sessionRow(
        s,
        `${dateText(s)} · ${formatTime(s.listenedSeconds)} · ${s.words.toLocaleString()} words`,
        s.hasQuiz ? "Quiz" : "Make quiz",
        () => open(s, null),
      ),
    );
}
