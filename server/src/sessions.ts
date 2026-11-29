import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { db, transaction } from "./db/index.ts";
import { upgradeQuiz, type Answer, type Quiz } from "./quiz/schema.ts";
import { reviewSummary } from "./review.ts";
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
  chunks: Chunk[];
  quiz: Quiz | null;
};

export type TranscriptLine = { time: number; text: string };

type SessionRow = {
  id: string;
  title: string;
  url: string;
  tab_id: number | null;
  language: string;
  detected_language: string | null;
  created_at: string;
  updated_at: string;
};

type ChunkRow = {
  chunk_index: number;
  capture_time: number;
  video_time: number | null;
  playback_rate: number;
  duration: number;
  segments: string;
};

type QuizRow = {
  id: number;
  generated_at: string;
  provider: string;
  model: string;
  transcript_words: number;
  content: string;
};

type AnswerRow = {
  question_id: string;
  correct: number;
  answered_at: string;
  response: string | null;
  covered_key_elements: string | null;
};

type QuizContent = Pick<Quiz, "title" | "language" | "ideas" | "questions" | "key_points">;

const caches = new WeakMap<DatabaseSync, Map<string, Session>>();

function sessionCache(): Map<string, Session> {
  let cache = caches.get(db());
  if (!cache) {
    cache = new Map();
    caches.set(db(), cache);
  }
  return cache;
}

const ID_PATTERN = /^[A-Za-z0-9-]+$/;

export const isSessionId = (id: string) => ID_PATTERN.test(id);

function newId(): string {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  return `${stamp}-${crypto.randomBytes(3).toString("hex")}`;
}

function readQuiz(sessionId: string): Quiz | null {
  const row = db()
    .prepare("SELECT * FROM quizzes WHERE session_id = ? ORDER BY generated_at DESC, id DESC LIMIT 1")
    .get(sessionId) as QuizRow | undefined;
  if (!row) return null;
  const answers = (
    db()
      .prepare(
        "SELECT question_id, correct, answered_at, response, covered_key_elements FROM answers WHERE quiz_id = ? ORDER BY id",
      )
      .all(row.id) as AnswerRow[]
  ).map((answer): Answer => ({
    question_id: answer.question_id,
    correct: answer.correct === 1,
    at: answer.answered_at,
    ...(answer.response === null ? {} : { response: answer.response }),
    ...(answer.covered_key_elements === null
      ? {}
      : { covered_key_elements: JSON.parse(answer.covered_key_elements) as string[] }),
  }));
  const content = JSON.parse(row.content) as QuizContent;
  return upgradeQuiz({
    ...content,
    answers,
    generatedAt: row.generated_at,
    provider: row.provider,
    model: row.model,
    transcriptWords: row.transcript_words,
  });
}

function readSession(id: string): Session | null {
  const row = db().prepare("SELECT * FROM sessions WHERE id = ?").get(id) as SessionRow | undefined;
  if (!row) return null;
  const chunks = (
    db().prepare("SELECT * FROM chunks WHERE session_id = ? ORDER BY chunk_index").all(id) as ChunkRow[]
  ).map((chunk): Chunk => ({
    index: chunk.chunk_index,
    captureTime: chunk.capture_time,
    videoTime: chunk.video_time,
    playbackRate: chunk.playback_rate,
    duration: chunk.duration,
    segments: JSON.parse(chunk.segments) as Segment[],
  }));
  return {
    id: row.id,
    title: row.title,
    url: row.url,
    tabId: row.tab_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    language: row.language,
    detectedLanguage: row.detected_language,
    chunks,
    quiz: readQuiz(id),
  };
}

function insertSession(session: Session): void {
  db()
    .prepare(
      `INSERT INTO sessions (id, title, url, tab_id, language, detected_language, created_at, updated_at)
       VALUES (:id, :title, :url, :tab_id, :language, :detected_language, :created_at, :updated_at)`,
    )
    .run({
      id: session.id,
      title: session.title,
      url: session.url,
      tab_id: session.tabId,
      language: session.language,
      detected_language: session.detectedLanguage,
      created_at: session.createdAt,
      updated_at: session.updatedAt,
    });
}

function upsertChunk(sessionId: string, chunk: Chunk): void {
  db()
    .prepare(
      `INSERT OR REPLACE INTO chunks (session_id, chunk_index, capture_time, video_time, playback_rate, duration, segments)
       VALUES (:session_id, :chunk_index, :capture_time, :video_time, :playback_rate, :duration, :segments)`,
    )
    .run({
      session_id: sessionId,
      chunk_index: chunk.index,
      capture_time: chunk.captureTime,
      video_time: chunk.videoTime,
      playback_rate: chunk.playbackRate,
      duration: chunk.duration,
      segments: JSON.stringify(chunk.segments),
    });
}

function insertAnswer(sessionId: string, generatedAt: string, answer: Answer): void {
  const { changes } = db()
    .prepare(
      `INSERT INTO answers (quiz_id, question_id, correct, answered_at, response, covered_key_elements)
       SELECT id, :question_id, :correct, :answered_at, :response, :covered_key_elements
       FROM quizzes WHERE session_id = :session_id AND generated_at = :generated_at`,
    )
    .run({
      session_id: sessionId,
      generated_at: generatedAt,
      question_id: answer.question_id,
      correct: answer.correct ? 1 : 0,
      answered_at: answer.at,
      response: answer.response ?? null,
      covered_key_elements: answer.covered_key_elements ? JSON.stringify(answer.covered_key_elements) : null,
    });
  if (Number(changes) === 0) throw new Error("The quiz this answer belongs to isn't saved");
}

function insertQuiz(sessionId: string, quiz: Quiz): void {
  const content: QuizContent = {
    title: quiz.title,
    language: quiz.language,
    ideas: quiz.ideas,
    questions: quiz.questions,
    ...(quiz.key_points ? { key_points: quiz.key_points } : {}),
  };
  db()
    .prepare(
      `INSERT INTO quizzes (session_id, generated_at, provider, model, transcript_words, content)
       VALUES (:session_id, :generated_at, :provider, :model, :transcript_words, :content)`,
    )
    .run({
      session_id: sessionId,
      generated_at: quiz.generatedAt,
      provider: quiz.provider,
      model: quiz.model,
      transcript_words: quiz.transcriptWords,
      content: JSON.stringify(content),
    });
  for (const answer of quiz.answers) insertAnswer(sessionId, quiz.generatedAt, answer);
}

function touch(session: Session): string {
  const now = new Date().toISOString();
  db().prepare("UPDATE sessions SET updated_at = ? WHERE id = ?").run(now, session.id);
  return now;
}

export function createSession(input: { title: string; url: string; tabId: number | null; language: string }): Session {
  const now = new Date().toISOString();
  const session: Session = {
    id: newId(),
    title: input.title,
    url: input.url,
    tabId: input.tabId,
    createdAt: now,
    updatedAt: now,
    language: input.language || "auto",
    detectedLanguage: null,
    chunks: [],
    quiz: null,
  };
  insertSession(session);
  sessionCache().set(session.id, session);
  return session;
}

export function getSession(id: string): Session | null {
  if (!isSessionId(id)) return null;
  const sessions = sessionCache();
  const known = sessions.get(id);
  if (known) return known;
  const session = readSession(id);
  if (session) sessions.set(id, session);
  return session;
}

export function listSessions(): Session[] {
  const rows = db().prepare("SELECT id FROM sessions ORDER BY created_at DESC").all() as Array<{ id: string }>;
  return rows.map((row) => getSession(row.id)).filter((s): s is Session => s !== null);
}

export function replaceSession(session: Session): void {
  transaction(() => {
    db().prepare("DELETE FROM sessions WHERE id = ?").run(session.id);
    insertSession(session);
    for (const chunk of session.chunks) upsertChunk(session.id, chunk);
    if (session.quiz) insertQuiz(session.id, session.quiz);
  });
  sessionCache().set(session.id, session);
}

function persist(session: Session, writeRows: () => void, updateMemory: () => void): void {
  session.updatedAt = transaction(() => {
    writeRows();
    return touch(session);
  });
  updateMemory();
}

export function addChunk(session: Session, chunk: Chunk): void {
  persist(
    session,
    () => upsertChunk(session.id, chunk),
    () => {
      session.chunks = session.chunks.filter((c) => c.index !== chunk.index);
      session.chunks.push(chunk);
      session.chunks.sort((a, b) => a.index - b.index);
    },
  );
}

export function saveDetectedLanguage(session: Session, language: string): void {
  persist(
    session,
    () => db().prepare("UPDATE sessions SET detected_language = ? WHERE id = ?").run(language, session.id),
    () => (session.detectedLanguage = language),
  );
}

export function addQuiz(session: Session, quiz: Quiz): void {
  persist(
    session,
    () => insertQuiz(session.id, quiz),
    () => (session.quiz = quiz),
  );
}

export function addAnswer(session: Session, answer: Answer): void {
  const quiz = session.quiz;
  if (!quiz) return;
  persist(
    session,
    () => insertAnswer(session.id, quiz.generatedAt, answer),
    () => quiz.answers.push(answer),
  );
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
    hasQuiz: session.quiz !== null,
    review: session.quiz ? reviewSummary(session.quiz) : null,
  };
}
