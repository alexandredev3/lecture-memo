import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { config } from "../config.ts";
import type { LlmProvider, LlmRequest } from "./provider.ts";

const ClaudeResultSchema = z.object({
  is_error: z.boolean().optional(),
  subtype: z.string().optional(),
  result: z.string().optional(),
  structured_output: z.unknown(),
});

const bin = config.llm.claudeCode.bin;
const emptyCwd = path.join(config.dataDir, "claude-cwd");

// These flags strip Claude Code down to a single structured-output call. Without them it
// loads your plugins, MCP servers and skills, which adds ~150K tokens to every request.
function args(request: LlmRequest): string[] {
  // Claude Code's validator doesn't load the draft 2020-12 meta-schema that zod names in `$schema`.
  const { $schema: _metaSchema, ...jsonSchema } = z.toJSONSchema(request.schema);
  // prettier-ignore
  return [
    "-p",
    "--model", request.model,
    "--effort", request.effort,
    "--output-format", "json",
    "--json-schema", JSON.stringify(jsonSchema),
    "--system-prompt", request.system,
    "--tools", "",
    "--strict-mcp-config",
    "--setting-sources", "",
    "--disable-slash-commands",
    "--no-session-persistence",
  ];
}

function generate(request: LlmRequest): Promise<unknown> {
  fs.mkdirSync(emptyCwd, { recursive: true });

  return new Promise((resolve, reject) => {
    const child = spawn(bin, args(request), {
      cwd: emptyCwd,
      stdio: ["pipe", "pipe", "pipe"],
      signal: request.signal,
    });
    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (d: Buffer) => (stdout += d));
    child.stderr.on("data", (d: Buffer) => (stderr += d));
    // If claude exits before reading all of stdin, the write fails with EPIPE. The close
    // handler reports why it exited, and an unhandled stream error would crash the server.
    child.stdin.on("error", () => {});
    child.on("error", (err) => {
      if (err.name === "AbortError") reject(err);
      else reject(new Error(`Could not run "${bin}": ${err.message}. Is Claude Code installed and on PATH?`));
    });
    child.on("close", (code) => {
      let parsed: z.infer<typeof ClaudeResultSchema>;
      try {
        parsed = ClaudeResultSchema.parse(JSON.parse(stdout));
      } catch {
        reject(new Error(`Claude Code exited with code ${code}: ${(stderr || stdout).trim().slice(0, 500)}`));
        return;
      }
      if (parsed.is_error || parsed.subtype !== "success") {
        reject(new Error(`Claude Code failed: ${parsed.result ?? parsed.subtype ?? "unknown error"}`));
        return;
      }
      resolve(parsed.structured_output);
    });

    child.stdin.end(request.prompt);
  });
}

function setupWarning(): string | undefined {
  const result = spawnSync(bin, ["--version"], { encoding: "utf8" });
  if (result.status === 0) return undefined;
  return `"${bin} --version" failed. Quiz generation needs Claude Code on PATH (or set CLAUDE_BIN).`;
}

export const claudeCode: LlmProvider = {
  label: "Claude Code",
  defaultModel: "claude-sonnet-5-5",
  generate,
  setupWarning,
};
