import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { config } from "../config.ts";
import { QuizSchema, type QuizContent } from "./schema.ts";

type ClaudeResult = {
  is_error?: boolean;
  subtype?: string;
  result?: string;
  structured_output?: unknown;
  api_error_status?: number | null;
};

// Claude Code's validator doesn't load the draft 2020-12 meta-schema that zod names in `$schema`.
const { $schema: _metaSchema, ...quizJsonSchema } = z.toJSONSchema(QuizSchema);

// These flags strip Claude Code down to a single structured-output call. Without them it
// loads your plugins, MCP servers and skills, which adds ~150K tokens to every request.
function baseArgs(system: string): string[] {
  // prettier-ignore
  return [
    "-p",
    "Write the study questions for the lecture transcript provided on stdin.",
    "--model", config.quiz.model,
    "--effort", config.quiz.effort,
    "--output-format", "json",
    "--json-schema", JSON.stringify(quizJsonSchema),
    "--system-prompt", system,
    "--tools", "",
    "--strict-mcp-config",
    "--setting-sources", "",
    "--disable-slash-commands",
    "--no-session-persistence",
  ];
}

/** Uses your local Claude Code login (subscription) instead of an API key. */
export function generateWithClaudeCode(system: string, user: string): Promise<QuizContent> {
  // An empty working directory, so no CLAUDE.md or project files leak into the prompt.
  const cwd = path.join(config.dataDir, "claude-cwd");
  fs.mkdirSync(cwd, { recursive: true });

  return new Promise((resolve, reject) => {
    const child = spawn(config.quiz.claudeBin, baseArgs(system), { cwd, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("Claude Code took longer than 10 minutes"));
    }, 10 * 60_000);

    child.stdout.on("data", (d: Buffer) => (stdout += d));
    child.stderr.on("data", (d: Buffer) => (stderr += d));
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(
        new Error(`Could not run "${config.quiz.claudeBin}": ${err.message}. Is Claude Code installed and on PATH?`),
      );
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      let parsed: ClaudeResult;
      try {
        parsed = JSON.parse(stdout) as ClaudeResult;
      } catch {
        reject(new Error(`Claude Code exited with code ${code}: ${(stderr || stdout).trim().slice(0, 500)}`));
        return;
      }
      if (parsed.is_error || parsed.subtype !== "success") {
        reject(new Error(`Claude Code failed: ${parsed.result ?? parsed.subtype ?? "unknown error"}`));
        return;
      }
      const quiz = QuizSchema.safeParse(parsed.structured_output);
      if (!quiz.success) {
        reject(new Error(`Claude Code returned questions in an unexpected shape: ${quiz.error.message}`));
        return;
      }
      resolve(quiz.data);
    });

    child.stdin.end(user);
  });
}
