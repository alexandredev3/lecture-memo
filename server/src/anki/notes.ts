import crypto from "node:crypto";
import { formatTime } from "../quiz/prompt.ts";
import type { Graph, Idea, Question, Quiz } from "../quiz/schema.ts";
import { deckOf, type Session } from "../sessions.ts";
import type { Fields } from "./note-type.ts";

export type GraphImage = { png: Buffer; alt: string };

export type HexColor = string & { readonly brand: "HexColor" };

export const hexColor = (value: unknown): HexColor | null =>
  typeof value === "string" && /^#[0-9a-f]{3,8}$/i.test(value) ? (value as HexColor) : null;

export type Palette = Array<HexColor | null>;

export type AnkiNote = {
  guid: string;
  deck: string;
  fields: Fields;
  tags: string[];
  /** Seconds since 1970. Anki only replaces a note it already has with a newer one. */
  modified: number;
};

type Exported = { session: Session; quiz: Quiz };

function exported(sessions: Session[]): Exported[] {
  return sessions
    .flatMap((session) => (session.quiz ? [{ session, quiz: session.quiz }] : []))
    .sort((a, b) => a.session.createdAt.localeCompare(b.session.createdAt));
}

const hash = (...parts: string[]) => crypto.createHash("sha256").update(parts.join("\n")).digest("hex").slice(0, 16);

/** The same question always gets the same id, so exporting it again doesn't make a second card. */
const noteGuid = (session: Session, quiz: Quiz, question: Question) =>
  `lecture-memo-${hash(session.id, quiz.generatedAt, question.id)}`;

const graphFile = (session: Session, quiz: Quiz, idea: Idea) =>
  `lecture-memo-${hash(session.id, quiz.generatedAt, idea.id)}.png`;

function graphIdeas(quiz: Quiz, question: Question): Array<Idea & { graph: Graph }> {
  return quiz.ideas.filter(
    (idea): idea is Idea & { graph: Graph } => idea.graph !== null && question.idea_ids.includes(idea.id),
  );
}

export function graphsToDraw(sessions: Session[]): Array<{ file: string; graph: Graph }> {
  const graphs = new Map<string, Graph>();
  for (const { session, quiz } of exported(sessions)) {
    for (const question of quiz.questions) {
      for (const idea of graphIdeas(quiz, question)) graphs.set(graphFile(session, quiz, idea), idea.graph);
    }
  }
  return [...graphs].map(([file, graph]) => ({ file, graph }));
}

export function deckNames(sessions: Session[]): string[] {
  return [...new Set(exported(sessions).map(({ session }) => deckOf(session)))].sort((a, b) => a.localeCompare(b));
}

export function cardCount(sessions: Session[]): number {
  return exported(sessions).reduce((sum, { quiz }) => sum + quiz.questions.length, 0);
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Formulas stay between \( and \), which Anki renders with MathJax. */
const html = (text: string) => escapeHtml(text.trim()).replace(/\r?\n/g, "<br>");

const list = (items: string[], className = "") =>
  items.length === 0 ? "" : `<ul${className ? ` class="${className}"` : ""}>${items.join("")}</ul>`;

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

function linkAt(href: string, seconds: number): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (/(^|\.)youtube\.com$/.test(url.hostname) || url.hostname === "youtu.be") {
    url.searchParams.set("t", `${Math.floor(seconds)}s`);
  }
  return url.href;
}

function lectureField(session: Session, quiz: Quiz, question: Question): string {
  const title = escapeHtml(quiz.title || session.title || "the lecture");
  const href = linkAt(session.url, question.timestamp_seconds);
  const lecture = href ? `<a href="${escapeHtml(href)}">${title}</a>` : title;
  return `Taught at ${formatTime(question.timestamp_seconds)} in ${lecture}`;
}

function graphHtml(graph: Graph, image: GraphImage | undefined, file: string, palette: Palette): string {
  const picture = image ? `<img src="${file}" alt="${escapeHtml(image.alt)}">` : "";
  const legend = graph.curves.map((curve, index) => {
    const color = graph.curves.length > 1 ? palette[index] : null;
    const swatch = color ? `<span class="lm-swatch" style="background: ${color}"></span>` : "";
    return `<li>${swatch}${html(`\\(${curve.label || "y"} = ${curve.latex}\\)`)}</li>`;
  });
  const caption = graph.caption ? `<p class="lm-caption">${html(graph.caption)}</p>` : "";
  return `<div class="lm-graph">${picture}${list(legend, "lm-legend")}${caption}</div>`;
}

function fields(
  { session, quiz }: Exported,
  question: Question,
  images: Map<string, GraphImage>,
  palette: Palette,
): Fields {
  const multipleChoice = question.kind === "multiple_choice";
  const choices = [question.answer, ...question.wrong_choices.map((choice) => choice.text)];
  const wrong = question.wrong_choices.map((choice) => {
    const why = choice.why_wrong ? `<div class="lm-why">${html(choice.why_wrong)}</div>` : "";
    return `<li>${html(choice.text)}${why}</li>`;
  });
  const graphs = graphIdeas(quiz, question).map((idea) => {
    const file = graphFile(session, quiz, idea);
    return graphHtml(idea.graph, images.get(file), file, palette);
  });
  return {
    Question: html(question.question),
    Choices: multipleChoice ? list(shuffle(choices).map((choice) => `<li>${html(choice)}</li>`)) : "",
    Answer: html(question.answer),
    "Key points": list(question.key_elements.map((point) => `<li>${html(point)}</li>`)),
    Explanation: html(question.explanation),
    "Wrong choices": multipleChoice ? list(wrong) : "",
    Graphs: graphs.join(""),
    Lecture: lectureField(session, quiz, question),
  };
}

/** Anki tags can't hold spaces. */
function lectureTag(session: Session, quiz: Quiz): string {
  const name = (quiz.title || session.title)
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}]+/gu, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
  return `lecture-memo::${name || session.id}`;
}

export function ankiNotes(sessions: Session[], images: Map<string, GraphImage>, palette: Palette): AnkiNote[] {
  return exported(sessions).flatMap((lecture) => {
    const { session, quiz } = lecture;
    const modified = Math.floor(Date.parse(quiz.generatedAt) / 1000);
    return quiz.questions.map((question) => ({
      guid: noteGuid(session, quiz, question),
      deck: deckOf(session),
      fields: fields(lecture, question, images, palette),
      tags: ["lecture-memo", lectureTag(session, quiz)],
      modified,
    }));
  });
}
