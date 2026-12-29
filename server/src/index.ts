import http from "node:http";
import path from "node:path";
import { exportPackage, exportPlan, graphFiles, hexColor, type GraphImage, type Palette } from "./anki/index.ts";
import { config } from "./config.ts";
import {
  DatabaseFileError,
  closeDatabase,
  currentDatabase,
  databaseFile,
  databaseInfo,
  openStartupDatabase,
  store,
  switchDatabase,
} from "./db/index.ts";
import { canUseFinder, chooseFile, revealInFinder } from "./finder.ts";
import { llm } from "./llm/index.ts";
import { NotEnoughTranscriptError, generateQuiz, quizModel } from "./quiz/generate.ts";
import { MAX_QUESTIONS } from "./quiz/prompt.ts";
import type { Answer, Quiz } from "./quiz/schema.ts";
import { searchSessions } from "./search.ts";
import {
  cleanSubject,
  languageFor,
  promptBefore,
  subjectsInUse,
  summarize,
  transcriptLines,
  type Session,
} from "./sessions.ts";
import { sortIntoSubjects } from "./subjects.ts";
import { startWhisper, stopWhisper, transcribe, whisperReady } from "./whisper.ts";

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const MAX_BODY_BYTES = 20 * 1024 * 1024;
const MAX_EXPORT_BODY_BYTES = 200 * 1024 * 1024;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_RESPONSE_CHARS = 10_000;
const ALLOWED_HOSTS = new Set([`127.0.0.1:${config.port}`, `localhost:${config.port}`]);
const quizzesInFlight = new Map<string, Promise<Quiz>>();
const chunksInFlight = new Map<string, number>();
let sortingSubjects: Promise<{ sorted: number }> | null = null;

function send(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readBody(req: http.IncomingMessage, limit = MAX_BODY_BYTES): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    size += (part as Buffer).length;
    if (size > limit) throw new HttpError(413, "Request body too large");
    parts.push(part as Buffer);
  }
  return Buffer.concat(parts);
}

async function readJson(req: http.IncomingMessage, limit = MAX_BODY_BYTES): Promise<Record<string, unknown>> {
  const body = await readBody(req, limit);
  if (body.length === 0) return {};
  try {
    return JSON.parse(body.toString("utf8")) as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "Body is not valid JSON");
  }
}

function numberParam(params: URLSearchParams, name: string): number | null {
  const raw = params.get(name);
  if (raw === null || raw === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function requireSession(id: string): Session {
  const session = store().get(id);
  if (!session) throw new HttpError(404, "No such session");
  return session;
}

async function handleChunk(session: Session, req: http.IncomingMessage, params: URLSearchParams) {
  const index = numberParam(params, "index");
  if (index === null || !Number.isInteger(index)) throw new HttpError(400, "index must be a whole number");
  chunksInFlight.set(session.id, (chunksInFlight.get(session.id) ?? 0) + 1);
  try {
    return await transcribeChunk(session, index, await readBody(req), params);
  } finally {
    const left = (chunksInFlight.get(session.id) ?? 1) - 1;
    if (left > 0) chunksInFlight.set(session.id, left);
    else chunksInFlight.delete(session.id);
  }
}

async function transcribeChunk(session: Session, index: number, wav: Buffer, params: URLSearchParams) {
  if (wav.length < 44) throw new HttpError(400, "Expected a WAV file in the body");

  const result = await transcribe(wav, { language: languageFor(session), prompt: promptBefore(session, index) });
  store().addChunk(session, {
    index,
    captureTime: numberParam(params, "captureTime") ?? 0,
    videoTime: numberParam(params, "videoTime"),
    playbackRate: numberParam(params, "rate") ?? 1,
    duration: numberParam(params, "duration") ?? 0,
    segments: result.segments,
  });

  // Lock the language once a chunk has enough speech to be sure, so later chunks don't flip.
  const text = result.segments
    .map((s) => s.text)
    .join("")
    .trim();
  if (session.language === "auto" && !session.detectedLanguage && result.language && text.split(/\s+/).length >= 8) {
    store().saveDetectedLanguage(session, result.language);
  }
  return { index, text, language: session.detectedLanguage ?? result.language };
}

async function handleQuiz(session: Session, body: Record<string, unknown>): Promise<Quiz> {
  const count =
    typeof body.count === "number" ? Math.min(MAX_QUESTIONS, Math.max(1, Math.round(body.count))) : undefined;
  const pending = quizzesInFlight.get(session.id);
  if (pending) return pending;

  const subjects = subjectsInUse(store().list());
  const job = generateQuiz(session, { requestedCount: count, subjects }).then(({ quiz, subject }) => {
    store().addQuiz(session, quiz);
    if (session.subject === null && subject !== null) store().setSubject(session, subject);
    return quiz;
  });
  quizzesInFlight.set(session.id, job);
  try {
    return await job;
  } finally {
    quizzesInFlight.delete(session.id);
  }
}

function answerDetails(question: Quiz["questions"][number], body: Record<string, unknown>): Partial<Answer> {
  const details: Partial<Answer> = {};
  if (body.response !== undefined && body.response !== null) {
    if (typeof body.response !== "string") throw new HttpError(400, "response must be text");
    if (body.response.length > MAX_RESPONSE_CHARS) throw new HttpError(400, "That answer is too long to save");
    const choices = [question.answer, ...question.wrong_choices.map((c) => c.text)];
    if (question.kind === "multiple_choice" && !choices.includes(body.response)) {
      throw new HttpError(400, "response isn't one of this question's choices");
    }
    details.response = body.response;
  }
  const covered = body.covered_key_elements;
  if (covered !== undefined && covered !== null) {
    if (!Array.isArray(covered) || !covered.every((point) => question.key_elements.includes(point))) {
      throw new HttpError(400, "covered_key_elements must list key points of this question");
    }
    details.covered_key_elements = question.key_elements.filter((point) => covered.includes(point));
  }
  return details;
}

function handleAnswer(session: Session, body: Record<string, unknown>) {
  const quiz = session.quiz;
  if (!quiz) throw new HttpError(404, "This lecture has no questions yet");
  // The page may still show a set that has since been replaced, whose question ids mean something else now.
  if (body.quiz !== quiz.generatedAt)
    throw new HttpError(409, "These questions were replaced by a newer set. Reload the page.");
  const question = quiz.questions.find((q) => q.id === body.question_id);
  if (!question || typeof body.correct !== "boolean") throw new HttpError(400, "Expected question_id and correct");

  store().addAnswer(session, {
    question_id: question.id,
    correct: body.correct,
    at: new Date().toISOString(),
    ...answerDetails(question, body),
  });
  return { ok: true };
}

function handleDeleteQuestion(session: Session, questionId: string, params: URLSearchParams) {
  const quiz = session.quiz;
  if (!quiz) throw new HttpError(404, "This lecture has no questions yet");
  if (params.get("quiz") !== quiz.generatedAt)
    throw new HttpError(409, "These questions were replaced by a newer set. Reload the page.");
  if (!quiz.questions.some((question) => question.id === questionId)) throw new HttpError(404, "No such question");
  store().deleteQuestion(session, questionId);
  return { ok: true };
}

function handleDeleteSession(session: Session) {
  if (quizzesInFlight.has(session.id))
    throw new HttpError(409, "Claude is still writing questions for this lecture. Delete it once they're done.");
  if (chunksInFlight.has(session.id))
    throw new HttpError(409, "This lecture is still being transcribed. Stop recording it first.");
  store().deleteSession(session);
  return { ok: true };
}

function handleSubject(session: Session, body: Record<string, unknown>) {
  if (body.subject !== null && typeof body.subject !== "string")
    throw new HttpError(400, "subject must be text or null");
  const others = subjectsInUse(
    store()
      .list()
      .filter((other) => other.id !== session.id),
  );
  store().setSubject(session, body.subject === null ? null : cleanSubject(body.subject, others));
  return summarize(session);
}

function sortSubjects(): Promise<{ sorted: number }> {
  if (sortingSubjects) return sortingSubjects;
  const sessions = store().list();
  const unsorted = sessions.filter((session) => session.quiz !== null && session.subject === null);
  if (unsorted.length === 0) return Promise.resolve({ sorted: 0 });

  sortingSubjects = sortIntoSubjects(unsorted, subjectsInUse(sessions))
    .then((subjects) => {
      for (const [id, subject] of subjects) {
        const session = store().get(id);
        if (session && session.subject === null) store().setSubject(session, subject);
      }
      return { sorted: subjects.size };
    })
    .finally(() => {
      sortingSubjects = null;
    });
  return sortingSubjects;
}

function exportedSessions(body: Record<string, unknown>): Session[] {
  const ids = body.sessions;
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string")) {
    throw new HttpError(400, "Expected sessions, a list of lecture ids");
  }
  return [...new Set(ids)].map(requireSession);
}

function graphImages(body: Record<string, unknown>, expected: Set<string>): Map<string, GraphImage> {
  const images = new Map<string, GraphImage>();
  const given = body.images ?? {};
  if (typeof given !== "object" || given === null) throw new HttpError(400, "images must map file names to pictures");
  for (const [file, image] of Object.entries(given)) {
    if (!expected.has(file)) throw new HttpError(400, `${file} isn't a graph in these lectures`);
    const { png, alt } = (image ?? {}) as Record<string, unknown>;
    if (typeof png !== "string") throw new HttpError(400, `Expected a base64 PNG for ${file}`);
    const bytes = Buffer.from(png, "base64");
    if (!bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) throw new HttpError(400, `${file} isn't a PNG`);
    images.set(file, { png: bytes, alt: typeof alt === "string" ? alt : "" });
  }
  return images;
}

function palette(body: Record<string, unknown>): Palette {
  return Array.isArray(body.palette) ? body.palette.map(hexColor) : [];
}

async function routeAnki(action: string | undefined, req: http.IncomingMessage, res: http.ServerResponse) {
  if (action === "plan") {
    return send(res, 200, exportPlan(exportedSessions(await readJson(req))));
  }
  if (action === "package") {
    const body = await readJson(req, MAX_EXPORT_BODY_BYTES);
    const sessions = exportedSessions(body);
    const bytes = exportPackage(sessions, graphImages(body, graphFiles(sessions)), palette(body));
    res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": bytes.length });
    res.end(bytes);
    return;
  }
  throw new HttpError(404, "Not found");
}

function refuseSwitchWhileWriting(): void {
  if (quizzesInFlight.size > 0) throw new HttpError(409, "Claude is still writing a quiz. Switch once it's done.");
  if (sortingSubjects)
    throw new HttpError(409, "Claude is still sorting lectures into subjects. Switch once it's done.");
  if (chunksInFlight.size > 0) throw new HttpError(409, "A chunk of audio is still being transcribed. Try again.");
}

async function routeDatabase(method: string, action: string | undefined, req: http.IncomingMessage) {
  if (method === "GET" && action === undefined) return { ...databaseInfo(), canUseFinder };
  if (method !== "POST") throw new HttpError(404, "Not found");

  if (action === "open") {
    const body = await readJson(req);
    if (typeof body.path !== "string" || !body.path.trim()) throw new HttpError(400, "Expected the file's path");
    refuseSwitchWhileWriting();
    switchDatabase(body.path);
    return { ...databaseInfo(), canUseFinder };
  }
  if (action === "choose") {
    const picked = await chooseFile("Choose a Lecture Memo database", path.dirname(databaseFile()));
    return picked === null ? { canceled: true } : { path: picked };
  }
  if (action === "reveal") {
    await revealInFinder(databaseFile());
    return { ok: true };
  }
  throw new HttpError(404, "Not found");
}

async function route(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  // Any web page can send requests to localhost. Only the extension (and local tools like
  // curl, which send no Origin) may talk to this server; the Host check blocks DNS rebinding.
  const origin = req.headers.origin;
  if (!ALLOWED_HOSTS.has(req.headers.host ?? "")) throw new HttpError(403, "Unexpected Host header");
  if (origin && !origin.startsWith("chrome-extension://")) throw new HttpError(403, "Origin not allowed");
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }
  if (req.method === "OPTIONS") {
    res.writeHead(204).end();
    return;
  }

  const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
  const parts = url.pathname.split("/").filter(Boolean);
  const method = req.method ?? "GET";

  if (method === "GET" && url.pathname === "/health") {
    return send(res, 200, {
      ok: true,
      whisper: await whisperReady(),
      provider: config.llm.provider,
      providerLabel: llm.label,
      model: quizModel,
      database: currentDatabase(),
    });
  }
  if (method === "POST" && url.pathname === "/shutdown") {
    if (quizzesInFlight.size > 0 || sortingSubjects)
      throw new HttpError(409, "Claude is still writing. Stop the server once it's done.");
    res.on("finish", shutdown);
    return send(res, 200, { ok: true });
  }

  if (parts[0] === "database" && parts.length <= 2) {
    return send(res, 200, await routeDatabase(method, parts[1], req));
  }
  if (parts[0] === "anki" && parts.length === 2 && method === "POST") {
    return routeAnki(parts[1], req, res);
  }
  if (url.pathname === "/subjects/sort" && method === "POST") {
    return send(res, 200, await sortSubjects());
  }
  if (parts[0] !== "sessions") throw new HttpError(404, "Not found");

  if (parts.length === 1 && method === "GET") {
    const search = url.searchParams.get("search")?.trim();
    if (!search) return send(res, 200, store().list().map(summarize));
    const results = searchSessions(store().list(), search);
    return send(
      res,
      200,
      results.map(({ session, matchingQuestions }) => ({ ...summarize(session), matchingQuestions })),
    );
  }
  if (parts.length === 1 && method === "POST") {
    const body = await readJson(req);
    const session = store().create({
      title: typeof body.title === "string" ? body.title : "",
      url: typeof body.url === "string" ? body.url : "",
      tabId: typeof body.tabId === "number" ? body.tabId : null,
      language: typeof body.language === "string" ? body.language : "auto",
    });
    return send(res, 201, summarize(session));
  }

  const session = requireSession(parts[1] ?? "");

  if (parts.length === 2 && method === "GET") {
    return send(res, 200, { ...session, summary: summarize(session), transcript: transcriptLines(session) });
  }
  if (parts.length === 2 && method === "DELETE") {
    return send(res, 200, handleDeleteSession(session));
  }
  if (parts[2] === "chunks" && method === "POST") {
    return send(res, 200, await handleChunk(session, req, url.searchParams));
  }
  if (parts[2] === "quiz" && method === "POST") {
    return send(res, 200, await handleQuiz(session, await readJson(req)));
  }
  if (parts[2] === "answers" && method === "POST") {
    return send(res, 200, handleAnswer(session, await readJson(req)));
  }
  if (parts[2] === "questions" && parts.length === 4 && method === "DELETE") {
    return send(res, 200, handleDeleteQuestion(session, parts[3] ?? "", url.searchParams));
  }
  if (parts[2] === "subject" && method === "POST") {
    return send(res, 200, handleSubject(session, await readJson(req)));
  }
  throw new HttpError(404, "Not found");
}

const server = http.createServer((req, res) => {
  route(req, res).catch((error: unknown) => {
    const status =
      error instanceof HttpError
        ? error.status
        : error instanceof NotEnoughTranscriptError
          ? 422
          : error instanceof DatabaseFileError
            ? 400
            : 500;
    const message = error instanceof Error ? error.message : String(error);
    if (status >= 500) console.error(`${req.method} ${req.url}: ${message}`);
    if (!res.headersSent) send(res, status, { error: message });
    else res.end();
  });
});

function shutdown(): void {
  stopWhisper();
  server.close();
  closeDatabase();
  process.exit(0);
}

function listen(): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", (error: NodeJS.ErrnoException) => {
      reject(
        error.code === "EADDRINUSE"
          ? new Error(`Port ${config.port} is in use. Is the Lecture Memo server already running?`)
          : error,
      );
    });
    server.listen(config.port, "127.0.0.1", resolve);
  });
}

// Listen before loading Whisper: the port doubles as a lock against starting the server twice,
// and the popup can show "Whisper starting…" meanwhile. Chunks wait until Whisper is ready.
async function main(): Promise<void> {
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  openStartupDatabase();
  await listen();
  console.log(`Lecture Memo server listening on http://127.0.0.1:${config.port}`);
  console.log(`Database: ${databaseFile()}`);
  const databaseWarning = currentDatabase().warning;
  if (databaseWarning) console.warn(`Warning: ${databaseWarning}`);
  console.log(`Questions: ${llm.label} with ${quizModel} (effort ${config.quiz.effort})`);
  const warning = llm.setupWarning?.();
  if (warning) console.warn(`Warning: ${warning}`);
  console.log("Loading the Whisper model...");
  console.log(`Whisper ready at ${await startWhisper()}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  stopWhisper();
  process.exit(1);
});
