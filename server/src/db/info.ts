import fs from "node:fs";
import path from "node:path";
import { MAX_RECENT, readChoice } from "./choice.ts";
import { databaseFile, db, defaultDatabasePath, startupWarning, usingDefaultDatabase } from "./connection.ts";
import { canonical } from "./file.ts";

function knownDatabases(): string[] {
  const listed = [databaseFile(), ...(readChoice()?.recent ?? []), canonical(defaultDatabasePath)];
  return [...new Set(listed)].filter((file) => fs.existsSync(file)).slice(0, MAX_RECENT);
}

export function currentDatabase() {
  const file = databaseFile();
  return { path: file, name: path.basename(file), isDefault: usingDefaultDatabase(), warning: startupWarning() };
}

export function databaseInfo() {
  const file = databaseFile();
  const counts = db()
    .prepare(
      `SELECT (SELECT count(*) FROM sessions) AS lectures,
              (SELECT count(*) FROM quizzes) AS quizzes,
              (SELECT count(*) FROM answers) AS answers`,
    )
    .get();
  const defaultFile = canonical(defaultDatabasePath);
  return {
    ...currentDatabase(),
    sizeBytes: fs.statSync(file).size,
    lectures: Number(counts?.lectures ?? 0),
    quizzes: Number(counts?.quizzes ?? 0),
    answers: Number(counts?.answers ?? 0),
    recent: knownDatabases().map((known) => ({
      path: known,
      name: path.basename(known),
      isDefault: known === defaultFile,
      inUse: known === file,
    })),
  };
}
