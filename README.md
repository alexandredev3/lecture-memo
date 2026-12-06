# Lecture Memo

Lecture Memo is a Chrome extension that listens to the lecture playing in a browser tab, transcribes it on your computer with Whisper, and has Claude turn the transcript into study questions. Every answer links back to the moment in the video where the topic is taught.

It works on any site that plays the lecture in a Chrome tab, course platforms and YouTube included. It records the tab's audio, so the site doesn't have to offer captions or a transcript.

The way it writes and shows the questions is based on published research about learning by testing yourself. The studies are cited under [Why](#why).

## Why

Watching a lecture feels like learning while it plays, and a week later most of it is gone. Testing yourself is one of the best-supported ways to keep what you studied. A large review of study techniques rated practice testing as one of only two with high utility ([Dunlosky et al., 2013](https://www.psychologicalscience.org/journals/pspi/1529100612453266/)). A meta-analysis of 222 classroom studies found a medium-sized benefit from quizzing (g ≈ 0.50), and whether students got feedback was one of the factors that changed its size ([Yang et al., 2021](https://www.pubmed.gov/33683913/)). Most lecture videos don't come with questions, though, and writing your own takes about as long as the lecture did.

Lecture Memo writes them for you. You press play and watch as usual. When the lecture ends you get a quiz that follows it in order, and over the following weeks its questions come back in short reviews. Several parts of the quiz follow specific findings:

- Claude first lists the ideas the lecture teaches, then writes at least one question for every core idea. The number of questions follows how much the lecture teaches, not how long it runs. A quiz mostly helps with what it tests: in a meta-analysis of transfer, the benefit reached untested material least of all ([Pan & Rickard, 2018](https://sc-pan.github.io/pdf/PR_2018.pdf)), so an idea without a question gets little from the quiz.
- At least 40% of the questions are short answer. Answering from memory helps more than picking from options ([Rowland, 2014](https://pubmed.ncbi.nlm.nih.gov/25150680/)), and in a university course, short-answer questions at the end of each lecture still helped 23 weeks later while multiple choice didn't ([Greving & Richter, 2018](https://pmc.ncbi.nlm.nih.gov/articles/PMC6288371/)). The benefit depends on actually recalling the answer, so the questions aim to be answerable by a student who followed along, with no trick questions.
- You grade a short answer by ticking the key points it covered, and it only counts as right if it covered them all. Students judge their own answers too kindly, and checking them point by point against a list of the answer's parts reduces that ([Dunlosky et al., 2011](https://www.bohrium.com/paper-details/improving-college-students-evaluation-of-text-learning-using-idea-unit-standards/811757475983261697-5727)).
- Each answer comes with an explanation in the lecturer's own terms. Explanations helped as much as showing only the correct answer on repeated questions, and more on new questions that needed inference ([Butler, Godbole & Marsh, 2013](https://scholars.duke.edu/publication/746629)).
- An idea about a function or a relationship between quantities, like a parabola's vertex or a line's slope, comes with a graph next to its explanation. Students learn more from words with a relevant picture than from words alone ([Mayer, 2009](https://doi.org/10.1017/CBO9780511811678)). Pictures that only decorate, or add interesting details that aren't the point, make learning worse ([Rey, 2012](https://doi.org/10.1016/j.edurev.2012.05.003)). So other ideas get no graph, and a graph marks only what the lecture talks about, with a caption that says what to notice.
- Questions mix definitions and key facts with why, how and apply questions. Quizzes made only of fact questions didn't improve scores on higher-order questions. Higher-order and mixed quizzes did, and mixed quizzes did best overall ([Agarwal, 2019](https://www.learningscientists.org/blog/2019/6/27-1)). Practice tests also carry over best to application and inference questions (Pan & Rickard, 2018), so an application question can describe a case the lecture didn't. The topics stay in lecture order, with a few questions that ask you to tell apart concepts taught at different points: mixing topics helps most when they're easy to confuse, and less with explanatory material ([Brunmair & Richter, 2019](https://pubmed.ncbi.nlm.nih.gov/31556629/)).
- The wrong choices in multiple-choice questions are meant to be plausible: typical misconceptions and near-misses. Multiple choice works as recall practice when the wrong choices are tempting enough to compete with the right one ([Little et al., 2012](https://www.psychologicalscience.org/journals/psychological-science/0956797612443370/)). The choices are about as long as each other, never "all of the above" or "none of the above", and questions aren't phrased in the negative, following the item-writing guidelines reviewed by [Haladyna et al. (2002)](https://experts.umn.edu/en/publications/a-review-of-multiple-choice-item-writing-guidelines-for-classroom/). A question has three choices when there's no good fourth, since three work about as well as four or five ([Rodriguez, 2005](https://www.scilit.net/publications/7472f847c6d87e2d4bf7669f305be3c8)).
- The explanation appears as soon as you answer. Students sometimes learn the wrong choices on a multiple-choice test as facts and repeat them later ([Roediger & Marsh, 2005](https://profiles.wustl.edu/en/publications/the-positive-and-negative-consequences-of-multiple-choice-testing/)), and immediate feedback mostly cancels that out ([Butler & Roediger, 2008](https://pubmed.ncbi.nlm.nih.gov/18491500/)). When you pick a wrong choice, you also see the mistake behind that choice. Confident wrong answers are the ones feedback corrects best ([Butterfield & Metcalfe, 2001](<https://en.wikipedia.org/wiki/Hypercorrection_(psychology)>)).
- The questions come back in reviews, one day after the quiz and then 3, 7 and 21 days apart while you keep getting them right. Spacing practice out is the other technique Dunlosky et al. rated high utility, and the number of quizzes was one of the factors that changed the effect in Yang et al. In a review, multiple-choice options stay hidden until you've tried to recall the answer, because the choices may look familiar by then. Recalling before seeing the options is the hybrid format in [Smith & Karpicke (2014)](https://learninglab.psych.purdue.edu/downloads/2014/2014_Smith_Karpicke_Memory.pdf).
- You can also ask for a quiz partway through. Quizzes placed between parts of an online lecture cut mind-wandering by about half, although that study used a single lecture ([Szpunar et al., 2013](https://pmc.ncbi.nlm.nih.gov/articles/PMC3631699/)).

These studies looked at quizzes written by researchers and teachers. Lecture Memo hasn't been studied itself, and its questions come from a language model, so a question or an explanation can be wrong.

It's also meant to be cheap to run, since you'd use it on every lecture of a course. Paying a cloud service to transcribe all of them would add up, so Whisper runs on your own computer and transcription costs nothing. The questions come from Claude Code, signed in with your Claude subscription, so each quiz uses part of the plan you already pay for and there's no separate bill. Reviews reuse the saved questions and cost nothing.

Nothing in the extension is tied to one website either. Anything that plays sound in a Chrome tab can be transcribed, and the rewatch links work on any page with a standard HTML5 `<video>` element.

## Tested on

| OS      | CPU                   | Status       | Tested with                                           |
| ------- | --------------------- | ------------ | ----------------------------------------------------- |
| macOS   | Apple Silicon (arm64) | Tested       | macOS 26.6, Chrome 158, Node 24.15, whisper.cpp 1.9.6 |
| macOS   | Intel (x86_64)        | Testing soon |                                                       |
| Linux   | any                   | Testing soon |                                                       |
| Windows | any                   | Testing soon |                                                       |

The other systems will be tested soon, and this table will be updated as each one is checked. Until then, the setup scripts only run on macOS. `setup.sh` installs whisper.cpp with Homebrew, and `install-native-host.sh` writes to the folders where macOS browsers look for native messaging hosts. On another system you would have to install whisper.cpp yourself and start the server with `npm start`.

## Requirements

- Google Chrome 116 or newer
- Node.js 23.6 or newer. The server runs its TypeScript files directly, with no build step.
- [Homebrew](https://brew.sh), to install whisper.cpp
- About 550 MB of disk space for the Whisper models
- [Claude Code](https://claude.com/claude-code) signed in with a Claude subscription

## Installation

1. Install [Homebrew](https://brew.sh) if you don't have it:

   ```sh
   /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
   ```

2. Install Node.js and check that the version is 23.6 or newer:

   ```sh
   brew install node
   node --version
   ```

3. Install Claude Code, then run `claude` once and sign in with your Claude account. The server uses this login to write the quizzes.

   ```sh
   curl -fsSL https://claude.ai/install.sh | bash
   claude
   ```

   Other ways to install it are in the [Claude Code docs](https://docs.claude.com/en/docs/claude-code/setup).

4. Download this repository:

   ```sh
   git clone https://github.com/alexandredev3/lecture-memo.git
   cd lecture-memo
   ```

5. Run the setup script:

   ```sh
   ./scripts/setup.sh
   ```

   It does four things, and skips any that are already done, so it's safe to run again:

   - installs whisper.cpp with Homebrew (`brew install whisper.cpp`), which provides `whisper-server`
   - downloads the Whisper model `ggml-large-v3-turbo-q5_0.bin` (about 550 MB) and the Silero voice activity detection model `ggml-silero-v5.1.2.bin` from Hugging Face into `server/models/`
   - installs the server's npm packages
   - runs `scripts/install-native-host.sh`, which registers a small launcher with Chrome so the popup's Start server button works

   To download the models yourself instead, put them in `server/models/`:

   ```sh
   mkdir -p server/models
   curl -L -o server/models/ggml-large-v3-turbo-q5_0.bin \
     https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin
   curl -L -o server/models/ggml-silero-v5.1.2.bin \
     https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v5.1.2.bin
   ```

6. Load the extension in Chrome. Open `chrome://extensions`, turn on Developer mode, click Load unpacked and pick the `extension/` folder. Pin Lecture Memo to the toolbar so its icon is easy to reach.

7. Optional: to change the model or other settings, create `server/.env`. [Configuration](#configuration) lists them.

8. Check that it works. Click the Lecture Memo icon and then Start server. Whisper takes a few seconds to load, and then the label at the top of the popup reads "Server ready". Hover over it to see which model and provider will write the questions.

Rerun `scripts/install-native-host.sh` if you move this folder or switch Node versions, and run it with `--uninstall` to remove the launcher. You can always start the server by hand with `cd server && npm start`.

## Use

1. Open the lecture and press play.
2. Click the Lecture Memo icon. If the server is off, click Start server. It takes a few seconds to load Whisper.
3. Click Start listening to this tab. The icon shows `REC`.
4. To leave part of the lecture out of the quiz, such as a tangent or a break, click Pause in the popup. The lecture keeps playing, but nothing is transcribed and the listening clock stops until you click Resume. The icon shows `||` while paused.
5. When the lecture ends, click Stop and quiz me. The quiz opens in Chrome's side panel, next to the lecture, and Claude writes the questions, which takes about a minute for an hour-long lecture.

The quiz mixes short answer and multiple choice. How many questions you get depends on how much the lecture teaches: an hour-long introductory physics lecture got 19. Every answer links back to the moment in the video where the topic is taught, and Show transcript opens the minute of transcript around it. If the lecture tab was closed or reloaded, Rewatch reopens the page at that moment: YouTube links carry the time, and on other sites Chrome asks for access to the site so the extension can move the player. Quiz me so far works mid-lecture. Past lectures and their quizzes are listed in the popup and on the Lectures page, and saved in a database on your computer (see [Your data](#your-data)).

The side panel shows one question at a time. Previous and Next, the arrow keys or the bar of segments at the top move between them, so you can skip a question and come back to it. The results come after the last question. Rewatch plays the moment in the video next to the panel. Quiz me so far also pauses the video while you answer, and Resume the lecture plays it again. A quiz or review opened from the popup's lists goes in the side panel when the current tab is on the same site as that lecture, such as another page of the same course platform. From any other site it opens in a tab of its own, which lists every question on one page, as before. Open in a tab at the top of the panel does the same. All lectures at the top of a quiz goes to the Lectures page in the same panel or tab. It lists every lecture, not just the popup's six most recent, with the ones due for review first, and a quiz you pick there opens in that same place.

When questions are due for review, the popup and the Lectures page list the lecture under Due for review. Click Review to answer just those questions. A day runs from 4am to 4am, as in most flashcard apps, so a quiz taken after midnight counts as that evening's and its review is ready the next morning. The popup is the only reminder, and it needs the server running.

Don't mute the video or the tab while listening, because the capture records what the tab plays. Turn down your Mac's volume instead.

The server keeps running after you close the popup or Chrome. Click Stop server at the bottom of the popup to free the memory Whisper uses. When the popup started the server, its output goes to `server/data/server.log`.

## Your data

Lectures, transcripts, quizzes and every answer you give are kept in one SQLite file on your computer, `server/data/sessions.db` unless you open another one. Each answer keeps the choice you picked or what you wrote, and the key points you ticked, along with whether it was right.

Click Database at the bottom of the popup to open the Database page in the side panel. It shows the file in use, its full path, and how many lectures, quizzes and answers it holds. Show in Finder and Copy path help you find the file to back it up or move it.

To use another database, click Choose a file… on the Database page, or paste the file's path. Lecture Memo saves to that file where it is, without copying it, and opens it again the next time the server starts. Recent databases lists the files you've opened, so you can switch back. An empty file works too, and starts an empty database. The page won't open a file that isn't a SQLite database, or one that another app created, and switching is off while a lecture is being recorded. If the file you chose can't be opened when the server starts, for example because it's on a drive that isn't connected, the server uses the default database and the popup says so.

## How it works

Lecture Memo has two parts that talk over HTTP on `127.0.0.1:8787`. The Chrome extension captures the tab's audio and shows the quiz. A small Node server on your computer runs Whisper, keeps the lectures in a SQLite database and calls Claude. It uses the SQLite built into Node (`node:sqlite`), so there's nothing extra to install.

```mermaid
flowchart TB
  you(["You"])

  subgraph chrome["Chrome"]
    popup["Popup<br/>popup.js"]
    quiz["Quiz page, in the side panel or a tab<br/>quiz.js"]
    lectures["Lectures page<br/>lectures.js"]
    dbpage["Database page<br/>database.js"]
    sw["Service worker<br/>background.js"]
    off["Offscreen document<br/>offscreen.js, pcm-worklet.js"]
    cs["Content script in the lecture tab<br/>content.js"]
  end

  subgraph mac["Your computer"]
    host["Native messaging host<br/>native-host.ts"]
    server["Lecture Memo server<br/>127.0.0.1:8787"]
    whisper["whisper-server<br/>127.0.0.1:8178"]
    db[("SQLite database<br/>server/data/sessions.db")]
  end

  claude["Claude<br/>through Claude Code"]

  you --> popup
  you --> quiz
  you --> lectures
  you --> dbpage
  popup -->|"start, pause, resume, stop, status"| sw
  quiz -->|"rewatch, pause, resume"| sw
  sw <-->|"start, pause, resume, stop, progress"| off
  sw <-->|"video time, seek, pause, play"| cs
  popup -.->|"Start server"| host
  host -.->|"spawns"| server
  off ==>|"30 s WAV chunks"| server
  quiz <-->|"session, quiz, answers"| server
  lectures <-->|"lectures, reviews due"| server
  dbpage <-->|"file in use, open another"| server
  server ==>|"WAV"| whisper
  server <--> db
  server ==>|"transcript"| claude
```

Thick arrows carry the lecture itself, from audio to transcript. The popup and the service worker also make a few smaller calls to the server, listed in [Local HTTP API](#local-http-api).

### Listening and transcribing

A Manifest V3 service worker has no DOM, so it can't hold a media stream. The service worker owns the recording state and opens an offscreen document to do the capturing.

```mermaid
sequenceDiagram
  actor You
  participant P as Popup
  participant SW as Service worker
  participant CS as Content script
  participant O as Offscreen document
  participant S as Server
  participant W as whisper-server

  You->>P: Start listening to this tab
  P->>P: tabCapture.getMediaStreamId()
  P->>SW: start (tab, stream ID, language)
  SW->>S: POST /sessions
  S-->>SW: session ID
  SW->>CS: inject content.js
  SW->>O: create the document, then start
  O->>O: getUserMedia(tab audio), play it back to the speakers
  loop about every 30 seconds of audio
    O->>O: cut at the quietest moment after 24 s
    O->>SW: video-time
    SW->>CS: get-time
    CS-->>SW: currentTime, playbackRate
    SW-->>O: video position for the next chunk
    O->>O: resample to 16 kHz, encode WAV
    O->>S: POST /sessions/:id/chunks (WAV, video time)
    S->>W: POST /inference (WAV, language, last 40 words)
    W-->>S: text segments with timings
    S->>S: save the chunk in the database
    S-->>O: text
    O->>SW: progress
    SW-->>P: counts and last words, via chrome.storage.session
  end
```

Chrome mutes a tab while it's being captured, so the offscreen document plays the audio back through an `AudioContext`. An AudioWorklet downmixes it to mono and hands it over in blocks of 2048 samples, about 43 ms at 48 kHz. Once 30 seconds have built up, the offscreen document ends the chunk at the quietest block past the 24 second mark, so words are rarely cut in half, and carries the remainder into the next chunk. Chunks that are nearly silent, like a paused video, are skipped. The rest are resampled to 16 kHz with the browser's own resampler, encoded as 16-bit WAV and uploaded one at a time, with retries after 2, 5 and 15 seconds.

The server passes each chunk to `whisper-server`, the HTTP server that ships with whisper.cpp. It runs the multilingual large-v3-turbo model with Silero voice activity detection, so music and silence don't come back as invented words. With each chunk the server sends the last 40 words of the previous one as Whisper's prompt, which keeps names and technical terms spelled the same way, and it drops segments that are only `[Music]` or `♪`. If the language is set to auto, the first chunk with at least 8 words decides the language for the rest of the lecture.

When you stop, the offscreen document sends what's left (if it's at least 2 seconds long), waits for the queue to drain and closes. Closing the lecture tab stops the recording the same way.

Pause ends the chunk the same way, then drops the audio blocks until you resume. The capture stays open, so the tab keeps playing through the `AudioContext`, and resuming doesn't need a new stream ID, which Chrome only hands out after a click in the popup. A chunk never spans a pause.

### Timestamps

Each question links to a position in the video. That position drifts away from the time since you clicked Start as soon as you pause the video, skip ahead or change the speed, so the extension asks the page where the video is.

At every chunk boundary the offscreen document asks the content script for the video's `currentTime` and `playbackRate`. The content script looks for a `<video>` element in every frame it can reach, preferring the one that's playing and then the largest, since ads and previews are small. Panda Video embeds play in a cross-origin iframe the extension can't enter, so for those the content script reads the position from the messages the player posts to the page.

The server places each Whisper segment at `videoTime + segment.start × playbackRate` and groups the transcript into lines of about 10 seconds, each stamped `[mm:ss]`. Claude sees those stamps and gives every question the time of the line it's based on. When the page has no video the extension can read, the stamps are listening time instead. Listening time leaves out the time Lecture Memo was paused, like the clock in the popup. After a pause the offscreen document asks for the video position again, since you may have skipped ahead in the meantime.

### Writing the questions

```mermaid
sequenceDiagram
  actor You
  participant P as Popup
  participant SW as Service worker
  participant O as Offscreen document
  participant Q as Quiz page
  participant S as Server
  participant C as Claude

  You->>P: Stop and quiz me
  P->>Q: open quiz.html?session=id in the lecture tab's side panel
  P->>SW: stop
  Q->>Q: wait for the recording to end
  SW->>O: stop
  O->>S: last partial chunk
  O-->>SW: done
  SW->>SW: close the offscreen document, clear the badge
  Q->>S: GET /sessions/:id
  S-->>Q: session and transcript lines
  Q->>S: POST /sessions/:id/quiz
  S->>S: build the prompt from the title, URL and stamped transcript
  S->>C: claude -p with a JSON schema, prompt on stdin
  C-->>S: quiz JSON
  S->>S: validate, repair, save to the database
  S-->>Q: quiz
  Q->>You: questions, explanations and Rewatch links
```

Chrome only opens a side panel in response to a click, so the popup opens it before it stops the recording, and the popup itself closes. The quiz page then waits until the service worker marks the recording as ended in `chrome.storage.session`, so the last chunk is in the transcript before Claude reads it. When you click Stop and quiz me from another tab, the popup waits for the stop and then opens the quiz in a tab of its own.

The prompt has Claude list the lecture's ideas first, in order, each marked core or detail, and then write the questions from that list: at least one for every core idea, a second one from another angle for central ones, details when there's room, and a few questions that connect ideas. Claude decides how many, between 3 and 25. At least 40% are short answer, each with 2 to 4 key points to grade against, and every wrong choice in a multiple choice question carries a note on the mistake behind it. Everything is written in the lecture's language. The server refuses to ask before at least 80 words have been transcribed.

Formulas anywhere in the quiz are LaTeX between `\(` and `\)`, or `\[` and `\]` for one on its own line. The prompt rules out `$…$`, which would turn a price like $5 into math. The quiz page converts each formula to MathML with [Temml](https://temml.org), which ships with the extension along with the Latin Modern math font, and Chrome draws the MathML itself. A formula Temml can't read shows as its LaTeX source.

An idea about a function or a relationship between quantities gets a graph. Claude doesn't draw it. It sends the axes' ranges, each curve's formula in LaTeX, the points and lines to mark, and a caption. The quiz page reads each formula with its own parser (`extension/graph/latex-function.js`), computes the curve and draws it as SVG, labeling each marked point with its coordinates. The legend, the curve and the labels all come from the same formula, so they can't disagree. The parser takes a small part of LaTeX: numbers, the variable, e and π, the four operations, powers, fractions, roots, absolute values, and sin, cos, tan, their inverses, ln, exp and log with a base, with a function's argument always in parentheses. It refuses anything it would have to guess at, like `\sin 2x` or `1/2x`. A curve it can't read keeps its formula in the legend but isn't drawn. A graph appears with the explanation after you answer a question on its idea, and again next to the idea under Key ideas. Point at it, or focus it and use the arrow keys, to read each curve's value.

The server runs `claude -p` with everything a quiz doesn't need turned off: no tools, MCP servers, settings, plugins or slash commands, and no saved session. Turning settings off also keeps `CLAUDE.md` files out of the prompt. On top of that, `claude` runs in an empty folder, `server/data/claude-cwd`, so the isolation doesn't depend on that flag alone. The rest of the server reaches Claude Code only through a small provider interface (`server/src/llm/provider.ts`), so another CLI or API can be added in its own file without touching the quiz code. Whatever the provider, the server checks the answer against the same zod schema.

Before saving, the server fixes what a schema can't express. It drops wrong choices that are empty or repeat the answer, and a multiple choice question left with none becomes a short answer question. A question whose idea ids don't match any idea is tied to the idea taught just before it. A graph with an empty range is dropped, a graph keeps at most 3 curves, 6 points and 3 lines, and points and lines outside its axes are removed. The quiz page shuffles the choices, and if the transcript has grown by more than 60 words since the quiz was written (after Quiz me so far, for example), it offers to write a new set.

### Reviews

Every answer is saved in the database, and the review schedule is worked out from those answers each time it's needed, one idea at a time:

- A core idea comes back one day after you first answer it. Each day you get its questions right moves it to the next gap, 3, then 7, then 21 days. After the 21-day review it's learned and stops coming back.
- A miss, in the quiz or in a review, brings the idea back the next day.
- A detail you got right is learned straight away, so reviews stay on the core ideas and what slipped.
- A day only counts as right if every answer that day was, so retaking the quiz after reading the explanations doesn't count twice. Getting an idea right before it's due doesn't stretch the gap, but a miss still brings it back.

A review asks one question per due idea, picking the question you answered longest ago when an idea has more than one, and one question can cover several ideas that are due. Writing a new set of questions starts the schedule over, so the quiz page asks first. The old set and its answers stay in the database, but reviews only use the newest set. In quizzes written before reviews existed, each question counts as its own core idea.

### Rewatching a moment

```mermaid
flowchart LR
  click(["Rewatch at 12:34"]) --> inplace{"Lecture tab still<br/>open on that page?"}
  inplace -->|yes| seek["Seek the video<br/>and focus the tab"]
  inplace -->|no| yt{"YouTube?"}
  yt -->|yes| ytopen["Open the video in a<br/>new tab with ?t=754"]
  yt -->|no| ask["Ask for access<br/>to the site"]
  ask --> granted{"Allowed?"}
  granted -->|"yes, tab<br/>still open"| seek
  granted -->|"yes, tab<br/>closed"| reopen["Open the page, wait<br/>for the player, seek"]
  granted -->|no| manual["Open the page and<br/>show the time"]
```

The extension loses access to a tab once it reloads or navigates, which is why a reloaded tab also leads to the access prompt. Chrome keeps asking until you allow the site, and after that Rewatch works there without a prompt. A reopened page gets up to 20 seconds to load its player.

In the side panel the lecture is already in front, next to the quiz, so the jump happens where you can see it.

Seeking sets `currentTime` on the `<video>` element and presses play. For a Panda Video embed the content script sends seek commands with `postMessage` and repeats them until the player reports the new position, because a player that's still loading ignores them. Before seeking, the service worker asks the page's top frame for its URL and compares it with the lecture's (the video ID on YouTube, the path elsewhere), so a tab that has moved on to another video isn't touched. Pausing and resuming for Quiz me so far go through the same check and the same content script: `pause()` and `play()` on the `<video>`, or `pause` and `play` commands to a Panda Video embed.

### Starting the server from the popup

An extension can't start programs on its own. The one way is native messaging, where Chrome runs a host program that has been registered for that extension. `install-native-host.sh` registers `server/native-host`, a wrapper script that records the `node` binary and the `PATH` from your terminal, because Chrome starts hosts with a bare `PATH` that wouldn't find `whisper-server` or `claude`. The manifest has a fixed public `key`, which gives the extension the same ID on every computer, and the host only accepts that ID.

```mermaid
sequenceDiagram
  participant P as Popup
  participant Ch as Chrome
  participant H as native-host.ts
  participant S as Server
  participant W as whisper-server

  P->>Ch: runtime.sendNativeMessage(lecture_memo, start)
  Ch->>H: run server/native-host, message on stdin
  H->>S: GET /health
  alt server not running
    H->>S: spawn src/index.ts, detached, output to server.log
    S->>S: listen on 127.0.0.1:8787
    S->>W: spawn whisper-server and load the model
  end
  loop every 300 ms, for up to 90 s
    H->>S: GET /health
    S-->>H: is Whisper ready?
  end
  H-->>Ch: ok, or the last line of server.log
  Ch-->>P: reply
  Note over H,S: native-host exits, the server keeps running
```

The server opens its port before it loads Whisper. The port works as a lock against starting a second server, and it lets the popup show "Whisper starting…" in the meantime. Stop server sends `POST /shutdown`, which stops `whisper-server` and then the server. The server turns the request down while Claude is writing a quiz.

### Local HTTP API

| Request                      | Sent by              | What it does                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /health`                | popup, native host   | Says whether Whisper is loaded, which provider and model are configured, and which database file is in use.                                                                                                                                                                                                                                                                                                     |
| `POST /shutdown`             | popup                | Stops `whisper-server` and the server. Returns 409 while a quiz is being written.                                                                                                                                                                                                                                                                                                                               |
| `GET /sessions`              | popup, Lectures page | Lists past lectures, newest first, each with its review status: the questions due today and the next day more come due.                                                                                                                                                                                                                                                                                         |
| `POST /sessions`             | service worker       | Creates a session from the tab's title, URL and the chosen language.                                                                                                                                                                                                                                                                                                                                            |
| `GET /sessions/:id`          | quiz page            | Returns the session with its transcript as timestamped lines and its review status.                                                                                                                                                                                                                                                                                                                             |
| `POST /sessions/:id/chunks`  | offscreen document   | Transcribes one WAV chunk. Query parameters: `index`, `captureTime`, `duration`, plus `videoTime` and `rate` when the video position is known.                                                                                                                                                                                                                                                                  |
| `POST /sessions/:id/quiz`    | quiz page            | Writes and saves a new quiz. Without a body, Claude picks the number of questions, between 3 and 25. The optional body `{"count": n}` asks for exactly n, from 1 to 30. Requests that arrive while a quiz is being written get that same quiz.                                                                                                                                                                  |
| `POST /sessions/:id/answers` | quiz page            | Saves one answer, `{"quiz": generatedAt, "question_id": "q3", "correct": true, "response": "…", "covered_key_elements": ["…"]}`, and returns the updated review status. `response` is the choice picked, which must be one of the question's, or what you wrote. `covered_key_elements` lists the key points you ticked. Both are optional. Returns 409 if the quiz has been replaced since the page loaded it. |
| `GET /database`              | Database page        | Returns the database file in use, its size, how many lectures, quizzes and answers it holds, and the files opened before.                                                                                                                                                                                                                                                                                       |
| `POST /database/open`        | Database page        | Switches to the SQLite file at `{"path": "~/Documents/physics.db"}` and remembers it. Returns 400 for a file that isn't a Lecture Memo database, and 409 while a chunk is being transcribed or a quiz written.                                                                                                                                                                                                  |
| `POST /database/choose`      | Database page        | Shows the macOS Open dialog and returns `{"path": …}`, or `{"canceled": true}`.                                                                                                                                                                                                                                                                                                                                 |
| `POST /database/reveal`      | Database page        | Shows the database file in the Finder.                                                                                                                                                                                                                                                                                                                                                                          |

## Privacy and security

- Audio never leaves your computer. The server and `whisper-server` only listen on `127.0.0.1`.
- Claude receives the transcript along with the page's title and URL, once each time you ask for a quiz. That goes through your Claude Code login.
- Formulas and graphs are drawn on the quiz page. Temml and its fonts ship with the extension, so nothing is loaded from the web to show them.
- Any website you visit can send requests to `localhost`. The server rejects requests whose `Origin` isn't a `chrome-extension://` origin, and checks the `Host` header to block DNS rebinding. Command line tools such as `curl` send no `Origin` and still work. Other installed extensions are allowed too, since the check accepts any extension origin.
- Recording uses the `activeTab` permission, which Chrome grants when you click the extension's icon. Access to a site's pages after that is optional, and the extension only asks for it when Rewatch needs to reopen a closed tab outside YouTube.
- Transcripts, quizzes and your answers, including what you wrote, stay in the SQLite file on your computer. The default one is in `server/data/`, which `.gitignore` keeps out of the repository. To forget a lecture, delete its row in `sessions`, and its chunks, quizzes and answers go with it: `sqlite3 server/data/sessions.db "PRAGMA foreign_keys = ON; DELETE FROM sessions WHERE id = '…'"`. The `sqlite3` tool leaves foreign keys off unless you turn them on.

## Configuration

Put settings in `server/.env`, one `NAME=value` per line. A server started from the popup can't see variables exported in your shell, so `.env` is the only way to configure it. With `npm start`, shell variables also work and win over the file.

| Variable             | Default                               |                                                                                 |
| -------------------- | ------------------------------------- | ------------------------------------------------------------------------------- |
| `LLM_PROVIDER`       | `claude-code`                         | Runs `claude -p` with your Claude Code login. The only provider for now.        |
| `QUIZ_MODEL`         | the provider's default                | `claude-sonnet-5-5` for Claude Code.                                            |
| `QUIZ_EFFORT`        | `medium`                              | `low`, `medium`, `high`, `xhigh` or `max`. Higher thinks harder and costs more. |
| `CLAUDE_BIN`         | `claude`                              | Path to the Claude Code CLI.                                                    |
| `WHISPER_MODEL`      | `models/ggml-large-v3-turbo-q5_0.bin` | Any whisper.cpp GGML model.                                                     |
| `WHISPER_VAD_MODEL`  | `models/ggml-silero-v5.1.2.bin`       | Voice activity detection model. Without the file, VAD is off.                   |
| `WHISPER_URL`        |                                       | Use a whisper-server you already run instead of starting one.                   |
| `WHISPER_SERVER_BIN` | `whisper-server`                      |                                                                                 |
| `WHISPER_PORT`       | `8178`                                | Port for the whisper-server the server starts.                                  |
| `LECTURE_MEMO_DATA`  | `server/data`                         | Where the default database, the logs and the choice of database are kept.       |
| `PORT`               | `8787`                                | If you change it, also change `extension/config.js` and `manifest.json`.        |

## Cost

- Transcription is free. On an M5, each 30 s chunk takes about 1.3 s, so an hour of lecture is under 3 minutes of total compute.
- Questions cost one Claude call per quiz. An hour of lecture is about 15K input tokens plus several thousand output tokens, about twice as many as before the quiz listed ideas and explained each wrong choice. A graph adds about a hundred output tokens. Through Claude Code it comes out of your Claude plan's usage, with no separate bill.
- Reviews cost nothing: they reuse the questions already saved.

## Limits

- Timestamps come from the page's `<video>` element, or from the player's messages for Panda Video embeds. If the player sits in a cross-origin iframe the extension can't read, they fall back to listening time.
- The video position is read once per chunk. If you seek in the middle of a chunk, the rest of that chunk keeps the old times until the next chunk starts.
- DRM-protected video may capture as silence. Silent chunks are skipped.
- Whisper occasionally mishears technical terms. The prompt tells Claude to infer them from context, and the full transcript is at the bottom of each quiz page.
- The extension listens to one tab at a time.
- Graphs plot functions of one variable written in the LaTeX described under [Writing the questions](#writing-the-questions). Diagrams and illustrations aren't supported yet, and axis ticks are plain numbers, even on a trigonometric graph.

## Development

There's no build step. After you change a file in `extension/`, click Reload extension at the bottom of the popup, or the reload button on the extension's card in `chrome://extensions`. Reopening the popup or a quiz page loads that page's new files, but the service worker, the offscreen document and the manifest keep the version Chrome loaded until you reload, and a mix of old and new can fail without a word. Reloading closes the extension's pages (answers are saved as you go) and ends a recording, because the capture can't outlive it. The popup's button stops the recording first, so the last chunk still gets transcribed. After you change the server, restart it with Stop server and Start server in the popup, or `npm start`. `cd server && npm run typecheck` checks the TypeScript.
