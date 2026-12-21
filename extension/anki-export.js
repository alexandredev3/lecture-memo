import { SERVER_URL, postJson } from "./config.js";
import { curvePalette, graphPicture } from "./graph/picture.js";

function fileName(decks) {
  const name = decks.length === 1 ? decks[0] : `Lecture Memo ${new Date().toISOString().slice(0, 10)}`;
  return `${name.replace(/::/g, " - ").replace(/[\\/:*?"<>|]/g, "-")}.apkg`;
}

function save(blob, name) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/**
 * Saves an Anki package with these lectures' questions, one deck per subject. The server writes
 * the package. The graphs are drawn here, where the code that draws them lives, and go in as pictures.
 * Returns what went in it: the file name, the number of cards and the decks.
 */
export async function exportToAnki(sessionIds, onProgress = () => {}) {
  const plan = await postJson("/anki/plan", { sessions: sessionIds });
  if (plan.cards === 0) throw new Error("These lectures have no questions to export yet.");

  const images = {};
  for (const [index, { file, graph }] of plan.graphs.entries()) {
    onProgress(`Drawing graph ${index + 1} of ${plan.graphs.length}…`);
    try {
      const picture = await graphPicture(graph);
      if (picture) images[file] = picture;
    } catch (error) {
      // The card still gets the graph's formulas and caption.
      console.warn(`Couldn't draw the graph for ${file}: ${error.message}`);
    }
  }

  onProgress(`Packing ${plan.cards} cards…`);
  const res = await fetch(`${SERVER_URL}/anki/package`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessions: sessionIds, images, palette: curvePalette() }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Server returned ${res.status}`);
  }
  const file = fileName(plan.decks);
  save(await res.blob(), file);
  return { file, cards: plan.cards, decks: plan.decks };
}
