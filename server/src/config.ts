import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Settings can also go in server/.env. That's the only way to set them when the extension
// starts the server, since it doesn't see your shell's variables. Shell variables win.
const envFile = path.join(serverRoot, ".env");
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const PROVIDERS = ["claude-code", "api"] as const;
const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;

export type Provider = (typeof PROVIDERS)[number];
export type Effort = (typeof EFFORTS)[number];

function env(name: string, fallback: string): string {
  const value = process.env[name];
  return value === undefined || value === "" ? fallback : value;
}

function oneOf<T extends string>(name: string, allowed: readonly T[], fallback: T): T {
  const value = env(name, fallback);
  if (!(allowed as readonly string[]).includes(value)) {
    throw new Error(`${name} must be one of ${allowed.join(", ")} (got "${value}")`);
  }
  return value as T;
}

export const config = {
  port: Number(env("PORT", "8787")),
  dataDir: env("LECTURE_MEMO_DATA", path.join(serverRoot, "data")),
  whisper: {
    // Point at a whisper-server you already run; otherwise one is started on `port`.
    url: env("WHISPER_URL", ""),
    bin: env("WHISPER_SERVER_BIN", "whisper-server"),
    port: Number(env("WHISPER_PORT", "8178")),
    model: env("WHISPER_MODEL", path.join(serverRoot, "models", "ggml-large-v3-turbo-q5_0.bin")),
    vadModel: env("WHISPER_VAD_MODEL", path.join(serverRoot, "models", "ggml-silero-v5.1.2.bin")),
  },
  quiz: {
    provider: oneOf<Provider>("LLM_PROVIDER", PROVIDERS, "claude-code"),
    model: env("QUIZ_MODEL", "claude-sonnet-5-5"),
    effort: oneOf<Effort>("QUIZ_EFFORT", EFFORTS, "medium"),
    claudeBin: env("CLAUDE_BIN", "claude"),
  },
};
