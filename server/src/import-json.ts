import fs from "node:fs";
import path from "node:path";
import { upgradeQuiz } from "./quiz/schema.ts";
import { getSession, isSessionId, replaceSession, type Chunk, type Session } from "./sessions.ts";

function readSessionFile(file: string): Session {
  const saved = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<Session>;
  if (typeof saved.id !== "string" || !isSessionId(saved.id) || !Array.isArray(saved.chunks)) {
    throw new Error("not a Lecture Memo session");
  }
  const createdAt = saved.createdAt ?? new Date().toISOString();
  return {
    id: saved.id,
    title: saved.title ?? "",
    url: saved.url ?? "",
    tabId: saved.tabId ?? null,
    createdAt,
    updatedAt: saved.updatedAt ?? createdAt,
    language: saved.language ?? "auto",
    detectedLanguage: saved.detectedLanguage ?? null,
    chunks: saved.chunks.map((chunk): Chunk => ({
      ...chunk,
      videoTime: chunk.videoTime ?? null,
      playbackRate: chunk.playbackRate ?? 1,
    })),
    quiz: saved.quiz ? upgradeQuiz(saved.quiz) : null,
  };
}

export type ImportResult = { added: number; updated: number; unchanged: number; failed: string[] };

export function importJsonSessions(dir: string): ImportResult {
  const result: ImportResult = { added: 0, updated: 0, unchanged: 0, failed: [] };
  let files: string[];
  try {
    files = fs.readdirSync(dir).filter((file) => file.endsWith(".json"));
  } catch {
    return result;
  }

  for (const file of files.sort()) {
    try {
      const session = readSessionFile(path.join(dir, file));
      const saved = getSession(session.id);
      if (saved && saved.updatedAt >= session.updatedAt) {
        result.unchanged++;
        continue;
      }
      replaceSession(session);
      if (saved) result.updated++;
      else result.added++;
    } catch (error) {
      result.failed.push(`${file}: ${error instanceof Error ? error.message : error}`);
    }
  }
  return result;
}

function setAside(dir: string): string {
  let target = `${dir}-imported`;
  if (fs.existsSync(target)) target = `${target}-${Date.now()}`;
  fs.renameSync(dir, target);
  return target;
}

export function importLegacySessions(dir: string): void {
  if (!fs.existsSync(dir)) return;
  const { added, updated, failed } = importJsonSessions(dir);
  if (added + updated > 0) console.log(`Copied ${added + updated} lectures from ${dir} into the database`);
  for (const failure of failed) console.warn(`Couldn't import ${failure}`);
  if (failed.length === 0) console.log(`Moved the imported JSON files to ${setAside(dir)}`);
}
