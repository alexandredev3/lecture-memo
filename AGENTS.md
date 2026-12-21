# AGENTS.md

Guidance for coding agents working in this repository. The [README](README.md) is the user-facing description of the product and goes into more depth on how each part works. This file covers what you need to change the code safely.

## What this is

Lecture Memo is a Chrome extension (Manifest V3) plus a small local Node server. The extension records the audio of the lecture playing in a browser tab. The server transcribes it on the user's computer with whisper.cpp and asks Claude to turn the transcript into a quiz. Every question links back to the moment in the video where the topic is taught. The questions export to Anki as flashcards, one deck per subject, where Anki schedules the spaced reviews.

## Premises

These are the product decisions everything else follows from. Don't trade them away without asking.

- **Local first.** Audio never leaves the computer. The server and `whisper-server` listen only on `127.0.0.1`. The only thing sent out is the transcript, with the page title and URL, once per quiz, to Claude.
- **Cheap to run on every lecture of a course.** Transcription is local and free. Quizzes go through Claude Code with the user's subscription (`LLM_PROVIDER=claude-code`), so there's no API key or separate bill. The Anki export reuses saved questions and costs nothing.
- **Research-backed quiz design.** The quiz rules (ideas first, at least one question per core idea, at least 40% short answer, key-point grading, plausible distractors with a note on each mistake, immediate feedback, a graph for each idea about a function and none for the rest, spaced reviews in Anki with multiple-choice options folded until you've tried to recall) come from the studies cited in the README's "Why" section. When you change one of these rules in code or in the prompt, update the README to match, and don't change one without a reason that holds up against those findings.
- **Site-agnostic.** Nothing is tied to one website. Anything that plays sound in a Chrome tab can be transcribed, and rewatch works on any page with a standard `<video>`. Site-specific code (YouTube links, Panda Video `postMessage`) is a fallback, never a requirement.
- **No build step.** The extension is loaded unpacked straight from `extension/`. The server runs its `.ts` files directly with Node's type stripping.

## Layout

```
extension/            Chrome extension, plain JavaScript (ES modules), HTML and CSS
  manifest.json       MV3 manifest. Its fixed `key` pins the extension ID on every computer
  background.js       Service worker: recording state, offscreen document, content script injection
  offscreen.js        Captures tab audio, cuts ~30 s chunks at quiet points, uploads WAV
  pcm-worklet.js      AudioWorklet: downmixes to mono in 2048-sample blocks
  content.js          Injected into the lecture tab: reads and sets the video position
  popup.*             Toolbar popup: start/stop, server control, recent lectures
  quiz.*              Quiz page, in the lecture tab's side panel or a tab of its own
  lectures.*          Lectures page: every lecture, search, subjects, Delete, Export to Anki
  lecture-list.*      The lecture rows that the popup and the Lectures page both list
  anki-export.js      Export to Anki: asks the server what to export, draws the graphs, saves the .apkg
  database.*          Database page: the SQLite file in use, Show in Finder, open another file
  math.js             Renders \(…\) and \[…\] formulas in quiz text as MathML with Temml
  graph/              An idea's graph, drawn as SVG. figure.js (graphFigure) is what quiz.js imports
    graph.css           The graph's styles, for the quiz page and for the pictures drawn on the Lectures page
    figure.js           Compiles the curves and adds the legend and caption
    picture.js          Draws a graph out of sight and paints it on a canvas as a PNG, for Anki cards
    plot-area.js        Redraws the plot at the width it's shown at, and the hover and keyboard readout
    plot.js             One drawing at a given width: axes, curves, marks, hover layer
    axes.js             Grid, axes through the origin, tick numbers, axis titles
    marks.js            Reference lines, marked points with their coordinates, curve names
    labels.js           Places labels where they don't cover each other or the tick numbers
    scale.js            Values to pixels, tick steps
    format.js           Numbers and curve names as text
    dom.js              Element helpers
    latex-function.js   Compiles the LaTeX that curves are written in to a JavaScript function
    latex-tokens.js     Splits that LaTeX into tokens
  vendor/temml/       Temml (LaTeX to MathML) and its math fonts, copied unchanged
  config.js           SERVER_URL and helpers shared by the extension pages
server/               Local companion server (Node, TypeScript, no framework)
  src/index.ts        HTTP server on 127.0.0.1:8787, routing, Origin/Host checks
  src/config.ts       Settings from env vars and server/.env
  src/whisper.ts      Starts and talks to whisper-server
  src/db/             The SQLite database. index.ts is what the rest of the server imports
    connection.ts       The database in use and its store: opening it at startup, switching
    file.ts             Checks and opens a database file, refusing other apps' databases
    migrations.ts       The schema, one migration per version
    choice.ts           database.json: the file in use and the ones opened before
    info.ts             What the Database page shows: file, size, counts, recent files
    session-store.ts    SessionStore in SQLite: every query for sessions, chunks, quizzes and answers
    sqlite.ts           Transaction and PRAGMA helpers
  src/sessions.ts     Session types, the SessionStore interface, transcript lines
  src/finder.ts       macOS Open dialog and Show in Finder, for the Database page
  src/search.ts       Lecture search over titles, subjects, ideas and questions
  src/subjects.ts     Sorts lectures without a subject into subjects, in one Claude call
  src/anki/           The Anki export. index.ts is what the rest of the server imports
    notes.ts            A note per question: deck, fields as HTML, tags, the graphs to draw
    note-type.ts        The Lecture Memo note type: fields, card templates, styling
    package.ts          Writes the notes into an Anki collection and zips it with the pictures as an .apkg
    zip.ts              A small zip writer on node:zlib
  src/native-host.ts  Native messaging host behind the popup's Start server button
  src/llm/            LlmProvider interface, the provider registry and the Claude Code provider
  src/quiz/           Prompt, zod schema and repair, quiz generation
  models/             Whisper and VAD models (downloaded, gitignored)
  data/               Default database, database.json (the file in use), logs (gitignored, user data)
scripts/
  setup.sh                One-time setup: whisper.cpp, models, server packages, native host
  install-native-host.sh  Registers the native messaging host with Chromium browsers on macOS
```

The root `package.json` only holds development tooling (Prettier, ESLint, Husky, lint-staged). The server's runtime dependencies live in `server/package.json`.

## Installation

Requirements: macOS (the setup scripts only support macOS for now), Chrome 116+, Node.js 23.6+, Homebrew, about 550 MB of disk for the models, and Claude Code signed in.

1. Install the app itself:

   ```sh
   ./scripts/setup.sh
   ```

   It installs whisper.cpp with Homebrew, downloads the models into `server/models/`, runs `npm install` in `server/` and registers the native messaging host. It skips steps already done, so it's safe to rerun.

2. Install the development tooling at the repository root. This also installs the Husky git hooks through the `prepare` script:

   ```sh
   npm install
   ```

3. Load `extension/` in Chrome: `chrome://extensions`, Developer mode, Load unpacked.

4. Optional: create `server/.env` for settings (see the README's Configuration table).

5. In Claude Code, accept the prompt to install the vibestack plugin. `.claude/settings.json` lists it, from [alexandredev3/vibestack](https://github.com/alexandredev3/vibestack). To work on a local copy of vibestack instead, point the `vibestack` marketplace at it in `.claude/settings.local.json`, which git ignores.

## Development

- **Extension:** edit files in `extension/`, then click Reload extension at the bottom of the popup, or reload on the extension's card in `chrome://extensions`. Reopening the popup or a quiz page loads that page's new files without a reload, but the service worker, the offscreen document and the manifest stay on the loaded version until you reload. Test after a reload: a new popup on an old manifest once made Stop and quiz me do nothing, because `chrome.sidePanel` didn't exist yet.
- **Server:** `cd server && npm start`, or use Stop server / Start server in the popup. When the popup starts it, output goes to `server/data/server.log`.
- **Native host:** rerun `scripts/install-native-host.sh` after moving the folder or switching Node versions. `--uninstall` removes it.

### Checks

Run these from the repository root:

| Command                | What it does                                                    |
| ---------------------- | --------------------------------------------------------------- |
| `npm run format`       | Formats every file with Prettier                                |
| `npm run format:check` | Fails if any file isn't formatted                               |
| `npm run lint`         | ESLint over the extension, the server and the root config files |
| `npm run lint:fix`     | ESLint with autofix                                             |
| `npm run typecheck`    | `tsc --noEmit` in `server/` (TypeScript 7)                      |
| `npm run check`        | All three checks: format, lint, typecheck                       |

The Husky pre-commit hook (`.husky/pre-commit`) runs lint-staged (`lint-staged.config.js`) on the staged files only: `eslint --fix` on `.js` and `.ts` files, `prettier --write` on every file Prettier can format, and `npm run typecheck` when a staged file is TypeScript under `server/`. The fixes go into the commit. The commit fails while an error remains that the tools can't fix, so fix it instead of skipping the hook. `npm run check` still checks the whole repository. There are no automated tests yet. Check changes by running the app: record a short lecture, generate a quiz and try rewatch.

### Tooling notes

- Prettier uses its defaults with `printWidth: 120` (`.prettierrc.json`). It formats JS, TS, JSON, HTML, CSS and Markdown. `.prettierignore` skips lockfiles, `server/models/`, `server/data/` and `extension/vendor/`, and ESLint ignores the same folders. Use `// prettier-ignore` only where a layout carries meaning, like the flag/value pairs in `server/src/llm/claude-code.ts`.
- ESLint uses the flat config in `eslint.config.js`: `@eslint/js` recommended everywhere, `typescript-eslint` recommended for `server/**/*.ts`, and per-file globals: browser and `chrome` for the extension, service worker for `background.js`, AudioWorklet for `pcm-worklet.js`, Node for the server. `content.js` is linted as a classic script because `chrome.scripting.executeScript` injects it as one.
- There are two TypeScript versions on purpose. `server/` type checks with TypeScript 7. The root installs TypeScript 6.0 only because `typescript-eslint` doesn't support 7 yet and needs it to parse `.ts` files. Linting isn't type-aware, so type errors come from `npm run typecheck`, not ESLint.
- lint-staged runs with `--concurrent false` so its globs run in order. They overlap, and in parallel two fixers could write the same file at once or the type check could read a file mid-rewrite. The type check is a function task so lint-staged doesn't append file names, which would make `tsc` ignore `tsconfig.json`.
- A Claude Code `Stop` hook (`.claude/hooks/no-comments-check.sh`) greps the diff against `main`, untracked files included, for added comment lines in `.js`, `.ts`, `.css`, `.html` and `.sh` files. When it finds some it hasn't seen, it asks Claude to run `/vibestack:no-comments`. It stores what it has seen in `.git/no-comments-seen`, so comments the skill kept don't trigger it again. Delete that file to have it check everything again.
- Pinned versions: Prettier 3.10.1, ESLint 10.16.0, Husky 9.1.7, lint-staged 17.6.2. Dev dependencies are pinned exactly (`--save-exact`).

## Rules

### General

- Keep the no-build setup. Don't add a bundler, transpiler or framework to the extension or the server.
- Keep dependencies few. The server depends only on `zod`, and uses Node's built-in `node:sqlite` for storage. Ask before adding a runtime dependency.
- Don't commit anything under `server/data/` (transcripts and answers are the user's data), `server/models/`, `server/.env` or the generated `server/native-host` wrapper. `.gitignore` covers them.
- Comments explain why, not what. The codebase uses short comments for non-obvious constraints (Chrome quirks, Whisper behavior, research rules). Keep that style.
- When behavior that users see or that the README describes changes (HTTP API, configuration, quiz rules, review schedule, limits, cost), update the README in the same change.

### Server (TypeScript)

- Node runs the `.ts` files directly, so only erasable TypeScript syntax is allowed (`erasableSyntaxOnly`): no `enum`, no `namespace`, no parameter properties. Use `as const` arrays and union types instead.
- Import local files with the `.ts` extension (`import { config } from "./config.ts"`) and use `import type` for types (`verbatimModuleSyntax`).
- `strict` and `noUncheckedIndexedAccess` are on. Handle `undefined` from indexing rather than asserting it away.
- Settings go through `server/src/config.ts`. The server started by the popup can't see shell variables, so every setting must work from `server/.env`.
- The HTTP server binds `127.0.0.1` only. It rejects any `Host` other than `127.0.0.1:PORT` or `localhost:PORT` (DNS rebinding) and any `Origin` that isn't `chrome-extension://`. Requests with no `Origin`, like `curl`, are allowed. Keep those checks in front of every route.
- The server reaches language models only through the `LlmProvider` interface in `server/src/llm/provider.ts`. Code outside `server/src/llm/` calls `generateJson` and reads `llm` from `server/src/llm/index.ts`. It never imports a provider file or checks which provider runs. A provider gets the system prompt, the user prompt, the zod schema, the model, the effort and an abort signal, and returns parsed JSON. `generateJson` applies the timeout and validates the result against the schema the same way for every provider.
- To add a provider, add its id to `PROVIDER_IDS` in `server/src/llm/provider.ts`, write one file in `server/src/llm/` that exports an `LlmProvider`, and map the id to it in `PROVIDERS` in `server/src/llm/index.ts`. Type checking fails until every id has a provider. Put its settings under `config.llm` in `config.ts`, and document them and the new `LLM_PROVIDER` value in the README. SDKs and CLI flags stay inside that file. Its runtime dependency still needs asking first (see General).
- Lectures live in one SQLite file, and only `server/src/db/` knows it. Code outside reads and writes sessions through the `SessionStore` interface in `sessions.ts`, which `store()` from `db/index.ts` returns for the database in use. It never runs SQL or imports `node:sqlite`. `db/session-store.ts` holds the queries. The one exception is `server/src/anki/package.ts`, which writes Anki's own collection format into a temporary file, never the lecture database. Each database gets its own store, which hands out one Session object per id and updates it after each write. To change the schema, append a migration to `MIGRATIONS` in `db/migrations.ts`. Never edit one that has shipped: `PRAGMA user_version` records how many have run, and users' files already have them.
- Quizzes are stored as JSON documents in `quizzes.content`, because Claude writes each one whole and `upgradeQuiz` reads older shapes. What grows over time, chunks and answers, gets rows.
- Keep the default rollback journal, not WAL. Users copy and move the database file, and with WAL a copy of the `.db` file alone can be missing recent changes.
- Keep `secure_delete` on (`db/file.ts`). Deleting a lecture is how users forget it, and without it the transcript stays readable in the file's free pages.
- The server writes only to an empty file or one whose `PRAGMA application_id` is Lecture Memo's, so it never writes into another app's database. A database chosen on the Database page is opened where it is, never copied.
- Switching databases is refused while a chunk is being transcribed, a quiz written or lectures sorted into subjects, because those sessions belong to the database in use. The Database page also blocks it while recording.
- The quiz zod schema lives in `server/src/quiz/schema.ts`. Fix what a schema can't express in `cleanQuiz`, and keep old saved quizzes loading through `upgradeQuiz`.
- A lecture's subject is its Anki deck name, so it lives on the session (`sessions.subject`), not in the quiz, and the student can change it. Claude names it with the quiz, and `cleanSubject` in `sessions.ts` cleans every subject that's saved: Anki matches deck names regardless of case, so a subject that differs from one in use only in case takes that one's spelling.
- Exported notes keep their ids across exports (`noteGuid` in `anki/notes.ts`), which is how Anki skips the cards it already has. Don't change how they're made. When the note type's fields, templates or styling change, raise `NOTE_TYPE_MODIFIED` in `anki/note-type.ts`, or Anki keeps the version it has.
- The Claude Code provider runs `claude -p` with tools, MCP, settings, plugins, slash commands and session persistence all turned off, in an empty working directory (`server/data/claude-cwd`). Keep it that way: each flag keeps tokens and context out of the quiz call. `--setting-sources ""` is what actually keeps `CLAUDE.md` files out (measured with Claude Code 2.1.332: a `CLAUDE.md` in the working directory itself was ignored), but the flag's name doesn't say so. The empty directory keeps the isolation from depending on that alone.
- `QUIZ_MODEL` picks the model. When it's empty, the provider's `defaultModel` applies, which is `claude-sonnet-5-5` for Claude Code.

### Extension (JavaScript)

- Plain JavaScript ES modules, no TypeScript. The only dependency is Temml, copied unchanged into `extension/vendor/temml/`, whose README says where each file comes from and how to update them. Ask before adding another. Shared helpers go in `config.js`.
- Quiz text that Claude wrote goes through `mathText` in `math.js`, never `innerHTML`. Temml builds the MathML as DOM nodes and refuses `\class`, `\style` and `\includegraphics` while `trust` is off. Keep it off.
- `graph/latex-function.js` decides which curve formulas a graph can draw, and the prompt in `server/src/quiz/prompt.ts` lists the same LaTeX for Claude. Change both together, and the README's description of it. The parser refuses what it would have to guess at rather than draw a curve that differs from the formula in the legend.
- The three graph colors in `theme.css` were checked as a set for colorblind readers against the card surface in both themes, which is why the server keeps at most three curves. Recheck them if you change them or the surface.
- `content.js` is a classic script wrapped in an IIFE with an injection guard. Don't add `import` or `export` to it.
- Ask only for permissions the feature needs. Recording relies on `activeTab`. Host access to other sites is optional and requested only when Rewatch needs it.
- Chrome opens a side panel only in response to a click. Call `chrome.sidePanel.open()` before the click handler awaits anything (see `openPage` in `popup.js`).
- The Database page asks the server to show the macOS Open dialog (`POST /database/choose`). A file input can't tell a page the file's path, and the server needs the path to open the file where it is.
- Answers are saved with what the student picked or wrote (`response`) and, for a checklist, the key points they ticked (`covered_key_elements`). The server refuses a multiple-choice response that isn't one of the question's choices.
- The server port appears in `extension/config.js`, `extension/manifest.json` (`host_permissions`) and `server/src/config.ts`. Change all three together.
- Don't change the manifest `key`. It fixes the extension ID that the native messaging host allows.

### Commits

- Write the subject in the imperative mood, short and specific ("Document idea-based quizzes and spaced reviews"). Use the body to explain why the change was made and what it affects.
- Let the pre-commit hook run. Don't use `--no-verify`.
