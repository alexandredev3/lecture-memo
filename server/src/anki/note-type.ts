/**
 * Anki's note type for Lecture Memo's cards. Its id is fixed, so every export adds to the same
 * note type in Anki instead of making a copy. Raise `NOTE_TYPE_MODIFIED` when the fields,
 * templates or styling change: Anki only takes the new version if it's newer than the one it has.
 */
export const NOTE_TYPE_ID = 1766300000000;
const NOTE_TYPE_MODIFIED = 1766300000;
const NOTE_TYPE_NAME = "Lecture Memo";

export const FIELDS = [
  "Question",
  "Choices",
  "Answer",
  "Key points",
  "Explanation",
  "Wrong choices",
  "Graphs",
  "Lecture",
] as const;

export type Fields = Record<(typeof FIELDS)[number], string>;

// The choices stay folded until asked for, so you recall the answer before you recognize it.
const FRONT = `<div class="lm">
<div class="lm-question">{{Question}}</div>
{{#Choices}}
<details class="lm-choices"><summary>Show choices</summary>{{Choices}}</details>
{{/Choices}}
</div>`;

// Students judge their own answers too kindly, so the key points come with the rule from the quiz.
const BACK = `<div class="lm">
<div class="lm-question">{{Question}}</div>
<hr id="answer">
<div class="lm-label">Answer</div>
<div>{{Answer}}</div>
{{#Key points}}
<div class="lm-label">Key points</div>
{{Key points}}
<p class="lm-note">Count it right only if your answer covered every point.</p>
{{/Key points}}
{{#Explanation}}
<div class="lm-label">Why</div>
<div>{{Explanation}}</div>
{{/Explanation}}
{{#Wrong choices}}
<div class="lm-label">Wrong choices</div>
{{Wrong choices}}
{{/Wrong choices}}
{{#Graphs}}
{{Graphs}}
{{/Graphs}}
{{#Lecture}}
<p class="lm-note">{{Lecture}}</p>
{{/Lecture}}
</div>`;

// No text or background color, so Anki's light and night modes both apply.
const CSS = `.card {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  font-size: 18px;
  line-height: 1.5;
  text-align: left;
}

.lm {
  max-width: 42em;
  margin: 0 auto;
}

.lm-question {
  font-size: 1.1em;
  font-weight: 600;
}

.lm-label {
  margin: 1.2em 0 0.2em;
  font-size: 0.7em;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  opacity: 0.6;
}

.lm ul {
  margin: 0.2em 0;
  padding-left: 1.3em;
}

.lm li {
  margin: 0.2em 0;
}

.lm-note,
.lm-caption {
  font-size: 0.85em;
  opacity: 0.7;
}

.lm-why {
  font-size: 0.9em;
  opacity: 0.75;
}

.lm-choices {
  margin-top: 1em;
}

.lm-choices summary {
  cursor: pointer;
  opacity: 0.7;
}

.lm-graph {
  margin: 1.2em 0;
}

.lm-graph img {
  display: block;
  max-width: 100%;
  height: auto;
  border-radius: 8px;
}

.lm ul.lm-legend {
  padding-left: 0;
  list-style: none;
}

.lm-swatch {
  display: inline-block;
  width: 16px;
  height: 3px;
  margin-right: 8px;
  border-radius: 2px;
  vertical-align: middle;
}`;

const LATEX_PRE = `\\documentclass[12pt]{article}
\\special{papersize=3in,5in}
\\usepackage[utf8]{inputenc}
\\usepackage{amssymb,amsmath}
\\pagestyle{empty}
\\setlength{\\parindent}{0in}
\\begin{document}
`;

/** The note type as Anki's collection format stores it, with `deckId` as the deck new cards go to. */
export function noteType(deckId: number) {
  return {
    id: NOTE_TYPE_ID,
    name: NOTE_TYPE_NAME,
    type: 0,
    mod: NOTE_TYPE_MODIFIED,
    usn: -1,
    sortf: 0,
    did: deckId,
    tmpls: [{ name: "Card 1", ord: 0, qfmt: FRONT, afmt: BACK, bqfmt: "", bafmt: "", did: null, bfont: "", bsize: 0 }],
    flds: FIELDS.map((name, ord) => ({ name, ord, sticky: false, rtl: false, font: "Arial", size: 20, media: [] })),
    css: CSS,
    latexPre: LATEX_PRE,
    latexPost: "\\end{document}",
    latexsvg: false,
    req: [[0, "any", [0]]],
    tags: [],
    vers: [],
  };
}
