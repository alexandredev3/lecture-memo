import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.ts";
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

const sessionsDir = () => path.join(config.dataDir, "sessions");
const cache = new Map<string, Session>();
const writes = new Map<string, Promise<void>>();

const ID_PATTERN = /^[A-Za-z0-9-]+$/;

function newId(): string {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  return `${stamp}-${crypto.randomBytes(3).toString("hex")}`;
}

function persist(session: Session): Promise<void> {
  session.updatedAt = new Date().toISOString();
  const file = path.join(sessionsDir(), `${session.id}.json`);
  const json = JSON.stringify(session, null, 2);
  const previous = writes.get(session.id) ?? Promise.resolve();
  const next = previous.then(async () => {
    await fs.mkdir(sessionsDir(), { recursive: true });
    await fs.writeFile(`${file}.tmp`, json);
    await fs.rename(`${file}.tmp`, file);
  });
  writes.set(
    session.id,
    next.catch(() => {}),
  );
  return next;
}

export async function createSession(input: {
  title: string;
  url: string;
  tabId: number | null;
  language: string;
}): Promise<Session> {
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
  cache.set(session.id, session);
  await persist(session);
  return session;
}

export async function getSession(id: string): Promise<Session | null> {
  if (!ID_PATTERN.test(id)) return null;
  const cached = cache.get(id);
  if (cached) return cached;
  try {
    const raw = await fs.readFile(path.join(sessionsDir(), `${id}.json`), "utf8");
    const session = JSON.parse(raw) as Session;
    if (session.quiz) session.quiz = upgradeQuiz(session.quiz);
    cache.set(id, session);
    return session;
  } catch {
    return null;
  }
}

export async function listSessions(): Promise<Session[]> {
  let files: string[];
  try {
    files = await fs.readdir(sessionsDir());
  } catch {
    return [];
  }
  const ids = files.filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -".json".length));
  const sessions = await Promise.all(ids.map(getSession));
  return sessions.filter((s): s is Session => s !== null).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function addChunk(session: Session, chunk: Chunk): Promise<void> {
  session.chunks = session.chunks.filter((c) => c.index !== chunk.index);
  session.chunks.push(chunk);
  session.chunks.sort((a, b) => a.index - b.index);
  await persist(session);
}

export async function saveDetectedLanguage(session: Session, language: string): Promise<void> {
  session.detectedLanguage = language;
  await persist(session);
}

export async function saveQuiz(session: Session, quiz: Quiz): Promise<void> {
  session.quiz = quiz;
  await persist(session);
}

export async function saveAnswer(session: Session, answer: Answer): Promise<void> {
  session.quiz?.answers.push(answer);
  await persist(session);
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
