import type { DatabaseSync } from "node:sqlite";
import { inTransaction, pragma } from "./sqlite.ts";

export const APPLICATION_ID = Buffer.from("LMEM").readUInt32BE(0);

export const MIGRATIONS = [
  `
  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    url TEXT NOT NULL,
    tab_id INTEGER,
    language TEXT NOT NULL,
    detected_language TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  ) STRICT;

  CREATE TABLE chunks (
    session_id TEXT NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
    chunk_index INTEGER NOT NULL,
    capture_time REAL NOT NULL,
    video_time REAL,
    playback_rate REAL NOT NULL,
    duration REAL NOT NULL,
    segments TEXT NOT NULL,
    PRIMARY KEY (session_id, chunk_index)
  ) STRICT;

  CREATE TABLE quizzes (
    id INTEGER PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
    generated_at TEXT NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    transcript_words INTEGER NOT NULL,
    content TEXT NOT NULL,
    UNIQUE (session_id, generated_at)
  ) STRICT;

  CREATE TABLE answers (
    id INTEGER PRIMARY KEY,
    quiz_id INTEGER NOT NULL REFERENCES quizzes (id) ON DELETE CASCADE,
    question_id TEXT NOT NULL,
    correct INTEGER NOT NULL CHECK (correct IN (0, 1)),
    answered_at TEXT NOT NULL,
    response TEXT,
    covered_key_elements TEXT
  ) STRICT;

  CREATE INDEX answers_by_quiz ON answers (quiz_id);
  `,
  `
  ALTER TABLE sessions ADD COLUMN subject TEXT;
  `,
];

export function migrate(database: DatabaseSync): void {
  if (pragma(database, "user_version") >= MIGRATIONS.length) return;
  inTransaction(database, () => {
    const version = pragma(database, "user_version");
    for (const sql of MIGRATIONS.slice(version)) database.exec(sql);
    database.exec(`PRAGMA application_id = ${APPLICATION_ID}; PRAGMA user_version = ${MIGRATIONS.length};`);
  });
}
