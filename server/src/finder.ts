import { execFile } from "node:child_process";

/** The extension can't learn a file's path from a file input, so the server asks macOS to show the dialog. */
export const canUseFinder = process.platform === "darwin";

const CHOOSE_TIMEOUT_MS = 5 * 60_000;

const CHOOSE_FILE_SCRIPT = [
  "on run argv",
  "activate",
  "set picked to choose file with prompt (item 1 of argv) default location (POSIX file (item 2 of argv))",
  "return POSIX path of picked",
  "end run",
];

let choosing = false;

function run(file: string, args: string[], timeout = 0): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout }, (error, stdout, stderr) => {
      if (error) reject(Object.assign(error, { stderr }));
      else resolve(stdout);
    });
  });
}

export async function chooseFile(prompt: string, startIn: string): Promise<string | null> {
  if (!canUseFinder) throw new Error("Choosing a file needs macOS. Paste the file's path instead.");
  if (choosing) throw new Error("The Open dialog is already showing.");
  choosing = true;
  try {
    const args = CHOOSE_FILE_SCRIPT.flatMap((line) => ["-e", line]);
    return (await run("osascript", [...args, prompt, startIn], CHOOSE_TIMEOUT_MS)).trim() || null;
  } catch (error) {
    // osascript reports Cancel as error -128.
    if (String((error as { stderr?: unknown }).stderr ?? "").includes("-128")) return null;
    throw new Error("Couldn't show the Open dialog. Paste the file's path instead.", { cause: error });
  } finally {
    choosing = false;
  }
}

export async function revealInFinder(file: string): Promise<void> {
  if (!canUseFinder) throw new Error("Showing the file needs macOS.");
  await run("open", ["-R", file]);
}
