import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EFFORTS, PROVIDER_IDS, type Effort, type ProviderId } from "./llm/provider.ts";

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Settings can also go in server/.env. That's the only way to set them when the extension
// starts the server, since it doesn't see your shell's variables. Shell variables win.
const envFile = path.join(serverRoot, ".env");
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

function optionalEnv(name: string): string | undefined {
  return process.env[name] || undefined;
}

function env(name: string, fallback: string): string {
  return optionalEnv(name) ?? fallback;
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
  llm: {
    provider: oneOf<ProviderId>("LLM_PROVIDER", PROVIDER_IDS, "claude-code"),
    claudeCode: {
      bin: env("CLAUDE_BIN", "claude"),
    },
  },
  quiz: {
    model: optionalEnv("QUIZ_MODEL"),
    effort: oneOf<Effort>("QUIZ_EFFORT", EFFORTS, "medium"),
  },
};
