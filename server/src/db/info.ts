import fs from "node:fs";
import path from "node:path";
import { MAX_RECENT, readChoice } from "./choice.ts";
import { databaseFile, defaultDatabasePath, startupWarning, store, usingDefaultDatabase } from "./connection.ts";
import { canonical } from "./file.ts";

function knownDatabases(): string[] {
  const listed = [databaseFile(), ...(readChoice()?.recent ?? []), canonical(defaultDatabasePath)];
  return [...new Set(listed)].filter((file) => fs.existsSync(file)).slice(0, MAX_RECENT);
}

export function currentDatabase() {
  const file = databaseFile();
  return { path: file, name: path.basename(file), isDefault: usingDefaultDatabase(), warning: startupWarning() };
}

export function databaseInfo() {
  const file = databaseFile();
  const defaultFile = canonical(defaultDatabasePath);
  return {
    ...currentDatabase(),
    sizeBytes: fs.statSync(file).size,
    ...store().counts(),
    recent: knownDatabases().map((known) => ({
      path: known,
      name: path.basename(known),
      isDefault: known === defaultFile,
      inUse: known === file,
    })),
  };
}
