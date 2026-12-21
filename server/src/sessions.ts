import type { Answer, Quiz } from "./quiz/schema.ts";
import type { Segment } from "./whisper.ts";

export type Chunk = {
  index: number;
  /** Seconds of listening before this chunk started. */
  captureTime: number;
  /** Video position when the chunk started, when the page exposed a <video>. */
  videoTime: number | null;
  playbackRate: number;
  duration: number;
  segments: Segment[];
};

export type Session = {
  id: string;
  title: string;
  url: string;
  tabId: number | null;
  createdAt: string;
  updatedAt: string;
  /** "auto" or a language code chosen in the popup. */
  language: string;
  detectedLanguage: string | null;
  subject: string | null;
  chunks: Chunk[];
  quiz: Quiz | null;
};

export type TranscriptLine = { time: number; text: string };

export type NewSession = Pick<Session, "title" | "url" | "tabId" | "language">;

/**
 * Where sessions are saved. It hands out one Session object per id and updates it after each
 * write, so requests holding the same session see each other's changes.
 */
export interface SessionStore {
  create(input: NewSession): Session;
  get(id: string): Session | null;
  list(): Session[];
  addChunk(session: Session, chunk: Chunk): void;
  saveDetectedLanguage(session: Session, language: string): void;
  setSubject(session: Session, subject: string | null): void;
  addQuiz(session: Session, quiz: Quiz): void;
  addAnswer(session: Session, answer: Answer): void;
  deleteQuestion(session: Session, questionId: string): void;
  /** Deletes the lecture's rows: its transcript, every quiz written for it and the answers to them. */
  deleteSession(session: Session): void;
  counts(): { lectures: number; quizzes: number; answers: number };
}

/** Whisper's language for the next chunk: the user's choice, else the language detected so far. */
export function languageFor(session: Session): string {
  if (session.language !== "auto") return session.language;
  return session.detectedLanguage ?? "auto";
}

/** The last words before chunk `index`, used as Whisper's prompt so terms stay consistent. */
export function promptBefore(session: Session, index: number): string {
  const previous = session.chunks.filter((c) => c.index < index).at(-1);
  if (!previous) return "";
  const words = previous.segments
    .map((s) => s.text)
    .join("")
    .trim()
    .split(/\s+/);
  return words.slice(-40).join(" ");
}

export function chunkStart(chunk: Chunk): number {
  return chunk.videoTime ?? chunk.captureTime;
}

const LINE_SECONDS = 10;

/**
 * The transcript as lines of ~10 seconds, each stamped with where it falls in the video (or in
 * the listening time). Finer lines let questions point at the right moment to rewatch.
 */
export function transcriptLines(session: Session): TranscriptLine[] {
  const lines: TranscriptLine[] = [];
  let current: TranscriptLine | null = null;

  for (const chunk of session.chunks) {
    // Segment times are in captured audio; at 2x playback the video moves twice as fast.
    const rate = chunk.videoTime === null ? 1 : chunk.playbackRate;
    for (const segment of chunk.segments) {
      const time = chunkStart(chunk) + segment.start * rate;
      // Whisper sometimes splits a word across segments; only break lines between words.
      const startsWord = /^\s/.test(segment.text) || current === null;
      if (current === null || (startsWord && time - current.time >= LINE_SECONDS)) {
        current = { time, text: "" };
        lines.push(current);
      }
      current.text += segment.text;
    }
    // Chunks are cut in pauses, so the next chunk starts a new word.
    if (current) current.text += " ";
  }

  return lines
    .map((line) => ({ time: line.time, text: line.text.replace(/\s+/g, " ").trim() }))
    .filter((line) => line.text !== "");
}

export function listenedSeconds(session: Session): number {
  return session.chunks.reduce((sum, c) => sum + c.duration, 0);
}

export function wordCount(session: Session): number {
  return transcriptLines(session).reduce((sum, line) => sum + line.text.split(/\s+/).length, 0);
}

export function summarize(session: Session) {
  return {
    id: session.id,
    title: session.quiz?.title || session.title,
    url: session.url,
    createdAt: session.createdAt,
    listenedSeconds: Math.round(listenedSeconds(session)),
    words: wordCount(session),
    subject: session.subject,
    deck: deckOf(session),
    hasQuiz: session.quiz !== null,
    questions: session.quiz?.questions.length ?? 0,
  };
}

const MAX_SUBJECT_CHARS = 80;
const UNSORTED_DECK = "Lecture Memo";

export const deckOf = (session: Session) => session.subject ?? UNSORTED_DECK;

/**
 * A subject as an Anki deck name: "::" separates a deck from its parent, so the parts are trimmed
 * and empty ones dropped. Anki matches deck names regardless of case, so an existing subject with
 * the same name wins and the decks don't split over capitalization.
 */
export function cleanSubject(text: string, existing: string[] = []): string | null {
  const parts = text
    .replace(/\p{Cc}/gu, "")
    .split("::")
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const subject = parts
    .join("::")
    .slice(0, MAX_SUBJECT_CHARS)
    .replace(/[:\s]+$/, "");
  if (!subject) return null;
  return existing.find((known) => known.toLowerCase() === subject.toLowerCase()) ?? subject;
}

export function subjectsInUse(sessions: Session[]): string[] {
  const counts = new Map<string, number>();
  for (const session of sessions) {
    if (session.subject) counts.set(session.subject, (counts.get(session.subject) ?? 0) + 1);
  }
  return [...counts].sort(([a, x], [b, y]) => y - x || a.localeCompare(b)).map(([subject]) => subject);
}
