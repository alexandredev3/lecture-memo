import http from "node:http";
import path from "node:path";
import { config } from "./config.ts";
import {
  DatabaseFileError,
  closeDatabase,
  currentDatabase,
  databaseFile,
  databaseInfo,
  openStartupDatabase,
  switchDatabase,
  usingDefaultDatabase,
} from "./db/index.ts";
import { canUseFinder, chooseFile, revealInFinder } from "./finder.ts";
import { importLegacySessions } from "./import-json.ts";
import { llm } from "./llm/index.ts";
import { NotEnoughTranscriptError, generateQuiz, quizModel } from "./quiz/generate.ts";
import type { Answer, Quiz } from "./quiz/schema.ts";
import {
  addAnswer,
  addChunk,
  addQuiz,
  createSession,
  getSession,
  languageFor,
  listSessions,
  promptBefore,
  saveDetectedLanguage,
  summarize,
  transcriptLines,
  type Session,
} from "./sessions.ts";
import { reviewSummary } from "./review.ts";
import { startWhisper, stopWhisper, transcribe, whisperReady } from "./whisper.ts";

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const MAX_BODY_BYTES = 20 * 1024 * 1024;
const MAX_RESPONSE_CHARS = 10_000;
const ALLOWED_HOSTS = new Set([`127.0.0.1:${config.port}`, `localhost:${config.port}`]);
const quizzesInFlight = new Map<string, Promise<Quiz>>();
let chunksInFlight = 0;

function send(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readBody(req: http.IncomingMessage): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    size += (part as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, "Request body too large");
    parts.push(part as Buffer);
  }
  return Buffer.concat(parts);
}

async function readJson(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const body = await readBody(req);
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
  const session = getSession(id);
  if (!session) throw new HttpError(404, "No such session");
  return session;
}

async function handleChunk(session: Session, req: http.IncomingMessage, params: URLSearchParams) {
  const index = numberParam(params, "index");
  if (index === null || !Number.isInteger(index)) throw new HttpError(400, "index must be a whole number");
  chunksInFlight++;
  try {
    return await transcribeChunk(session, index, await readBody(req), params);
  } finally {
    chunksInFlight--;
  }
}

async function transcribeChunk(session: Session, index: number, wav: Buffer, params: URLSearchParams) {
  if (wav.length < 44) throw new HttpError(400, "Expected a WAV file in the body");

  const result = await transcribe(wav, { language: languageFor(session), prompt: promptBefore(session, index) });
  addChunk(session, {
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
    saveDetectedLanguage(session, result.language);
  }
  return { index, text, language: session.detectedLanguage ?? result.language };
}

async function handleQuiz(session: Session, body: Record<string, unknown>): Promise<Quiz> {
  const count = typeof body.count === "number" ? Math.min(30, Math.max(1, Math.round(body.count))) : undefined;
  const pending = quizzesInFlight.get(session.id);
  if (pending) return pending;

  const job = generateQuiz(session, count).then((quiz) => {
    addQuiz(session, quiz);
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

  addAnswer(session, {
    question_id: question.id,
    correct: body.correct,
    at: new Date().toISOString(),
    ...answerDetails(question, body),
  });
  return { review: reviewSummary(quiz) };
}

function refuseSwitchWhileWriting(): void {
  if (quizzesInFlight.size > 0) throw new HttpError(409, "Claude is still writing a quiz. Switch once it's done.");
  if (chunksInFlight > 0) throw new HttpError(409, "A chunk of audio is still being transcribed. Try again.");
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
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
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
    if (quizzesInFlight.size > 0)
      throw new HttpError(409, "Claude is still writing a quiz. Stop the server once it's done.");
    res.on("finish", shutdown);
    return send(res, 200, { ok: true });
  }

  if (parts[0] === "database" && parts.length <= 2) {
    return send(res, 200, await routeDatabase(method, parts[1], req));
  }
  if (parts[0] !== "sessions") throw new HttpError(404, "Not found");

  if (parts.length === 1 && method === "GET") {
    return send(res, 200, listSessions().map(summarize));
  }
  if (parts.length === 1 && method === "POST") {
    const body = await readJson(req);
    const session = createSession({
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
  if (parts[2] === "chunks" && method === "POST") {
    return send(res, 200, await handleChunk(session, req, url.searchParams));
  }
  if (parts[2] === "quiz" && method === "POST") {
    return send(res, 200, await handleQuiz(session, await readJson(req)));
  }
  if (parts[2] === "answers" && method === "POST") {
    return send(res, 200, handleAnswer(session, await readJson(req)));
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
  if (usingDefaultDatabase()) importLegacySessions(path.join(config.dataDir, "sessions"));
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
