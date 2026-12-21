import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { APPLICATION_ID, MIGRATIONS, migrate } from "./migrations.ts";
import { pragma } from "./sqlite.ts";

const SQLITE_HEADER = "SQLite format 3\0";
const BUSY_TIMEOUT_MS = 3000;

export class DatabaseFileError extends Error {}

export function canonical(file: string): string {
  try {
    return fs.realpathSync(file);
  } catch {
    return path.resolve(file);
  }
}

export function expandPath(input: string): string {
  const trimmed = input.trim();
  if (trimmed === "~" || trimmed.startsWith("~/")) return path.join(os.homedir(), trimmed.slice(1));
  return trimmed;
}

export function checkFile(file: string): void {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(file);
  } catch {
    throw new DatabaseFileError(`There's no file at ${file}`);
  }
  if (!stat.isFile()) throw new DatabaseFileError(`${file} is a folder, not a database file`);
  if (stat.size === 0) return;
  const header = Buffer.alloc(SQLITE_HEADER.length);
  const fd = fs.openSync(file, "r");
  try {
    fs.readSync(fd, header, 0, header.length, 0);
  } finally {
    fs.closeSync(fd);
  }
  if (header.toString("latin1") !== SQLITE_HEADER) {
    throw new DatabaseFileError(`${path.basename(file)} isn't a SQLite database`);
  }
}

export function openFile(file: string): DatabaseSync {
  let database: DatabaseSync;
  try {
    database = new DatabaseSync(file);
  } catch (error) {
    throw new DatabaseFileError(`Couldn't open ${file}: ${error instanceof Error ? error.message : error}`);
  }
  try {
    // secure_delete zeroes what a delete removes. Otherwise a deleted lecture's transcript could stay
    // readable in the file's free pages, and users copy and move the file.
    database.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}; PRAGMA journal_mode = DELETE; PRAGMA secure_delete = ON;`);
    const tables = Number(database.prepare("SELECT count(*) AS n FROM sqlite_schema").get()?.n ?? 0);
    if (pragma(database, "application_id") !== APPLICATION_ID && tables > 0) {
      throw new DatabaseFileError(`${path.basename(file)} belongs to another app, so Lecture Memo won't write to it`);
    }
    if (pragma(database, "user_version") > MIGRATIONS.length) {
      throw new DatabaseFileError(
        `${path.basename(file)} was saved by a newer version of Lecture Memo. Update it first.`,
      );
    }
    migrate(database);
    return database;
  } catch (error) {
    database.close();
    if (error instanceof DatabaseFileError) throw error;
    throw new DatabaseFileError(`Couldn't open ${file}: ${error instanceof Error ? error.message : error}`);
  }
}
