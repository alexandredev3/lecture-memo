import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { upgradeQuiz, type Answer, type Quiz } from "../quiz/schema.ts";
import type { Chunk, NewSession, Session, SessionStore } from "../sessions.ts";
import type { Segment } from "../whisper.ts";
import { inTransaction } from "./sqlite.ts";

type SessionRow = {
  id: string;
  title: string;
  url: string;
  tab_id: number | null;
  language: string;
  detected_language: string | null;
  subject: string | null;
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

function newId(): string {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  return `${stamp}-${crypto.randomBytes(3).toString("hex")}`;
}

function toChunk(row: ChunkRow): Chunk {
  return {
    index: row.chunk_index,
    captureTime: row.capture_time,
    videoTime: row.video_time,
    playbackRate: row.playback_rate,
    duration: row.duration,
    segments: JSON.parse(row.segments) as Segment[],
  };
}

function toAnswer(row: AnswerRow): Answer {
  return {
    question_id: row.question_id,
    correct: row.correct === 1,
    at: row.answered_at,
    ...(row.response === null ? {} : { response: row.response }),
    ...(row.covered_key_elements === null
      ? {}
      : { covered_key_elements: JSON.parse(row.covered_key_elements) as string[] }),
  };
}

function readQuiz(database: DatabaseSync, sessionId: string): Quiz | null {
  const row = database
    .prepare("SELECT * FROM quizzes WHERE session_id = ? ORDER BY generated_at DESC, id DESC LIMIT 1")
    .get(sessionId) as QuizRow | undefined;
  if (!row) return null;
  const answers = database
    .prepare(
      "SELECT question_id, correct, answered_at, response, covered_key_elements FROM answers WHERE quiz_id = ? ORDER BY id",
    )
    .all(row.id) as AnswerRow[];
  return upgradeQuiz({
    ...(JSON.parse(row.content) as QuizContent),
    answers: answers.map(toAnswer),
    generatedAt: row.generated_at,
    provider: row.provider,
    model: row.model,
    transcriptWords: row.transcript_words,
  });
}

function readSession(database: DatabaseSync, id: string): Session | null {
  const row = database.prepare("SELECT * FROM sessions WHERE id = ?").get(id) as SessionRow | undefined;
  if (!row) return null;
  const chunks = database
    .prepare("SELECT * FROM chunks WHERE session_id = ? ORDER BY chunk_index")
    .all(id) as ChunkRow[];
  return {
    id: row.id,
    title: row.title,
    url: row.url,
    tabId: row.tab_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    language: row.language,
    detectedLanguage: row.detected_language,
    subject: row.subject,
    chunks: chunks.map(toChunk),
    quiz: readQuiz(database, id),
  };
}

function insertSession(database: DatabaseSync, session: Session): void {
  database
    .prepare(
      `INSERT INTO sessions (id, title, url, tab_id, language, detected_language, subject, created_at, updated_at)
       VALUES (:id, :title, :url, :tab_id, :language, :detected_language, :subject, :created_at, :updated_at)`,
    )
    .run({
      id: session.id,
      title: session.title,
      url: session.url,
      tab_id: session.tabId,
      language: session.language,
      detected_language: session.detectedLanguage,
      subject: session.subject,
      created_at: session.createdAt,
      updated_at: session.updatedAt,
    });
}

function upsertChunk(database: DatabaseSync, sessionId: string, chunk: Chunk): void {
  database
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

function quizContent(quiz: Quiz): QuizContent {
  return {
    title: quiz.title,
    language: quiz.language,
    ideas: quiz.ideas,
    questions: quiz.questions,
    ...(quiz.key_points ? { key_points: quiz.key_points } : {}),
  };
}

function insertQuiz(database: DatabaseSync, sessionId: string, quiz: Quiz): void {
  database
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
      content: JSON.stringify(quizContent(quiz)),
    });
}

function insertAnswer(database: DatabaseSync, sessionId: string, generatedAt: string, answer: Answer): void {
  const { changes } = database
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

function removeQuestion(database: DatabaseSync, sessionId: string, quiz: Quiz, deletedQuestion: string): void {
  const where = { session_id: sessionId, generated_at: quiz.generatedAt };
  database
    .prepare(
      `DELETE FROM answers WHERE question_id = :question_id
       AND quiz_id = (SELECT id FROM quizzes WHERE session_id = :session_id AND generated_at = :generated_at)`,
    )
    .run({ ...where, question_id: deletedQuestion });
  const { changes } = database
    .prepare("UPDATE quizzes SET content = :content WHERE session_id = :session_id AND generated_at = :generated_at")
    .run({ ...where, content: JSON.stringify(quizContent(quiz)) });
  if (Number(changes) === 0) throw new Error("The quiz this question belongs to isn't saved");
}

/**
 * The schema cascades these deletes, but only on a connection with foreign keys on, so each table
 * is cleared here and nothing is left behind either way.
 */
function removeSession(database: DatabaseSync, sessionId: string): void {
  database.prepare("DELETE FROM answers WHERE quiz_id IN (SELECT id FROM quizzes WHERE session_id = ?)").run(sessionId);
  database.prepare("DELETE FROM quizzes WHERE session_id = ?").run(sessionId);
  database.prepare("DELETE FROM chunks WHERE session_id = ?").run(sessionId);
  database.prepare("DELETE FROM sessions WHERE id = ?").run(sessionId);
}

export function sqliteSessionStore(database: DatabaseSync): SessionStore {
  const sessions = new Map<string, Session>();

  function save(session: Session, writeRows: () => void, updateSession: () => void): void {
    session.updatedAt = inTransaction(database, () => {
      const now = new Date().toISOString();
      // A request that found the lecture just before it was deleted must not write rows for it.
      const { changes } = database.prepare("UPDATE sessions SET updated_at = ? WHERE id = ?").run(now, session.id);
      if (Number(changes) === 0) throw new Error("This lecture was deleted");
      writeRows();
      return now;
    });
    updateSession();
  }

  const store: SessionStore = {
    create(input: NewSession): Session {
      const now = new Date().toISOString();
      const session: Session = {
        ...input,
        id: newId(),
        language: input.language || "auto",
        createdAt: now,
        updatedAt: now,
        detectedLanguage: null,
        subject: null,
        chunks: [],
        quiz: null,
      };
      insertSession(database, session);
      sessions.set(session.id, session);
      return session;
    },

    get(id: string): Session | null {
      const known = sessions.get(id);
      if (known) return known;
      const session = readSession(database, id);
      if (session) sessions.set(id, session);
      return session;
    },

    list(): Session[] {
      const rows = database.prepare("SELECT id FROM sessions ORDER BY created_at DESC").all() as Array<{ id: string }>;
      return rows.map((row) => store.get(row.id)).filter((s): s is Session => s !== null);
    },

    addChunk(session: Session, chunk: Chunk): void {
      save(
        session,
        () => upsertChunk(database, session.id, chunk),
        () => {
          session.chunks = session.chunks.filter((c) => c.index !== chunk.index);
          session.chunks.push(chunk);
          session.chunks.sort((a, b) => a.index - b.index);
        },
      );
    },

    saveDetectedLanguage(session: Session, language: string): void {
      save(
        session,
        () => database.prepare("UPDATE sessions SET detected_language = ? WHERE id = ?").run(language, session.id),
        () => (session.detectedLanguage = language),
      );
    },

    setSubject(session: Session, subject: string | null): void {
      save(
        session,
        () => database.prepare("UPDATE sessions SET subject = ? WHERE id = ?").run(subject, session.id),
        () => (session.subject = subject),
      );
    },

    addQuiz(session: Session, quiz: Quiz): void {
      save(
        session,
        () => insertQuiz(database, session.id, quiz),
        () => (session.quiz = quiz),
      );
    },

    addAnswer(session: Session, answer: Answer): void {
      const quiz = session.quiz;
      if (!quiz) throw new Error("This lecture has no questions yet");
      save(
        session,
        () => insertAnswer(database, session.id, quiz.generatedAt, answer),
        () => quiz.answers.push(answer),
      );
    },

    deleteQuestion(session: Session, questionId: string): void {
      const quiz = session.quiz;
      if (!quiz) throw new Error("This lecture has no questions yet");
      // The other questions keep their ids: their answers and the Anki cards already exported refer to them.
      const kept: Quiz = {
        ...quiz,
        questions: quiz.questions.filter((question) => question.id !== questionId),
        // Quizzes from before ideas existed have one idea per question, made from its text.
        ideas: quiz.key_points ? quiz.ideas.filter((idea) => idea.id !== questionId) : quiz.ideas,
        answers: quiz.answers.filter((answer) => answer.question_id !== questionId),
      };
      save(
        session,
        () => removeQuestion(database, session.id, kept, questionId),
        () => (session.quiz = kept),
      );
    },

    deleteSession(session: Session): void {
      inTransaction(database, () => removeSession(database, session.id));
      sessions.delete(session.id);
    },

    counts() {
      const row = database
        .prepare(
          `SELECT (SELECT count(*) FROM sessions) AS lectures,
                  (SELECT count(*) FROM quizzes) AS quizzes,
                  (SELECT count(*) FROM answers) AS answers`,
        )
        .get();
      return {
        lectures: Number(row?.lectures ?? 0),
        quizzes: Number(row?.quizzes ?? 0),
        answers: Number(row?.answers ?? 0),
      };
    },
  };
  return store;
}
