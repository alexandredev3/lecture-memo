import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { config } from "../config.ts";
import { readChoice, writeChoice } from "./choice.ts";
import { DatabaseFileError, canonical, checkFile, expandPath, openFile } from "./file.ts";
import { inTransaction } from "./sqlite.ts";

export const defaultDatabasePath = path.join(config.dataDir, "lecture-memo.db");

let current: { file: string; db: DatabaseSync } | null = null;
let warning: string | null = null;

export function db(): DatabaseSync {
  if (!current) throw new Error("No database is open");
  return current.db;
}

export function databaseFile(): string {
  if (!current) throw new Error("No database is open");
  return current.file;
}

export function transaction<T>(run: () => T): T {
  return inTransaction(db(), run);
}

export function startupWarning(): string | null {
  return warning;
}

export function usingDefaultDatabase(): boolean {
  return databaseFile() === canonical(defaultDatabasePath);
}

function openDefault(): { file: string; db: DatabaseSync } {
  fs.mkdirSync(path.dirname(defaultDatabasePath), { recursive: true });
  const database = openFile(defaultDatabasePath);
  return { file: canonical(defaultDatabasePath), db: database };
}

export function openStartupDatabase(): void {
  const chosen = readChoice()?.current;
  if (chosen && chosen !== canonical(defaultDatabasePath)) {
    try {
      checkFile(chosen);
      current = { file: chosen, db: openFile(chosen) };
      return;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      current = openDefault();
      writeChoice(current.file);
      warning = `${reason}, so Lecture Memo switched to the default database. Open yours again from the Database page once it's back.`;
      return;
    }
  }
  current = openDefault();
}

export function switchDatabase(input: string): void {
  const requested = expandPath(input);
  if (!path.isAbsolute(requested)) throw new DatabaseFileError("Give the file's full path, starting with / or ~/");
  checkFile(requested);
  const file = canonical(requested);
  if (file !== current?.file) {
    const database = openFile(file);
    current?.db.close();
    current = { file, db: database };
  }
  warning = null;
  writeChoice(file);
}

export function closeDatabase(): void {
  current?.db.close();
  current = null;
}
