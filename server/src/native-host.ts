// Chrome native messaging host that lets the extension popup start this server.
// Chrome runs it (through the server/native-host wrapper that scripts/install-native-host.sh
// writes) once per message, talks to it over stdin/stdout, and kills it after it replies.
// The server it launches gets its own session, so it keeps running after this process exits.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const START_TIMEOUT_MS = 90_000;

type Reply = { ok: true; started: boolean } | { error: string };

/** Native messaging frames each message as a 32-bit little-endian length, then UTF-8 JSON. */
function readMessage(): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let buffer = Buffer.alloc(0);
    process.stdin.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (buffer.length < 4) return;
      const length = buffer.readUInt32LE(0);
      if (buffer.length < 4 + length) return;
      try {
        resolve(JSON.parse(buffer.subarray(4, 4 + length).toString("utf8")));
      } catch {
        reject(new Error("The message from the extension wasn't valid JSON"));
      }
    });
    process.stdin.on("end", () => reject(new Error("The extension closed the connection")));
  });
}

function reply(message: Reply): void {
  const json = Buffer.from(JSON.stringify(message), "utf8");
  const header = Buffer.alloc(4);
  header.writeUInt32LE(json.length, 0);
  process.stdout.write(Buffer.concat([header, json]), () => process.exit(0));
}

async function health(port: number): Promise<{ whisper: boolean } | null> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1000) });
    const body = (await res.json()) as { ok?: boolean; whisper?: boolean };
    return body.ok ? { whisper: Boolean(body.whisper) } : null;
  } catch {
    return null;
  }
}

/** The last line the server printed after `offset`, which says why it stopped. */
function lastLogLine(logPath: string, offset: number): string {
  const lines = fs.readFileSync(logPath).subarray(offset).toString("utf8").split("\n");
  return (
    lines
      .map((line) => line.trim())
      .filter(Boolean)
      .at(-1) ?? ""
  );
}

async function start(): Promise<Reply> {
  const { config } = await import("./config.ts");
  const before = await health(config.port);
  if (before?.whisper) return { ok: true, started: false };

  // A server that answers but hasn't loaded Whisper yet is already starting: wait for it.
  let exited = false;
  const logPath = path.join(config.dataDir, "server.log");
  let logStart = 0;
  if (!before) {
    fs.mkdirSync(config.dataDir, { recursive: true });
    const log = fs.openSync(logPath, "a");
    fs.writeSync(log, `\n--- Started from the extension at ${new Date().toISOString()}\n`);
    logStart = fs.fstatSync(log).size;
    const child = spawn(process.execPath, [path.join(serverRoot, "src", "index.ts")], {
      cwd: serverRoot,
      detached: true,
      stdio: ["ignore", log, log],
    });
    child.on("exit", () => (exited = true));
    child.on("error", () => (exited = true));
    child.unref();
  }

  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 300));
    const now = await health(config.port);
    if (now?.whisper) return { ok: true, started: !before };
    if (exited) return { error: lastLogLine(logPath, logStart) || `The server stopped while starting. See ${logPath}` };
    if (before && !now) return { error: "The server stopped while starting." };
  }
  return { error: `The server didn't become ready within ${START_TIMEOUT_MS / 1000} seconds. See ${logPath}` };
}

readMessage()
  .then((message) => {
    const type = (message as { type?: unknown } | null)?.type;
    if (type !== "start") return { error: `Unknown request: ${String(type)}` } satisfies Reply;
    return start();
  })
  .catch((error: unknown) => ({ error: error instanceof Error ? error.message : String(error) }) satisfies Reply)
  .then(reply);
