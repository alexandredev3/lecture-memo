import fs from "node:fs";
import path from "node:path";
import { config } from "../config.ts";

export const MAX_RECENT = 8;

const choiceFile = path.join(config.dataDir, "database.json");

type Choice = { current: string; recent: string[] };

export function readChoice(): Choice | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(choiceFile, "utf8")) as Partial<Choice>;
    if (typeof parsed.current !== "string") return null;
    const recent = Array.isArray(parsed.recent) ? parsed.recent.filter((p) => typeof p === "string") : [];
    return { current: parsed.current, recent };
  } catch {
    return null;
  }
}

export function writeChoice(file: string): void {
  const recent = [file, ...(readChoice()?.recent ?? []).filter((p) => p !== file)].slice(0, MAX_RECENT);
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.writeFileSync(`${choiceFile}.tmp`, JSON.stringify({ current: file, recent } satisfies Choice, null, 2));
  fs.renameSync(`${choiceFile}.tmp`, choiceFile);
}
