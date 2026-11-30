import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { config } from "../config.ts";
import type { SessionStore } from "../sessions.ts";
import { readChoice, writeChoice } from "./choice.ts";
import { DatabaseFileError, canonical, checkFile, expandPath, openFile } from "./file.ts";
import { sqliteSessionStore } from "./session-store.ts";

export const defaultDatabasePath = path.join(config.dataDir, "sessions.db");

type OpenDatabase = { file: string; database: DatabaseSync; store: SessionStore };

let current: OpenDatabase | null = null;
let warning: string | null = null;

function open(file: string): OpenDatabase {
  const database = openFile(file);
  return { file, database, store: sqliteSessionStore(database) };
}

export function store(): SessionStore {
  if (!current) throw new Error("No database is open");
  return current.store;
}

export function databaseFile(): string {
  if (!current) throw new Error("No database is open");
  return current.file;
}

export function startupWarning(): string | null {
  return warning;
}

export function usingDefaultDatabase(): boolean {
  return databaseFile() === canonical(defaultDatabasePath);
}

function openDefault(): OpenDatabase {
  fs.mkdirSync(path.dirname(defaultDatabasePath), { recursive: true });
  return open(canonical(defaultDatabasePath));
}

export function openStartupDatabase(): void {
  const chosen = readChoice()?.current;
  if (chosen && chosen !== canonical(defaultDatabasePath)) {
    try {
      checkFile(chosen);
      current = open(chosen);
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
    const next = open(file);
    current?.database.close();
    current = next;
  }
  warning = null;
  writeChoice(file);
}

export function closeDatabase(): void {
  current?.database.close();
  current = null;
}
