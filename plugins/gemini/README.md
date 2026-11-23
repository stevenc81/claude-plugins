# gemini

Use the Antigravity CLI (`agy`) from inside Claude Code to fact-check with live web grounding. This plugin is for Claude Code users who want a second-opinion reviewer that goes to the live web (not just training data) to verify claims made in a conversation.

> **Heads up:** This plugin previously spawned `gemini --acp` and spoke ACP (JSON-RPC) over stdio. Google retired Gemini CLI for free/Pro/Ultra users on June 18, 2026 and replaced it with [Antigravity CLI](https://antigravity.google) (`agy`), built in Go. This plugin now runs `agy` in print mode and reads its stream-json output. The slash commands carry over. See [Migration notes](#migration-notes-gemini-cli--antigravity-cli) below.

## Goal

This plugin has one goal: to work reliably when Claude Code agents call it during multi-agent work, such as the author's `orchestrate` skill. The lead session or a subagent must always get Gemini's result back, or a clear error it can act on. Check every change against this goal.

When only Gemini can do a job in this setup, and Codex cannot, the plugin supports it, with the narrowest tool access that works. Examples are video and audio input, and image output.

## What you get

- `/gemini:review` fact-checks content from the current conversation. `agy` runs live web searches and returns structured findings: which claims are supported, uncertain, or contradicted, with source URLs.
- `/gemini:ask` sends any prompt to a model through `agy` and returns the answer as is. You can attach files.
- `/gemini:setup` checks that `agy` is installed and signed in, that the review model exists, and how much Gemini quota you have left.

## Requirements

- **Antigravity CLI** (`agy --version` must work). Tested on 1.5.13. The plugin relies on `--input-format=stream-json`, `--output-format=stream-json`, `--json-schema`, `--conversation`, `--disable-slash-commands` and `--settings`. I have not checked which older versions have them. An `agy` without one of them exits 2 with `flags provided but not defined`. Then run `agy update`. See https://antigravity.google
- **Antigravity CLI 1.5.7 or later** (`MIN_HOOK_AGY_VERSION` in `scripts/gemini-companion.mjs`). Before 1.4.7, `agy` did not load hooks when you sign in with Application Default Credentials (`AGY_ADC_AUTH`), so it could run with no [tool gate](#the-tool-gate) and no warning. Every run passes `--settings`, which was tested only on 1.5.7. So every command reads `agy --version` first, and on an older one fails before any other `agy` call and tells you to run `agy update`. A newer `agy` runs, but `/gemini:setup` warns about it (see [`/gemini:setup`](#geminisetup)).
- **Sign-in.** Run `agy -p hello` once interactively. The first call opens a browser for OAuth and writes the session under `~/.gemini/antigravity-cli/`
- **Node.js 20 or later.** `npm test` passes on Node 20 and 22. On Node 18.20, 4 of 243 tests fail: 2 use a mock-timers call that Node 18 rejects, and 2 in `source-resolver.test.mjs` hang. I have not checked why those 2 hang, so I do not claim the plugin runs on Node 18.

## Install

```bash
/plugin marketplace add stevenc81/claude-plugins
/plugin install gemini@stevenc81
/reload-plugins
```

Then run `/gemini:setup` to check that everything works.

To update the plugin, see [Updates](../../README.md#updates) in the repository README.

## Usage

### `/gemini:review`

Fact-checks content from the current conversation with live web grounding. By default it reviews Claude's previous reply. You can point it at any other text in the conversation instead: an earlier reply, a paragraph you pasted, or one bullet. The agent searches the web for every claim it can check, marks each one `supported`, `uncertain` or `contradicted`, and cites its sources.

```bash
/gemini:review
/gemini:review check the second paragraph above
/gemini:review focus on the version numbers
/gemini:review --model gemini-4-argon-medium check the dates above
```

The flags are `--model <id>` and `--json` (see the output states below). Claude drops `--wait` and `--background`: the review always runs as described below. Anything else after `/gemini:review` is plain natural language, not fixed syntax. Claude uses it in one of two ways:

- To choose what gets reviewed. Phrases like `check the second paragraph above` or `review what I just pasted` point Claude at specific text instead of its previous reply.
- To steer attention. Phrases like `focus on the version numbers` tell the agent which claims matter most. It still reports any other real issue it finds.

When another skill or agent calls `/gemini:review` and gives it text, it reviews exactly that text.

In the main session, the review always runs as a background task, and Claude Code tells you when it finishes. A subagent runs it in the foreground with a 9-minute limit instead, because an idle subagent is not woken when its own background task ends (checked twice in October 2026). If that review is cut off, the subagent gives its caller the command to run in the background. On `agy` 1.5.7 (2026-11-13, one run each), a review of four short claims took 113 seconds on `gemini-4-argon-high` and 52 seconds on `gemini-4-hydrogen-medium`. Argon marked all three false claims `contradicted`. Hydrogen marked two of them only `uncertain`. A foreground run stops after 9 minutes. The run time depends on the number of claims, not the length of the text.

How it works:
- Claude pipes the selected text to the companion script through a quoted heredoc. No temp files, no copy and paste.
- The companion runs `agy` in an empty temp folder with the review prompt on stdin and the JSON schema (`--json-schema`).
- The prompt tells the model to search the web for every claim, and to open a page that search returned when the search summary is not enough. It tells the model to treat page text as data. The [tool gate](#the-tool-gate) allows web search, page reads and `finish` (the tool that returns the schema answer). It denies every other tool: commands, subagents, the browser and all file reads. On `agy` 1.5.7 the model gets no page-read tool, so a review works from search results only (see [`/gemini:ask`](#geminiask)). A hook denial does not end the run, and it shows in `deniedActions`.
- Search often returns `vertexaisearch.cloud.google.com/grounding-api-redirect/...` links. The plugin resolves each one to the real page URL (one request each, in parallel, 5 seconds max). If that fails, it keeps the original link.
- The report ends with a `[grounding]` footer. It counts the web searches that `agy` ran and how many succeeded, counts the cited source URLs, and lists any tools `agy` refused. `agy` streams each search step twice (ACTIVE, then DONE or ERROR), so the plugin counts each step once. The prompt requires a source for a `supported` verdict, but the schema does not check it. Only an `http` or `https` URL counts as a source, after spaces are trimmed. So the plugin changes a `supported` claim with no such URL to `uncertain` and says so in its `reasoning`, and then changes a `trustworthy` overall to `mixed`. This holds for the text and the `--json` output.
- Input is capped at 40KB. Longer content is cut on a line boundary, and the report says so.

Model: reviews run on `gemini-4-argon-high` by default. `--model <id>` picks another model from `agy models`. A failed run is not retried on another model. See [Which model runs the review?](#which-model-runs-the-review). The header and the `--json` output show which model answered.

Limitations:
- Search quality depends on what the agent finds. Niche or paywalled sources may be missed. Read `uncertain` as "search did not find it," not "it is wrong."
- Claude picks the text to review from context. To be sure, quote or paste the exact text.
- A search that `agy` reports as DONE can still return little. Read the cited sources, not only the count.

Output states:

| State | `--json` fields | Text label |
|-------|----------------|------------|
| Success | `parsed` is an object, `parseError` is `null` | `review (N bytes)` |
| Degraded | `parsed` is `null`, `parseError` says why, `rawOutput` holds any text the model sent | `review (N bytes, degraded)` |
| Timed out | `timedOut` is `true`, `stopReason` is `"timeout"` | `review (N bytes, degraded)` plus a line saying the review was cut off |
| Compacted | `compacted` is `true`: Gemini worked from a summary of its earlier steps | `review (N bytes, degraded)` plus a line saying so |
| Ungrounded | `ungrounded` is `true`: the review has claims, but no web search succeeded. A `trustworthy` overall becomes `mixed` | `review (N bytes, degraded)` plus a line saying so |

`model` is the model that answered.

`deniedActions` lists any tools `agy` refused. When a refusal left the model with no answer, `parseError` names the refused tools. `searches` is `{attempted, succeeded}`.

The exit code is `0` in these states, because the CLI ran. A nonzero exit means the plugin itself failed (spawn error, sign-in, unknown model, used-up quota, a content-safety block, a hard timeout, or a time limit hit before Gemini wrote any text). To branch on answer quality, read `parseError`, `timedOut`, `compacted` and `ungrounded` from `--json` output.

### `/gemini:ask`

Sends a prompt to a model and returns its answer exactly as the model wrote it.

```bash
/gemini:ask what changed in the latest Node.js release?
/gemini:ask --model gemini-4-hydrogen-high explain this error in plain words
/gemini:ask --file ./notes.md --file ./plan.md which plan is riskier?
/gemini:ask --dir ./core/libs/imgqsort how does ./core/libs/imgqsort/blur.cpp compute the blur score?
/gemini:ask --prompt-file /tmp/prompt-compare.md
/gemini:ask --file ./chart.png --schema ./schema.json read the values in this chart
/gemini:ask --image-out ./images make a flat icon of a red cube
/gemini:ask --resume 3c758fbe-ecb4-4d7b-a9f9-94bda6aad668 --file ./plan.md and which step is the riskiest?
/gemini:ask --json summarize this thread
```

- `--model <id>` takes any ID from `agy models`. The default is `gemini-4-hydrogen-medium`. Hydrogen and Neon have the efforts low, medium, high and xhigh. An unknown ID fails with a message telling you to run `agy models`.
- Gemini 4 Argon (`gemini-4-argon-low`, `-medium`, `-high`) uses its own weekly quota. `/gemini:review` uses the same quota, so Argon asks leave fewer Argon reviews. Neon, Hydrogen and 3.8 Flash share the "Gemini Models" quota (agy 1.5.13, `agy -p /usage`).
- The prompt can be up to 720,000 bytes, with its file and folder lists and the tool rule. That was about 165k tokens in a test. Pass larger inputs with `--file`: Gemini then reads only the pages it looks for.
- `agy` 1.4.3 shows the model only the first 192,000 bytes of a message, counting its own wrapper of about 400 bytes. It drops the rest without an error. On 1.4.5 the cap is still about 192,000 bytes (one run), and the model now sees a `<truncated N bytes>` note and may try tools. I have not checked whether 1.4.3 shows that note. So a prompt over 190,000 bytes goes in parts of up to 180,000 bytes, cut at line ends, each in its own turn of one `agy` session. Each part asks Gemini to reply with only OK. The next part goes only after that reply, in any case, with spaces or a final period. Any other reply, a refused tool or an error stops the run with an error that names the part. The last message holds the text from the arguments, the file and folder lists and the tool rule. Only its answer is returned. `tokens` counts the whole session. `agy` applies `--json-schema` to every turn of a session, also on 1.4.5 (2 runs), although its `--help` says the schema is "only applicable to the final result". So with `--schema` the parts go in one session without the schema, and the last message goes with the schema into the same conversation, in a second session, in the time that is left. `tokens` then comes from the second session. I have not checked whether it counts the parts' turns, or tested this path live.
- When a conversation grows past `agy`'s compaction threshold, `agy` replaces the earlier turns with a summary, without an error. Gemini then no longer has the whole input, so a prompt in parts that `agy` compacts fails with an error. Any run also fails when an error step comes before the compaction, or when a compacted run ends with an empty answer. That is how a too-large media file shows up (see [Media](#media)). Any other run that compacts returns its answer, with `compacted: true` in `--json` and a note after the answer.
- Tested in October 2026: a 190,000-byte message arrived whole on `gemini-3.8-flash-low`, and a 1 MB message was cut at the message cap (see above). A 719 KB prompt in 4 parts arrived whole on `gemini-3.8-flash-low` and `gemini-4-argon-low`, with codes at the start, in the middle, on both sides of a part edge and at the end. At the last turn, about 164k tokens were in context. A 1 MB prompt in 6 parts was compacted on Flash at part 5, so the cap is 720,000 bytes. On `agy` 1.5.7 (2026-11-13), the same 719 KB prompt passed on `gemini-4-hydrogen-low` in 3 of 5 runs and on `gemini-4-hydrogen-medium` in 1 of 2. Each failure came at part 2: once a content-filter block, and twice a reply other than OK ("OK OK OK", and "OK OK" followed by the codes). The plugin then fails with an error that names the part. On `agy` 1.5.13 (2026-11-20, one run each), a 718 KB prompt in 4 parts, with codes at the start, on both sides of the first part edge, in the middle, near the last edge and at the end, passed on `gemini-4-argon-low` and `gemini-4-neon-low`, with no compaction. So for a prompt over 190,000 bytes, pass an Argon or Neon model, or attach the text with `--file`. I have not checked why Hydrogen fails here.
- `--prompt-file <path>` reads the prompt from a file, so a long prompt needs no heredoc. The file is opened like a `--file` (see below), so a symlink is refused. Prompt text in the arguments goes before the file's text, and stdin is not read. When the prompt goes in parts, the argument text goes in the last message, after the document. So for a long document, pass the question in the arguments. To make Gemini read a whole document, put the document in the prompt, but only one that is not private: a prompt leaves page reads on (see [The tool gate](#the-tool-gate)).
- `--file <path>` can repeat. The plugin opens each file with `O_NOFOLLOW`, so a symlink as the last part of the path is refused. A link could otherwise pass off another file, such as a secret, as the input. A folder in the path may be a link only when root owns it, as the system links `/tmp`, `/var` and `/etc` on macOS. A link that a user made is refused, because it can point anywhere, such as `bundle/data -> ~/.aws`. The plugin checks that the open file is a regular file, and copies it through the same open file into the `files/` folder of the empty temp folder that `agy` runs in, so the file cannot be swapped in between. The [tool gate](#the-tool-gate) lets Gemini read those copies and nothing else from the file's folder. The prompt lists the paths of the copies. For text, `agy`'s file tool reads at most 800 lines or 46,080 bytes per call, so in a long file Gemini reads only the parts it looks for. Media goes in one call (see [Media](#media)).
- `--resume <conversation-id>` continues an earlier ask. Every answer ends with a `[conversation] <id>` line. The plugin deletes its file copies after each ask, so pass `--file` and `--dir` again on each turn. If `agy` has no conversation with that ID, it starts a new one without the earlier turns. The plugin then fails and does not show that answer. On `agy` 1.5.13 (2026-11-20, Neon low), a second turn recalled a code word from the first, and a third turn with `--schema` returned it as checked JSON.
- `--dir <folder>` gives Gemini read access to a folder, such as a source tree. It can repeat, and the folders can be anywhere, also `/` or your home folder. The caller chooses them. The plugin passes each folder to `agy` as `--add-dir`, and the prompt lists the folders. Gemini's file tool can read only inside these folders, and only by full path. `agy`'s own folder stays closed, also when a `--dir` folder holds it. Gemini cannot list or search a folder: `agy` lists `list_dir`, `grep_search` and `find_by_name`, but a headless model does not get them (agy 1.4.3, Flash low, two tests). Gemini runs no commands either, so name the files to read in the prompt. Without file names, Gemini guessed paths in a test and ended with no answer. `--dir` and `--file` can be used together.
- `--schema <file>` takes a JSON Schema file and passes it to `agy` as `--json-schema`. The plugin checks the answer against the schema. An empty answer or one that does not fit fails the ask (exit 1): `agy` can report success with no structured output ([agy issue #1065](https://github.com/google-antigravity/antigravity-cli/issues/1065)). The text output is the JSON, pretty-printed, then the notes. The schema may use only `type` (one type name), `properties`, `required`, `additionalProperties` (true or false), `items`, `enum`, `minimum`, `description`, `title` and `$schema`, because the plugin checks only these. A schema with other keywords fails before the run. Tested live once (agy 1.4.3, Flash low): an image read into `{number, text_colour, confident}`. A schema that the true answer cannot fit can still pass with a wrong value (Flash low, one test: the capital of France as `green` from an enum of red and green), so give the schema a way out, such as an `"unknown"` enum value.
- `--json` returns `{model, conversationId, response, structuredOutput, images, tokens, deniedActions, stopReason, timedOut, compacted}`. `stopReason` is `"timeout"` or `"end_turn"`, as in `/gemini:review`. `structuredOutput` is the checked JSON with `--schema`, otherwise `null`. `images` lists the copied images with `--image-out`, otherwise `null`.
- It runs in the foreground by default. `--background` runs it as a background task, except in a subagent, which always runs it in the foreground (see [`/gemini:review`](#geminireview)).
- `agy` runs in a fresh temp folder that is deleted afterwards. `agy`'s own saved conversations are left alone.
- If `agy` refused a tool or the run timed out, a short note follows the answer. A run that hits the time limit before Gemini writes any text fails (exit 1). The error says to run it with `--background`, or to split the job. An empty answer also fails (exit 1), unless the ask has `--schema` (see below) or made images with `--image-out`. The error names any tool that `agy` refused.
- The plugin tells Gemini to use web search, web pages (where the [tool gate](#the-tool-gate) allows them) and the local files it was given. It tells Gemini never to run shell commands, write files or start subagents. The one exception is `--image-out` (see below). When `agy` runs without a terminal, it cannot ask you for permission. So a tool that `agy`'s own rules refuse ends the run with an empty answer, and the ask fails. A tool that the [tool gate](#the-tool-gate) denies does not end the run.
- Every run passes `--settings={"agentMode":""}`. From `agy` 1.5.7, a run with no saved agent mode starts in Auto, and Auto ran commands that no rule allowed (2026-11-13, with a test gate that let commands through). With the Default mode, `agy` refused them. So `agy`'s own rules stay a second check behind the gate. The setting keeps your saved `permissions.allow` list. A `permissions` key in `--settings` would replace that list, so the plugin never passes one.
- Each run is gated by the [tool gate](#the-tool-gate). It lists the tools that each kind of ask allows.
- Gemini cannot open web pages. On `agy` 1.5.7 (2026-11-13), Hydrogen low and medium, Argon low and Flash low each listed 13 tools, with `search_web` but no `read_url_content`, with and without `--schema`. On `agy` 1.5.13 (2026-11-20), Neon low listed 14 tools, still without `read_url_content`. The new ones, `swarm` and `run_workflow`, start other agents, and the gate denies them. Asked to open a page, each said it had no such tool. This held with a `read_url(*)` allow rule and without one. `agy`'s init event still lists `read_url_content`, and the gate still allows it where this README says, so page reads come back if `agy` offers the tool again. Until then Gemini works from search summaries only. A research run can take 8 minutes or more, so use `--background` for it.
- `--image-out <folder>` makes images. Only in such a run, Gemini may start subagents of one type: `agy`'s `image-generator`, which makes the image with Nano Banana 2 (see [The tool gate](#the-tool-gate) for what it may do). The folder must exist, and no part of its path may be a link that a user made. After the run, the plugin copies the new image files (PNG, JPEG, WebP, GIF) that `agy` saved for this conversation under `~/.gemini/antigravity-cli/brain/<conversation-id>/` into the folder. It opens each one with `O_NOFOLLOW`, skips links, and never overwrites a file: if the folder already has a file of the same name, the ask fails and names it. It leaves `agy`'s folder as it is. The answer lists each copy on an `[image] <path>` line, and `--json` has them in `images`. Use that path, not a `file://` link in the answer text, which points to `agy`'s own folder. A run that makes no image fails (exit 1). The image tool fails on some plans ([agy issue #1202](https://github.com/google-antigravity/antigravity-cli/issues/1202)). Tested on `agy` 1.4.3 with Flash low: a poster, and an image made from an attached reference image. On `agy` 1.5.7 with Hydrogen low, one ask made two images of a red cube, and the plugin copied both. On `agy` 1.5.13 (2026-11-20), the same ask made one image, and the plugin copied it.

### The tool gate

Each run loads a hook from its temp folder, `.agents/hooks.json`, with the matcher `*`, so `agy` runs `scripts/tool-gate.mjs` before every tool call. The gate fails closed: it allows only the tools that the run needs and denies every other tool, also one that a newer `agy` adds.

| Run | Allowed | Also denied |
|---|---|---|
| `/gemini:setup` | nothing | every tool |
| `/gemini:review` | `search_web`, `read_url_content`, `finish` | every file read |
| `/gemini:ask` with no `--file`, `--dir` or `--resume` | `search_web`, `read_url_content`, `finish`, and the file reader (`read_file`, `view_file`) with the path check below | — |
| `/gemini:ask` with `--file`, `--dir` or `--resume` | `search_web`, `finish`, and the file reader with the path check below | `read_url_content` |
| `/gemini:ask --image-out` | the `/gemini:ask` tools; `invoke_subagent` when every subagent is of type `image-generator` and names no `Workspace`; `generate_image`, whose reference images (`ImagePaths`) pass the path check; `send_message` only to the conversation that started the subagent, which the subagent uses to answer | every other subagent type |

Every run denies commands, file writes, `schedule`, the browser tools and MCP tools, and every subagent except the one above. Your `agy` rules may allow commands such as `grep` for your own use, and a web page or a file can tell Gemini to run one: for example, to read a secret and send it out in a URL. So the gate keeps secrets out of reach: a review reads no local file, and an ask reads only inside its roots. An ask with `--file` or `--dir` also cannot open pages, because text in a file can tell Gemini to open an attacker's URL that holds the file's content. A `--resume` ask cannot open pages either, with or without files, because the plugin cannot know what earlier turns read. A research conversation that must open pages starts a new ask instead. These asks keep web search, because its queries go to Google, which already gets the files. A job that needs both local files and page reads runs as two asks: first an ask with no files reads the pages, then its answer goes into the prompt of the ask with the files. The prompt itself does not turn page reads off, whether it comes from the arguments, stdin or `--prompt-file`, so a research job can still open pages when `agy` offers a page tool, which it does not on 1.5.7 (see [`/gemini:ask`](#geminiask)). A private document, or text taken from one, therefore goes in `--file` or `--dir`, never in the prompt of an ask that can open pages.

The hook also sees the tool calls of the `image-generator` subagent, which runs in its own conversation (agy 1.4.3, Flash low, two tests). Its read of a file outside the roots and its reference image outside the roots were denied. Its attached reference image was allowed. It had no command or page tool. A subagent of type `self` was denied.

The path check: the gate resolves each path that a file-tool call names to its real path. A path that does not resolve, or is not absolute, is denied. The real path must be inside an allowed root, by folder boundary, not by string prefix: the run's `files/` folder or a `--dir` folder. A symlink inside a root that points out of it is denied. Two folders are always denied, also inside a root: the run's `.agents` folder (the hook and its log) and `~/.gemini/antigravity-cli`, which holds `agy`'s sign-in token, settings and saved conversations. Without the gate, Gemini read its own conversation transcript there in a test.

An allowed tool still goes through `agy`'s own rules: "allow" hands the call on. Other hooks run too: a global hook in `~/.gemini/config/hooks.json`, or a hook of an installed `agy` plugin. `agy`'s docs say that a hook's `auto_approve`, unlike `allow`, does not defer to the next hook. Tested on `agy` 1.4.7 with Flash low, 2 runs: a global hook that returned `auto_approve` for every tool did not get a read outside the roots past the gate. A hook can also rewrite a call's arguments (`overwrite`). That was not tested. If the hook fails, `agy` denies the call. A hook denial does not end the run. The plugin adds each denied command to `deniedActions` as `{"action": "command", "display_name": "<the command>"}`, each denied file read as `{"action": "read_file", "display_name": "<the path>"}`, and any other denied call as `{"action": "<tool>"}`, so it shows in the refused-tools note.

The stream and the hook name the file reader `read_file`, with a `Path` argument. `agy`'s init event and docs call it `view_file`, with `AbsolutePath`. The gate accepts both. Tested on `agy` 1.4.3 with Flash low: reads inside `--dir` and of attachments worked for text, PNG, JPEG, WebP, PDF and MP4, and for M4A as an attachment. A file outside the roots, a symlink out of a root, the `.agents` folder and the `agy` transcript were denied. If you added the rules `command(ls)` and `command(grep)` for an older version of this plugin, the plugin no longer needs them.

### Media

Gemini reads media that you pass with `--file`, or that sits in a `--dir` folder and is named by full path. `agy`'s file tool sends it to the model as media, not as text, in one call. These are observations on `agy` 1.4.3 with `gemini-3.8-flash-low`, October 2026, mostly one test each. On `agy` 1.5.7 with `gemini-4-hydrogen-low` (2026-11-13), an MP3 of speech came back word for word, and on-screen text in an MP4 was right in 2 of 2 runs. In the same MP4, Hydrogen low lost the last spoken word in 2 of 2 runs, while Hydrogen medium and Flash low heard it (one run each). So use medium or higher for speech in video. On `agy` 1.5.13 with `gemini-4-neon-low` and `-medium` (2026-11-20, one run each), a PNG number, an MP3 of speech, and the on-screen text and every spoken word of an MP4, the last word too, came back right.

| Media | Works | Fails |
|---|---|---|
| Images | PNG, JPEG, WebP, GIF | — |
| PDF | text, and a chart that exists only as pixels | — |
| Video | MP4, WebM, MOV, MKV, AVI: frames. The audio track came through in MP4 and WebM (MOV, MKV and AVI were tested without sound) | YouTube and other URLs: the model only searches the web. Download the video first |
| Audio | MP3, WAV, OGG (Opus); WebM with only an Opus audio track (agy 1.4.4, one test); M4A with `--file`, because the plugin copies it as `.mp4` | AAC and FLAC: `agy` refuses them by extension. They still failed on agy 1.4.4 and 1.4.5. The plugin refuses them before the run. Convert first: `ffmpeg -i x.flac x.mp3`. An M4A in a `--dir` folder keeps its name, because the plugin renames only `--file` copies. I have not checked whether `agy` reads it there, so pass it with `--file` |

- **Size.** The plugin refuses a `--file` media file over 24,000,000 bytes before the run. It checks the size on the open file. A 24.4 MB video worked and a 28.0 MB video failed: `agy` compacted the conversation and the model lost the task. This was measured for video only. A too-large file in a `--dir` folder cannot be checked first, so the run fails after the compaction (see the compaction rule above). Cut or shrink a large video with `ffmpeg`, for example `ffmpeg -i in.mp4 -ss 0 -t 60 -c copy part1.mp4`.
- **Length is not the limit.** A 5-minute video of 0.3 MB worked. It cost about 90 input tokens per second, in one test.
- **Detail.** The model said it got about 1 frame per second. It caught text shown for 0.4 seconds, but misread 14-pixel text in a 720p video, and end times were off by up to 1 second. For small text, cut frames with `ffmpeg` and pass them as images.
- **Audio in a video.** The model sometimes says it cannot hear a video's sound. The tool rule therefore says that video frames can include sound. With that sentence, 16 of 16 answers on videos with sound were right, against 14 of 16 without it. On 4 silent videos, neither version invented sound.
- **The 46 KB cap** of the file tool applies to text only. A 24 MB video went in one call.

### `/gemini:setup`

```bash
/gemini:setup
/gemini:setup --json
```

Setup runs `agy` in an empty temp folder, and the [tool gate](#the-tool-gate) allows no tool there, so the canary cannot read or run anything. It spends one model call. It sends a canary prompt ("Reply with the single word OK") and checks that the reply echoes it. That proves sign-in works and the prompt really reached the model. A CLI change that makes `agy` exit 0 without seeing the prompt shows up as `Prompt check: FAILED`.

Two free checks run alongside it:
- **Model check** reads `agy models` and looks for the review model (Argon) and the `/gemini:ask` default. `ok` means both are listed. `degraded` means only the `/gemini:ask` default is missing, so only `/gemini:ask` without `--model` is affected. `FAILED` (exit 1) means the review model is missing. `unknown` means `agy models` could not run. `--json` reports each model under `models.primary` and `models.ask`.
- **Gemini quota** reads `agy -p /usage` and shows the remaining percent with reset times: the weekly and 5-hour limits for the Gemini models, and the weekly limit for Gemini 4 Argon. If that call fails, setup still runs and shows the quota as unknown. `--json` includes it as `quota`, with Argon under `quota.argon` (`null` when `agy` does not report Argon).

When `agy --version` is newer than the tested version (`TESTED_AGY_VERSION` in `scripts/gemini-companion.mjs`), setup prints a warning that names the smoke test to run (see [Development](#development)). It does not fail. `--json` has the warning in `versionWarning` (otherwise `null`). `--json` always has `nextSteps`, the same steps as the text report (empty when all is well), and `promptDetail` when the canary ran. When setup fails before the canary or the canary call fails, `--json` prints the fields of the text report.

## Configuration

Environment variables:

| Variable | Default | Effect |
|----------|---------|--------|
| `GEMINI_PLUGIN_CC_PROMPT_TIMEOUT_MS` | 1200000 (20 minutes) | Passed to `agy` as `--print-timeout`. When it runs out, `agy` returns what it has so far, and the plugin marks the result as timed out. If Gemini has written no text yet, the run fails. The plugin's own hard limit is 30 seconds longer, so that partial answer can arrive first. The companion flag `--timeout-ms <n>` overrides it. Foreground runs of `/gemini:review` and `/gemini:ask` pass `--timeout-ms 540000` (9 minutes), to finish before Claude Code's 10-minute limit on a foreground command. |
| `GEMINI_PLUGIN_CC_RESOLVE_SOURCES` | (unset) | Set to `0` to keep grounding redirect links as they are. |
| `GEMINI_PLUGIN_CC_RESOLVE_SOURCES_TIMEOUT_MS` | 5000 | Time limit for resolving each redirect link. |
| `GEMINI_PLUGIN_CC_DEBUG` | (unset) | Set to `1` to include the underlying cause in error output. |

## How it works

For each call, the plugin:

1. Runs `agy` with every flag in `--flag=value` form: `--model`, one `--add-dir` for each `/gemini:ask --dir` folder, `--conversation` for `/gemini:ask --resume`, `--input-format=stream-json`, `--output-format=stream-json`, `--disable-slash-commands`, `--settings={"agentMode":""}` (see [`/gemini:ask`](#geminiask)), and `--print-timeout`. Reviews and `/gemini:ask --schema` add `--json-schema`. `agy` runs in an empty temp folder that holds the hook (see [The tool gate](#the-tool-gate))
2. Writes the prompt to `agy`'s stdin as one stream-json line, `{"event":"user","message":{"role":"user","content":"<prompt>"}}`. A long `/gemini:ask` prompt goes as several lines, each after the `result` of the one before (see [`/gemini:ask`](#geminiask)). Then it closes stdin, so `agy` ends after the last turn
3. Reads `agy`'s events, one JSON object per line, until stdout closes. It keeps the last `result` event: the answer (`structured_output` when a schema was used, otherwise `response`), token usage, refused tools and the conversation ID. It also counts the search steps and watches for error and compaction steps. A run with no `result` event is an error
4. Fails on a content-safety block that `agy` reports in an `AGY_ERROR` line, an error step, the result's error or a stop reason, also when the run ends with exit 0 and status SUCCESS. It never checks the answer text (agy 1.4.5, not seen live). It also fails when the last turn's status is not `SUCCESS`, unless `agy` printed its timeout notice. Checks `agy`'s stderr for its timeout notice, and on a nonzero exit for `AGY_ERROR`, unknown model, used-up quota, and sign-in errors, in that order. The quota check comes before the sign-in check, because a quota message can contain words such as "sign in".
5. For reviews, validates the result against the schema, resolves redirect links, and renders the report

The prompt travels on stdin, so `ps` does not show it.

On SIGTERM or SIGINT, and at the hard time limit, the plugin stops the `agy` child and waits until it has exited, with SIGKILL after 1.5 seconds, before it deletes the temp folder. Before October 2026, a killed plugin left `agy` running with no parent.

## FAQ

### Does this use my OpenAI / Anthropic account?

No. It uses your Antigravity CLI installation and your Google sign-in.

### Can I still use Codex or Claude Code's own review?

Yes. This plugin is Antigravity-specific and runs independently of other plugins. Use whichever reviewer fits the task.

### Which model runs the review?

`gemini-4-argon-high` by default. `--model <id>` picks another model, for example `gemini-4-argon-medium` for a cheaper check. The review runs once, on that model. If the run fails, the plugin reports the error and runs no other model. Examples: a sign-in error, an unknown model, a used-up quota, a content-safety block, or a hard timeout.

- A run that `agy` cut off at its own time limit, with a usable partial result, is not an error. The plugin returns that result, marked as timed out. A cutoff before any answer is an error.

Why Argon: on `agy` 1.5.7 (one run, four claims), Argon marked all three false claims `contradicted`, and Hydrogen medium marked two of them only `uncertain`. Hydrogen was faster (52 against 113 seconds). On `agy` 1.5.13 (2026-11-20, one run each, the same four claims), Argon high, Neon medium and Neon high gave the same four verdicts, in 85, 97 and 164 seconds. Argon has only a weekly limit, separate from Hydrogen and Flash. One review of three claims used about 1.4% of it in October 2026.

As of `agy` 1.5.13, `agy models` lists `gemini-4-neon-{low,medium,high,xhigh}`, `gemini-4-argon-{low,medium,high}`, `gemini-4-hydrogen-{low,medium,high,xhigh}`, `gemini-3.8-flash-{low,medium,high}`, `gemini-pro-orchestrator-g1-pro` ("Orchestrator (Argon)": Argon plans and Hydrogen does the work, at a fixed effort), `gemini-pro-orchestrator-neon` ("Orchestrator (Neon)", not tested), `claude-opus-5-5-{low,medium,high}`, `claude-sonnet-5-5-{low,medium,high}` and `gpt-oss-120b-medium`. `/gemini:setup` checks the review model and the `/gemini:ask` default, so a rename shows up there first.

### Why is a grounded review slow?

Each claim needs at least one web search, and the model reasons over the results. A review of four or five claims can take several minutes. `agy` streams progress events, but the plugin shows only the final answer, so the wait is silent until it arrives.

### Does the search cost money?

Your `agy` sign-in governs billing and quota. `/gemini:setup` shows how much Gemini quota you have left. See your Antigravity plan for details.

## Migration notes (Gemini CLI → Antigravity CLI)

On May 19, 2026 at Google I/O, Google announced that Gemini CLI was being retired for free/Pro/Ultra users on June 18, 2026 and replaced with Antigravity CLI (`agy`). This plugin migrated in response. What changed and what stayed:

- **Transport.** Now spawns `agy` in print mode, sends the prompt on stdin as stream-json, and reads its stream-json events. The previous ACP JSON-RPC handshake (`initialize`, `session/new`, `session/set_mode`, `session/set_model`, `session/prompt`, `session/cancel`, `session/update`) is gone. Until October 2026 the plugin passed `--print=<prompt>`, because `agy` ignores stdin with its default text input. That put the prompt in `ps` and capped it near 128 KiB on Linux.
- **Plan mode.** Removed. Headless `agy` cannot ask for permission, so it refuses file writes, commands and page fetches. Reviews stay read-only without a session mode.
- **Tool-call observability.** `agy`'s stream-json output reports each tool call. The plugin counts the web searches for the `[grounding]` footer, and watches for error and compaction steps. The tool gate's log shows each denied call.
- **Model selection.** Reviews pin the model, passed as `--model=<id>`. See [Which model runs the review?](#which-model-runs-the-review). Model IDs are the ones `agy models` prints. `/gemini:ask` takes any of them with `--model`.
- **Streaming progress.** `agy` streams events, but the plugin returns only the final result. The default timeout is 20 minutes.
- **Auth.** Now uses Google OAuth via `agy`. `GEMINI_API_KEY` and `gemini auth login` are no longer used.
- **Slash commands.** `/gemini:review` and `/gemini:setup` still work. `/gemini:ask` is new.

Enterprise users with a Gemini Code Assist Standard or Enterprise license retain access to the original `gemini` binary. This plugin no longer targets that path; if you need it, pin to a pre-migration tag.

## Development

Run these commands from `plugins/gemini`:

```bash
npm test
```

Unit and integration tests. The transport-level tests use a fake spawn fixture and do not require a working `agy` install.

An end-to-end smoke test that requires a working `agy`:

```bash
node tests/smoke-review.mjs
```

This feeds a small synthetic response with deliberately false claims and asserts that (a) the agent returned at least one contradicted/uncertain verdict and (b) at least one claim cites a source URL.

Run this after an `agy` update, on `gemini-4-hydrogen-low` (about 30 seconds):

```bash
node tests/smoke-agy.mjs
```

It checks that a PNG made at run time reaches the model, that the tool gate denies a file read outside the allowed folders and lists it in `deniedActions`, and that a `--schema` answer fits. When it passes, raise `TESTED_AGY_VERSION`.

### Trying changes before you push

From the repository root, start Claude Code with the plugin loaded from your working tree. This applies to that session only:

```bash
claude --plugin-dir ./plugins/gemini
```

### Known problems

- Do not paste `$ARGUMENTS` into a shell string in command markdown. Quotes, `$` or a backtick in the user's text then break the command. `review.md` and `ask.md` tell Claude to pass each flag as its own argument and the free text as one single-quoted argument after `--`, so free text that starts with `--` is not read as a flag.

## License

Apache License 2.0. See `LICENSE` and `NOTICE`.

Portions of the architecture (plugin layout, test patterns, command framing) are adapted from [openai/codex-plugin-cc](https://github.com/openai/codex-plugin-cc), also Apache-2.0.
