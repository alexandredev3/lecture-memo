import type { Session } from "../sessions.ts";
import { ankiNotes, cardCount, deckNames, graphsToDraw, type GraphImage, type Palette } from "./notes.ts";
import { ankiPackage } from "./package.ts";

export { hexColor, type GraphImage, type Palette } from "./notes.ts";

export function exportPlan(sessions: Session[]) {
  return { cards: cardCount(sessions), decks: deckNames(sessions), graphs: graphsToDraw(sessions) };
}

export function graphFiles(sessions: Session[]): Set<string> {
  return new Set(graphsToDraw(sessions).map((graph) => graph.file));
}

export function exportPackage(sessions: Session[], images: Map<string, GraphImage>, palette: Palette): Buffer {
  const media = new Map([...images].map(([file, image]) => [file, image.png]));
  return ankiPackage(ankiNotes(sessions, images, palette), media);
}
