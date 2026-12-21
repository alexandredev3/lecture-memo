import type { Session } from "../sessions.ts";
import { ankiNotes, cardCount, deckNames, graphsToDraw, type GraphImage } from "./notes.ts";
import { ankiPackage } from "./package.ts";

export type { GraphImage } from "./notes.ts";

/** What exporting these lectures makes: how many cards, in which decks, and the graphs to draw for them. */
export function exportPlan(sessions: Session[]) {
  return { cards: cardCount(sessions), decks: deckNames(sessions), graphs: graphsToDraw(sessions) };
}

export function graphFiles(sessions: Session[]): Set<string> {
  return new Set(graphsToDraw(sessions).map((graph) => graph.file));
}

/**
 * The .apkg file for these lectures. `images` are the graphs drawn by the extension, by file
 * name, and `palette` the curve colors they were drawn in, for the legend.
 */
export function exportPackage(sessions: Session[], images: Map<string, GraphImage>, palette: string[]): Buffer {
  const media = new Map([...images].map(([file, image]) => [file, image.png]));
  return ankiPackage(ankiNotes(sessions, images, palette), media);
}
