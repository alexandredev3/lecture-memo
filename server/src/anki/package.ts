import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { FIELDS, NOTE_TYPE_ID, noteType } from "./note-type.ts";
import type { AnkiNote } from "./notes.ts";
import { zip } from "./zip.ts";

// The legacy collection format (schema 11), which every Anki since 2.1 imports from an .apkg.
const SCHEMA = `
CREATE TABLE col (
  id integer primary key, crt integer not null, mod integer not null, scm integer not null,
  ver integer not null, dty integer not null, usn integer not null, ls integer not null,
  conf text not null, models text not null, decks text not null, dconf text not null, tags text not null
);
CREATE TABLE notes (
  id integer primary key, guid text not null, mid integer not null, mod integer not null,
  usn integer not null, tags text not null, flds text not null, sfld integer not null,
  csum integer not null, flags integer not null, data text not null
);
CREATE TABLE cards (
  id integer primary key, nid integer not null, did integer not null, ord integer not null,
  mod integer not null, usn integer not null, type integer not null, queue integer not null,
  due integer not null, ivl integer not null, factor integer not null, reps integer not null,
  lapses integer not null, left integer not null, odue integer not null, odid integer not null,
  flags integer not null, data text not null
);
CREATE TABLE revlog (
  id integer primary key, cid integer not null, usn integer not null, ease integer not null,
  ivl integer not null, lastIvl integer not null, factor integer not null, time integer not null,
  type integer not null
);
CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null);
CREATE INDEX ix_notes_usn ON notes (usn);
CREATE INDEX ix_cards_usn ON cards (usn);
CREATE INDEX ix_revlog_usn ON revlog (usn);
CREATE INDEX ix_cards_nid ON cards (nid);
CREATE INDEX ix_cards_sched ON cards (did, queue, due);
CREATE INDEX ix_revlog_cid ON revlog (cid);
CREATE INDEX ix_notes_csum ON notes (csum);
`;

const DEFAULT_DECK_ID = 1;
const DEFAULT_CONFIG_ID = 1;

const COLLECTION_CONFIG = {
  activeDecks: [DEFAULT_DECK_ID],
  curDeck: DEFAULT_DECK_ID,
  newSpread: 0,
  collapseTime: 1200,
  timeLim: 0,
  estTimes: true,
  dueCounts: true,
  curModel: null,
  nextPos: 1,
  sortType: "noteFld",
  sortBackwards: false,
  addToCur: true,
};

// Anki's default options. A deck that's new to the collection gets the collection's own Default
// options, and an existing deck keeps its options.
const DECK_CONFIG = {
  id: DEFAULT_CONFIG_ID,
  name: "Default",
  mod: 0,
  usn: 0,
  maxTaken: 60,
  autoplay: true,
  timer: 0,
  replayq: true,
  dyn: false,
  new: { bury: true, delays: [1, 10], initialFactor: 2500, ints: [1, 4, 7], order: 1, perDay: 20, separate: true },
  lapse: { delays: [10], leechAction: 0, leechFails: 8, minInt: 1, mult: 0 },
  rev: { bury: true, ease4: 1.3, fuzz: 0.05, ivlFct: 1, maxIvl: 36500, minSpace: 1, perDay: 200 },
};

function deck(id: number, name: string, modified: number) {
  return {
    id,
    name,
    mod: modified,
    usn: -1,
    desc: "",
    dyn: 0,
    conf: DEFAULT_CONFIG_ID,
    collapsed: false,
    browserCollapsed: false,
    extendNew: 0,
    extendRev: 0,
    newToday: [0, 0],
    revToday: [0, 0],
    lrnToday: [0, 0],
    timeToday: [0, 0],
  };
}

function plainText(fieldHtml: string): string {
  return fieldHtml
    .replace(/<[^>]*>/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/** Anki's checksum of a note's first field, which it uses to spot duplicates. */
const checksum = (text: string) =>
  Number.parseInt(crypto.createHash("sha1").update(text).digest("hex").slice(0, 8), 16);

function writeCollection(database: DatabaseSync, notes: AnkiNote[]): void {
  const now = Date.now();
  const seconds = Math.floor(now / 1000);
  const deckIds = new Map<string, number>();
  for (const note of notes) if (!deckIds.has(note.deck)) deckIds.set(note.deck, now + deckIds.size);

  const decks: Record<string, ReturnType<typeof deck>> = {
    [DEFAULT_DECK_ID]: deck(DEFAULT_DECK_ID, "Default", seconds),
  };
  for (const [name, id] of deckIds) decks[id] = deck(id, name, seconds);
  const firstDeck = deckIds.values().next().value ?? DEFAULT_DECK_ID;

  database.exec(SCHEMA);
  database.exec("BEGIN");
  database
    .prepare("INSERT INTO col VALUES (1, ?, ?, ?, 11, 0, 0, 0, ?, ?, ?, ?, '{}')")
    .run(
      seconds,
      now,
      now,
      JSON.stringify(COLLECTION_CONFIG),
      JSON.stringify({ [NOTE_TYPE_ID]: noteType(firstDeck) }),
      JSON.stringify(decks),
      JSON.stringify({ [DEFAULT_CONFIG_ID]: DECK_CONFIG }),
    );

  const insertNote = database.prepare("INSERT INTO notes VALUES (?, ?, ?, ?, -1, ?, ?, ?, ?, 0, '')");
  const insertCard = database.prepare(
    "INSERT INTO cards VALUES (?, ?, ?, 0, ?, -1, 0, 0, ?, 0, 0, 0, 0, 0, 0, 0, 0, '')",
  );
  notes.forEach((note, index) => {
    const id = now + index;
    const sortField = plainText(note.fields.Question);
    const tags = ` ${note.tags.join(" ")} `;
    const values = FIELDS.map((name) => note.fields[name]).join("\x1f");
    insertNote.run(id, note.guid, NOTE_TYPE_ID, note.modified, tags, values, sortField, checksum(sortField));
    insertCard.run(id, id, deckIds.get(note.deck) ?? DEFAULT_DECK_ID, note.modified, index + 1);
  });
  database.exec("COMMIT");
}

/**
 * An .apkg file: a zip holding the collection, a `media` file that maps numbered entries to file
 * names, and the media files under those numbers. Importing it adds the cards to the decks named
 * after their subjects, creating the decks Anki doesn't have yet.
 */
export function ankiPackage(notes: AnkiNote[], media: Map<string, Buffer>): Buffer {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "lecture-memo-anki-"));
  try {
    const file = path.join(folder, "collection.anki2");
    const database = new DatabaseSync(file);
    try {
      writeCollection(database, notes);
    } finally {
      database.close();
    }
    const files = [...media];
    const names = Object.fromEntries(files.map(([name], index) => [String(index), name]));
    return zip([
      { name: "collection.anki2", data: fs.readFileSync(file) },
      { name: "media", data: Buffer.from(JSON.stringify(names)) },
      ...files.map(([, data], index) => ({ name: String(index), data })),
    ]);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}
