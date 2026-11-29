import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { config } from "./config.ts";

export type Segment = { start: number; end: number; text: string };
export type Transcription = { language: string; segments: Segment[] };

type WhisperResponse = {
  error?: string;
  language?: string;
  segments?: Array<{ start: number; end: number; text: string }>;
};

let baseUrl = "";
let child: ChildProcess | null = null;
let startup: Promise<string> | null = null;

async function isUp(url: string): Promise<boolean> {
  try {
    const res = await fetch(`${url}/`, { signal: AbortSignal.timeout(1000) });
    return res.ok;
  } catch {
    return false;
  }
}

/** Connects to WHISPER_URL, reuses a whisper-server already on WHISPER_PORT, or starts one. */
export function startWhisper(): Promise<string> {
  startup ??= launch();
  return startup;
}

async function launch(): Promise<string> {
  if (config.whisper.url) {
    baseUrl = config.whisper.url.replace(/\/$/, "");
    if (!(await isUp(baseUrl))) throw new Error(`No whisper-server answering at ${baseUrl}`);
    return baseUrl;
  }

  baseUrl = `http://127.0.0.1:${config.whisper.port}`;
  if (await isUp(baseUrl)) return baseUrl;

  if (!fs.existsSync(config.whisper.model)) {
    throw new Error(`Whisper model not found at ${config.whisper.model}. Run scripts/setup.sh first.`);
  }

  const args = [
    "-m",
    config.whisper.model,
    "--host",
    "127.0.0.1",
    "--port",
    String(config.whisper.port),
    "-l",
    "auto",
    "-sns",
  ];
  if (fs.existsSync(config.whisper.vadModel)) {
    args.push("--vad", "-vm", config.whisper.vadModel);
  }

  fs.mkdirSync(config.dataDir, { recursive: true });
  const logPath = path.join(config.dataDir, "whisper.log");
  const log = fs.openSync(logPath, "a");
  child = spawn(config.whisper.bin, args, { stdio: ["ignore", log, log] });

  let exited = false;
  child.on("exit", (code) => {
    exited = true;
    child = null;
    console.error(`whisper-server exited (code ${code}). See ${logPath}`);
  });
  child.on("error", (err) => {
    exited = true;
    console.error(`Could not start ${config.whisper.bin}: ${err.message}`);
  });

  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (exited) throw new Error(`whisper-server failed to start. See ${logPath}`);
    if (await isUp(baseUrl)) return baseUrl;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`whisper-server did not come up within 60s. See ${logPath}`);
}

export function stopWhisper(): void {
  child?.kill();
}

export function whisperReady(): Promise<boolean> {
  return baseUrl ? isUp(baseUrl) : Promise.resolve(false);
}

// Whisper emits these on music, applause and silence; they are not lecture content.
const NON_SPEECH = /^\s*[[(♪*].*[\])♪*]\s*$/;

export async function transcribe(wav: Buffer, options: { language: string; prompt: string }): Promise<Transcription> {
  if (!startup) throw new Error("whisper-server isn't running");
  await startup;
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(wav)], { type: "audio/wav" }), "chunk.wav");
  form.append("response_format", "verbose_json");
  form.append("language", options.language || "auto");
  form.append("temperature", "0.0");
  if (options.prompt) form.append("prompt", options.prompt);

  const res = await fetch(`${baseUrl}/inference`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) throw new Error(`whisper-server returned ${res.status}: ${await res.text()}`);

  const body = (await res.json()) as WhisperResponse;
  if (body.error) throw new Error(`whisper-server: ${body.error}`);

  const segments = (body.segments ?? [])
    .filter((s) => s.text.trim() !== "" && !NON_SPEECH.test(s.text))
    .map((s) => ({ start: s.start, end: s.end, text: s.text }));
  return { language: body.language ?? "", segments };
}
