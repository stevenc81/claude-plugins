# antigravity plugin: design and build plan

Status: approved by the user on 2026-11-23, version 6. Version 5 cut the design to `antigravity exec`, and parts P1 to P3 are built. Version 6 follows Codex's permission model: the gate allows every `agy` tool by default (section 6), and a third mode, `danger-full-access`, has no sandbox (section 5). In the two sandbox modes, reads stay limited to the roots. Part P4 builds version 6. This file is for the engineer who builds the plugin.

Purpose: the plugin lets the orchestrate plugin's conduct skill run Gemini teammate jobs in the same way as Codex jobs, with commands in a sandbox. This design changes nothing in `plugins/orchestrate` or `plugins/gemini`. Section 2 only describes what conduct could change, and the user decides.

## 0. Sources and terms

Every claim about `agy` or Codex names its source, or says "not checked".

| Key | Source |
|---|---|
| J1 | Parity report: `<scratchpad>/orchestrate/j1/report.md` (tables A to D, notes N1 to N5) |
| J2 | Live sandbox tests on `agy` 1.5.14: `<scratchpad>/orchestrate/j2/findings.md` and its run logs |
| J3 | Checks made for this design on 2026-11-22, one run each, macOS 27.2: `sandbox-exec` run directly, `ps`, `command -v`, the value of one variable in Bash, and the text in the `agy` binary. No `agy` conversation was run |
| J4 | Independent critique of version 3 (`<scratchpad>/orchestrate/j4-2/out.md`), with the conductor's verdicts (`<scratchpad>/orchestrate/j5/critique-verdicts.md`) |
| J5 | Live tests of cases A1 to A7 on `agy` 1.5.14, one run per case: `<scratchpad>/orchestrate/j5/findings.md`, with the test gate `j5/hook.mjs` |
| J7 | Live tests of cases A19 and A20 on `agy` 1.5.14, 2026-11-22, one run per case, with the wrapper and profile of this design: `<scratchpad>/orchestrate/j7/` (`a19.*`, `a20.*`, test gate `hook.mjs`). Also one run each: Node `realpathSync` and `realpathSync.native` on `~/.GEMINI`, a read through `/System/Volumes/Data/Users` under the profile, and the text in the `agy` binary for global config paths |
| J8 | The builder's measurements during the build, 2026-11-22: unit tests, the sandbox probe and 3 smoke runs through `agy` (report in the conductor's session) |
| J9 | Code review: Gemini 4 Neon of the CLI and runner (`<scratchpad>/orchestrate/j9-2b/out.md`), Codex gpt-6.2-astra of the gate, sandbox and policy (`<scratchpad>/orchestrate/j9-3/out.md`) |
| J10 | Acceptance runs and follow-up checks by the conductor, 2026-11-22: `<scratchpad>/orchestrate/j10/` |
| J11 | Fixes and checks by the builder, and a hard-link test by the conductor, 2026-11-23 |
| J12 | Case A21 after install, 2026-11-23, one run each: `command -v antigravity` in foreground Bash, background Bash (`<scratchpad>/orchestrate/j12-bg.txt`) and a teammate's Bash |
| J14 | Headless tool probes on `agy` 1.5.14, `gemini-4-neon-low`, 2026-11-23, one run each, with a test gate that allowed every tool except `run_command`: `<scratchpad>/orchestrate/j14/findings.md` |
| J15 | Version 6 build and live tests, 2026-11-23, one run per case: the builder's 3 smoke runs, and `tests/live/acceptance.mjs` on `gemini-4-hydrogen-low` (all cases) and `gemini-4-neon-medium` (A8, A9, A10, A32): `<scratchpad>/orchestrate/live-test/` |
| CX | Codex plugin 1.0.6 source, `~/.claude/plugins/cache/openai-codex/codex/1.0.6` |
| GP | gemini plugin, working tree, `plugins/gemini` |
| CD | conduct skill, `plugins/orchestrate/skills/conduct/SKILL.md` |
| CC | Claude Code docs, plugins reference (code.claude.com/docs/en/plugins-reference, read 2026-11-22) |

`<scratchpad>` is `/private/tmp/claude-501/-Users-steven-repos-claude-plugins/299bb89a-f078-4eb9-a195-43cf07db7dd2/scratchpad`. Versions 4 and 5 of this file are at `<scratchpad>/orchestrate/design-v4.md` and `design-v5.md`.

"The sandbox modes" means `read-only` and `workspace-write`. `danger-full-access` has its own subsection in section 5. The other rules in sections 5 and 6 are for the sandbox modes.

| Term | Meaning |
|---|---|
| Project | The folder given with `-C` |
| Read root | A folder that a run may read |
| Write root | A folder that a run may read and write |
| Thread | One `agy` conversation. Its ID is the `thread_id` |
| Turn | One prompt and its answer in a thread |
| Run folder | The plugin's own folder for one thread. `agy` runs there |
| Gate | The plugin's `PreToolUse` hook for `agy` |
| `agyMcp` | `~/.gemini/antigravity-cli/mcp`: the folder where `agy` keeps a description of each MCP tool (J14) |
| Wrapper | The command line that the gate puts around each command: `sandbox-exec`, `env -i -C` and the trap line in the sandbox modes, and `env -C` and the trap line in `danger-full-access` (section 5) |
| `agy` folder | A folder named `.agents`, `.agent`, `_agents` or `_agent`: the four names of `agy`'s customization guide (J3: text in the `agy` binary; J4 3). The plugin matches these names with a regex with the `iu` flags: APFS treats `.agentſ` (U+017F) as `.agents`, and JavaScript `toLowerCase` does not fold it (J8) |

## 1. Decisions

| # | Decision | Reason |
|---|---|---|
| 1 | The plugin has one command, `antigravity exec`, in its `bin/` folder. Conduct writes `antigravity exec ...` where it writes `codex exec ...` | CC: files in `bin/` are on the Bash tool's `PATH`. Conduct uses `codex exec`, not the Codex plugin's commands (CD) |
| 2 | `agy` runs in a run folder that the plugin owns. The project comes in with `--add-dir`. The wrapper starts each command in the project (`env -C`, section 5) | Nothing is written into the project, and two jobs in one project cannot clash. J5 A2, A4, A5 |
| 3 | The plugin owns the sandbox: in the sandbox modes, the gate rewrites each `run_command` into a `sandbox-exec` wrapper. `agy --sandbox` is never used | J1 N2: `--sandbox` cannot be read-only or network-off, and the model can leave it |
| 4 | In the sandbox modes, reads are limited to the roots | One profile for trusted and untrusted jobs. The caller adds a read root with `--read-root` |
| 5 | Three modes, `read-only`, `workspace-write` and `danger-full-access`, as in Codex | The user chose Codex's model on 2026-11-23 |
| 6 | State lives in `~/.antigravity-companion` | CC: the Bash tool does not get `CLAUDE_PLUGIN_DATA`. J3: in this session it held the Codex plugin's folder |
| 7 | In `read-only` and `workspace-write`, `exec` refuses to run when it finds `agy` hooks, plugins, sidecars or MCP config in a root or its parents, or global hooks or sidecars, that could run outside the sandbox. Global MCP servers are allowed (risk 18). Section 5, rule 4 holds the full rule | J5 A1: `agy` ran the project's own `.agents/hooks.json` |
| 8 | The wrapper ends a command's leftover background processes when the command ends | Section 7, "Stop" |
| 9 | The profile also closes the clipboard, signals to other programs, app launch, user preferences and all but four Mach services (nine with network on) | J4 1. Under J2's profile, a command read the clipboard and signaled another program |
| 10 | In the sandbox modes, commands get a fixed, small environment (`env -i`) | J4 4: a deny list by name misses secrets such as `DATABASE_URL` |
| 11 | macOS only, in every mode | The sandbox is `sandbox-exec` |
| 12 | The gate allows every `agy` tool by default, as Codex allows its own tools. In the sandbox modes, it keeps three jobs: commands go into the sandbox, file writes stay in the write roots, file reads stay in the read roots. It denies only the short list in section 6, "Rules per tool" | The user chose Codex's model, with reads limited, on 2026-11-23. J14: images, subagents and MCP then work |

## 2. How conduct uses antigravity

### Recipes

One job. Codex (CD "How to call each vendor"):

```
ps -o pgid=,lstart= -p $$ > '<temp>/<job>/pgid'; tee '<temp>/<job>/prompt.md' <<'<end>' | codex exec --skip-git-repo-check --json -C '<project>' -s <sandbox> -m <model> -c model_reasoning_effort=<effort> -o '<temp>/<job>/out.md' - > '<temp>/<job>/out.jsonl'
```

antigravity: the same line with `antigravity` in place of `codex`.

```
ps -o pgid=,lstart= -p $$ > '<temp>/<job>/pgid'; tee '<temp>/<job>/prompt.md' <<'<end>' | antigravity exec --skip-git-repo-check --json -C '<project>' -s <sandbox> -m <model> -c model_reasoning_effort=<effort> -o '<temp>/<job>/out.md' - > '<temp>/<job>/out.jsonl'
```

A follow-up is the same as CD "Codex, a follow-up", with `antigravity` in place of `codex`:

```
tee '<temp>/<job>/prompt-<n>.md' <<'<end>' | antigravity exec <access> resume <thread_id> --skip-git-repo-check --json -m <model> -c model_reasoning_effort=<effort> -o '<temp>/<job>/out-<n>.md' - > '<temp>/<job>/out-<n>.jsonl'
```

The thread ID, the done check and the stop steps are the same as for Codex. Only these points differ:

| Point | Codex (CD) | antigravity |
|---|---|---|
| Model and effort | `-m gpt-...`, efforts low to ultra | `-m gemini-4-neon`, `gemini-4-argon` or `gemini-4-hydrogen`. Efforts low to xhigh (section 3, "Models") |
| Inputs outside the project | Nothing: Codex reads the whole disk | In the sandbox modes, `--read-root '<folder>'` for each folder. `-i '<file>'` for each file |
| Untrusted input, or `--search` | Replace `-s` with the permission profile, and run the `sandbox_mode` check first | Nothing extra: `-s read-only`, with `--read-root` for each input folder. Reads are limited in this mode. For a web-only job, `-C` is the job folder |
| `<access>` in a follow-up | `-C`, `-s`, the network key and `--add-dir` | The same, plus `--read-root` |
| JSON answer | `--output-schema`. The conductor checks the file | The same |
| Usage limit | Not checked how Codex reports it | Exit 3, and stderr starts with `agy has no quota left` |
| `agy` hooks or plugins (section 5, rule 4) | Does not apply | In the sandbox modes, exit 2 with the reason `hooks`. This is the twin of CD's safety stop for the `sandbox_mode` check |

### How conduct picks antigravity

Conduct has two Gemini routes. On macOS with this plugin installed, the route is exec, and every Gemini job runs through `antigravity exec`: fact checks with `--search`, and images as section 6 says. Elsewhere, the route is ask, through the gemini plugin. The rules are in CD, "How to call each vendor".

## 3. The exec CLI

`bin/antigravity` is the CLI itself: a Node script that starts with `#!/usr/bin/env node`. It has one subcommand, `exec`, and `--help`.

### Flags

| `codex exec` as CD uses it | `antigravity exec` | Notes |
|---|---|---|
| `-` or no prompt: read stdin | same. A prompt in the arguments exits 2 | The prompt goes to `agy` on stdin as one stream-json message (GP `agy-runner.mjs`). An empty prompt exits 2. If the prompt plus the run rules (section 6) is over 190,000 bytes, the call exits 2: `agy` shows the model only the first 192,000 bytes of a message (GP README, 1.4.3 and 1.4.5) |
| `--skip-git-repo-check` | accepted, no effect | `agy` runs in any folder (J1 B) |
| `--json` | same | See "Output" |
| `-C <dir>` | same. Default: the current folder | The project. A read root, and a write root with `workspace-write`. Commands start there in every mode |
| `-s read-only`, `workspace-write` or `danger-full-access` | same. Default `read-only` | Any other value exits 2. `danger-full-access`: section 5, "`danger-full-access`" |
| `--add-dir <dir>` | same, may repeat. Only with `workspace-write` or `danger-full-access`, else exit 2 | One more write root. `danger-full-access`: section 5 |
| none | `--read-root <dir>`, may repeat | One more read root. It is writable only when it lies inside a write root. `danger-full-access`: section 5 |
| `-c sandbox_workspace_write.network_access=true` | same key. `true` only with `workspace-write` or `danger-full-access`, else exit 2. `false` is the default | Commands get network. `danger-full-access`: section 5 |
| `-m <model>` | `-m <family>`. Default `gemini-4-neon` | See "Models" |
| `-c model_reasoning_effort=<e>` | same key. Default `high` | See "Models" |
| `-o <file>` | same | Deleted at the start of the turn. Written only on exit 0, with the final answer only |
| `--output-schema <file>` | same | Passed to `agy` as `--json-schema`. `-o` gets `agy`'s structured output. The CLI does not check it against the schema: the conductor does, as for Codex (CD "Results and retries" rule 1) |
| `-i <file>` | same, may repeat | Any file: image, PDF, video, audio or text. Copied into the run folder's `files/` with GP's rules (section 7) |
| `codex --search exec` | `antigravity --search exec` | Allows `search_web`, in every mode (section 6). `exec --search` exits 2, as with Codex |
| `exec <access> resume <thread_id>` | same | See "Follow-up" |
| any other flag or `-c` key | exits 2 | A dropped flag could drop a limit |

Grammar: `antigravity [--search] exec [flags] [resume <thread_id>] [flags] [-]`. The flags may come before and after `resume <thread_id>`, as in CD's follow-up line.

### Models

- The CLI passes `--model=<family>-<effort>` to `agy`, for example `gemini-4-neon-xhigh`. `agy` puts the effort in the model ID (J1 A).
- The CLI does not check the family or the effort. `agy` refuses an unknown ID with "is not recognized as a known model" (GP `UNKNOWN_MODEL_MARKER`). The CLI then exits 2 and says to run `agy models`. So `max`, `ultra`, a full ID in `-m`, and Argon with `xhigh` all exit 2.
- `--effort` is never passed to `agy`: with a Neon ID, `--effort=max` fails (conduct `evidence.md`, "Effort").

### Output

- With `--json`, stdout gets one JSON object per line:
  1. `{"type":"thread.started","thread_id":"<id>"}`, when the first `agy` event with a `conversation_id` arrives. With stream-json input, `init` is the first event and has it (J5 A5).
  2. Each `agy` event as `agy` wrote it (`init`, `step_update`, `result`). These lines have an `event` key and no `type` key. They show each tool step, so a live job can be told from a stuck one. The CLI passes only complete lines that parse as JSON objects. It keeps other lines with `agy`'s stderr.
  3. One last line, on every exit, also on exit 2: `{"type":"turn.completed","thread_id":"<id>"}` or `{"type":"turn.failed","thread_id":<id or null>,"error":{"reason":"<reason>","message":"<text>"}}`.
- Without `--json`, stdout gets only the final answer.
- stderr: on a failure, the CLI writes its own line first, then the last 20 lines of `agy`'s stderr. So on a usage limit, stderr starts with `agy has no quota left` (J4 19). On success, stderr is empty.

| Exit code | Meaning | `reason` |
|---|---|---|
| 0 | The turn ended with an answer, and `-o` holds it | none |
| 1 | The run failed | `agy_error` (also sign-in, compaction and content filter; the message says which), `empty` (no answer; the message names the calls that the gate denied), `timeout`, `internal` |
| 2 | The call is wrong, or a check refused it | `usage` (bad flag or value, unknown model, bad path, prompt too long, not macOS), `thread`, `hooks` |
| 3 | Usage limit | `usage_limit` |
| 130, 143 | Stopped by SIGINT or SIGTERM | `interrupted` |

- Exit 3 uses GP's quota test (`isQuotaAgyError` and `QUOTA_MARKER` in `agy-runner.mjs`). `agy` uses its exit code 3 for a time limit (J1 B) and for other `AGY_ERROR` lines (GP `agy-runner.mjs`). The CLI maps it in this order: the quota test gives exit 3; the stderr line `[agy] print timeout after` or a bare exit 3 gives exit 1 (`timeout`); another `AGY_ERROR` line gives exit 1 (`agy_error`). A partial answer at the time limit is exit 1 (`timeout`).
- A tool call that the gate denies does not fail the turn (section 6, "Deny before `agy` does").

### Follow-up

`antigravity exec <access> resume <thread_id> ...` runs one more turn.

1. The CLI checks that `<thread_id>` matches `^[A-Za-z0-9_-]+$`, and reads `threads/<thread_id>` to find the run folder (section 4). If either fails, it exits 2 (`thread`) before any `agy` call.
2. It writes the control files again from this call's flags (section 4). As with Codex, the caller passes the access flags again. Without `-s`, the turn is read-only. Without `-C`, the project is the current folder.
3. It runs `agy --conversation=<thread_id>` in the run folder. A follow-up must run in the same folder as the first turn: J2 found that a resumed conversation runs the hook of its original working folder first.
4. `agy` starts a new conversation without an error when it does not know the ID (GP README). So the CLI compares the ID in the first event with the one asked for, before it writes any line to stdout or any thread file. If they differ, it stops `agy` as at the time limit (section 7) and exits 2 (`thread`). The only stdout line is then `turn.failed`.
5. `-i` and `--output-schema` must be passed again, as with Codex (CD). At the start of each turn, the CLI empties `files/` and `control/gate.log`. `scratch/` is kept, so a follow-up finds the files of the turn before.

## 4. Run folder

```
~/.antigravity-companion/          state root (ANTIGRAVITY_COMPANION_HOME overrides it, for tests)
  runs/<run-id>/                   one per thread; agy's working folder
    .agents/hooks.json             the gate, matcher "*"
    control/policy.json            this turn's policy (section 6)
    control/profile.sb             this turn's sandbox profile (sandbox modes only)
    control/gate.log               one JSON line per denied call
    files/                         copies of the -i files
    scratch/                       HOME and TMPDIR of the commands (sandbox modes)
  threads/<conversation-id>        a text file that holds the run-id
```

- The control files: at the start of every turn, the CLI writes `hooks.json` and `policy.json`. In the sandbox modes it also writes `profile.sb`. In `danger-full-access` it deletes any `profile.sb` of an earlier turn. The plugin root changes on a plugin update (CC), so an old hook command would point at a deleted path.
- The hook command is `'<node>' '<plugin root>/scripts/tool-gate.mjs' '<run folder>/control/policy.json'`. `<node>` is the Node binary that runs the CLI. `agy` runs it with `sh -c` in the folder of `hooks.json` (J1 N4).
- One helper, `realPath()`, makes every real path: roots, the state root, the home folder, the plugin root, `<USERTMP>`, `agyMcp`, and the gate's read check. If `agyMcp` does not exist, the policy has no `agyMcp` key: no MCP tool is installed. It calls `fs.realpathSync.native`, which gives the letter case that is on disk. Node's plain `realpathSync` keeps the case as typed (J7: `~/.GEMINI` stayed `.GEMINI`). The native call keeps a `/System/Volumes/Data/...` spelling, so the helper cuts that prefix when the short path has the same device and inode (J9). A relative flag is joined to the cwd as text before the call, so `..` is resolved after any symlink, as macOS does (J9).
- Every path that goes into the profile or a `--settings` rule is checked first. The CLI exits 2 (`usage`) when a root, the state root, the home folder, `~/.gemini`, `<USERTMP>`, `<node>` or the plugin root has `"`, `\`, `(`, `)` or a control character (`\p{Cc}`, so also C1 controls such as U+0085) in its path (J4 9, J9). The profile then puts each path in `(subpath "<path>")` as is. Whether `agy` accepts `(` or `)` in a `write_file(...)` rule is not checked, so they are refused. These checks, and the `<USERTMP>` check in section 5, run in every mode, so all modes share one code path.
- In a shell command (the hook command and the wrapper), one helper puts each value in single quotes and writes each `'` inside it as `'\''`.
- The thread file is written when the first event gives the conversation ID.
- At the start of each call, the CLI deletes run folders whose `control/policy.json` is older than 30 days, with their thread files. A follow-up on a deleted thread exits 2. `agy`'s own saved conversations are left alone.
- The CLI does not stop two turns in one thread at the same time. Conduct never starts a follow-up before the turn before it has ended.

## 5. Sandbox

### The wrapper

In the sandbox modes, the gate rewrites every `run_command` call to:

```
/usr/bin/sandbox-exec -f '<run>/control/profile.sb' /usr/bin/env -i -C '<project>' 'PATH=...' 'HOME=<run>/scratch' 'TMPDIR=<run>/scratch' 'LANG=...' 'TERM=...' 'USER=...' 'LOGNAME=...' 'SHELL=/bin/bash' /bin/bash -c '<trap line>
<the model's CommandLine>'
```

- The gate returns `{"decision":"allow","overwrite":{"CommandLine":"<wrapper>","Cwd":"<project>","BypassSandbox":false}}`. `agy` checks its allow rules against the rewritten command, so the one rule `command(/usr/bin/sandbox-exec)` runs it with no prompt (J2; J5 A3).
- `env -i` gives the command only the variables shown (J4 4). The CLI writes their values into the policy: `PATH`, `LANG` and `TERM` from its own environment, and `USER` and `LOGNAME` from `os.userInfo()`. If `PATH` is not set, it is `/usr/bin:/bin:/usr/sbin:/sbin`. If `LANG` or `TERM` is not set, it is left out. J3: with this environment, `git`, `python3 -m venv`, `node` and `uv` ran, and a variable set outside was not visible.
- The quote helper of section 4 quotes each `NAME=value` and the whole `bash -c` text (the trap line, a newline, and the model's command). Unit tests put `'`, `"`, `$()`, backticks and newlines in the command and in the values.
- `env -C` starts the command in the project. The gate also sets `Cwd` to the project, but `agy` does not always apply it. J10: with the run folder under `$TMPDIR`, `pwd` printed the project (also J5 A2). With the state root in `~` or in `/private/tmp`, the command started in the run folder, which the profile hides, so `getcwd` failed. The cause is not known. With `env -i -C`, `pwd` printed the project, and the exit code came back (J10, `sandbox-exec` run directly). The model is shown no `Cwd` parameter and uses `cd`.
- `<trap line>` is `trap 'trap "" TERM; kill -TERM 0' EXIT`. What it does and its tests: section 7, "Stop", item 4.
- A second `sandbox-exec` inside the wrapper fails with "sandbox_apply: Operation not permitted" (J2 run A). So the model cannot swap the profile.

### The profile

The CLI writes the profile for each turn (section 4), with the roots as literal real paths. It starts from J2's tested profile. A rule that comes later wins (J3).

```
(version 1)
(allow default)
(deny network*)                                   ; network off
(deny file-write*)
(allow file-write* (literal "/dev/null") (literal "/dev/tty") (literal "/dev/dtracehelper")
  (regex #"^/dev/fd/") <each write root>)
(deny file-read-data file-read-xattr (subpath "/Users") (subpath "/Volumes") (subpath "/private/tmp")
  (subpath "/private/var/tmp") (subpath "<USERTMP>"))
(allow file-read* file-read-data file-read-xattr <each read root> <each write root>)
(deny file-read-data file-read-xattr file-write* (subpath "<state root>") (subpath "<home>/.gemini"))
(allow file-read* file-read-data file-read-xattr (subpath "<run>/files") (subpath "<run>/scratch"))
(allow file-write* (subpath "<run>/scratch"))
(deny file-write* (regex #"/(\.[Aa][Gg][Ee][Nn][Tt][Ss]?|_[Aa][Gg][Ee][Nn][Tt][Ss]?)(/|$)"))
(deny mach-lookup)
(allow mach-lookup (global-name "com.apple.system.opendirectoryd.libinfo")
  (global-name "com.apple.system.logger") (global-name "com.apple.logd")
  (global-name "com.apple.system.notification_center"))
(deny signal)
(allow signal (target same-sandbox))
(deny process-info* (target others))
(deny lsopen)
(deny appleevent-send)
(deny job-creation)

; with network on: leave out (deny network*), and add these lines at the end:
(allow mach-lookup (global-name "com.apple.dnssd.service")
  (global-name "com.apple.SystemConfiguration.configd")
  (global-name "com.apple.SystemConfiguration.DNSConfiguration")
  (global-name "com.apple.trustd.agent") (global-name "com.apple.TrustEvaluationAgent"))
(deny network-outbound (remote unix-socket))
(allow network-outbound (literal "/private/var/run/mDNSResponder"))
```

- `<each read root>` and `<each write root>` stand for one `(subpath "<path>")` per root.
- `<USERTMP>` is the parent of the real path of `getconf DARWIN_USER_TEMP_DIR`, not of `$TMPDIR`, which can be unset. If it is not under `/private/var/folders/`, the CLI exits 2. Every path is a real path.
- J7: the `/Users` deny also blocked a read through `/System/Volumes/Data/Users/...`.
- The read denies name `file-read-data`, not `file-read*`: with `file-read*`, `getcwd`, `git` and `venv` broke under `~/repos` (J2 lesson 1). The cost: `stat` and `listxattr` work outside the roots (section 11, risk 7). An allow rule for reads must name `file-read-data` too (J2 lesson 2).
- The `.agents` rule stops a job from adding an `agy` hook to a root. It covers every `agy` folder (section 0), in both letter cases, also `.agentſ` (J8). J3: a command could not write in such a folder, create one, rename a folder to or from that name, or make a symlink with that name. `my.agents.txt` and a folder `agents` stayed writable.
- Bare `mktemp` works and writes in `scratch`: with `(deny mach-lookup)`, `getconf DARWIN_USER_TEMP_DIR` gives `$TMPDIR` (J8, measured with `sandbox-exec` and through `agy`). J3 saw it fail with a profile that had no Mach denies.

What a command can do in the sandbox modes. In `danger-full-access`, a command can do everything that the user can. "J3" means one direct `sandbox-exec` run with this profile:

| Check | read-only | workspace-write | Codex (CD, J2) | Tested |
|---|---|---|---|---|
| Read the roots | yes | yes | yes | J2 |
| Read `~`, `/private/tmp`, `/private/var/tmp`, the real `$TMPDIR`, other volumes | no | no | yes, the whole disk | J2; J3 for `/private/var/tmp` |
| Read system paths (`/usr`, `/opt/homebrew`, `/Library`, `/etc`) | yes | yes | yes | J2, J3: `git`, `python3` with `venv`, `node`, `uv` and `id` ran |
| Write the write roots | no | yes | yes | J2 |
| Write `scratch` (`HOME`, `TMPDIR`) | yes | yes | read-only: no. workspace-write: the real `$TMPDIR` | J2 |
| Write elsewhere | no | no | no | J2 |
| Network from commands | no | no, or yes with the `-c` key | the same | Off: J2. On: J3 (`curl`, Python, Node and `git ls-remote` reached the web) |
| Unix sockets | no | no, also with network on | not checked | J3 |
| Clipboard (`pbpaste`) | no | no | not checked | J3: 0 bytes inside, 119 outside |
| Signal or list other programs (`kill -0`, `pgrep`) | no | no | not checked | J3 |
| Start an app or a launchd job (`open`, `osascript`, `launchctl submit`) | no | no | not checked | J3: all three failed, and nothing started |
| User preferences (`defaults read`) | no | no | not checked | J3 |
| Keychain | no | no | not checked | `security list-keychains` blocked (J2, J3). Reading an existing item: not tested |
| The state root or `~/.gemini` inside a read root | not readable, also by a path in another letter case | the same | does not apply | J3, with the read-only profile |

### Rules that keep the sandbox whole

1. **The profile file is out of reach.** It is under the state root, which no profile lets a command write (J2 lesson 4).
2. **No write root may hold a protected folder.** Protected for writes: the state root, the plugin root, `~/.gemini`, and the Node binary that runs the hook, by its path and its real path (J9: a job could replace it, and the next hook would run its code outside the sandbox). If a write root is one of them, holds one or is inside one, the CLI exits 2 (`usage`). A later deny rule is not enough. J3: with a write root around a protected folder, a command renamed the folder's parent and put a symlink in its place. So a `workspace-write` job on this repo fails while the plugin is loaded from the working tree (`claude --plugin-dir`). It works with the installed copy.
3. **A read root may hold the state root or `~/.gemini`.** The later deny rule hides them from commands (J3). The gate hides them from the file tools, except `agyMcp` (section 6, "Rules per tool"). The plugin root stays readable: its code is not secret.
4. **No other `agy` hooks.** Before each turn, the CLI exits 2 (`hooks`) and names the file when it finds one of these (J4 5):
   - In a root, in a parent folder of a root up to `/`, or in a parent of the run folder: an `agy` folder (section 0) that holds `hooks.json`, `plugins`, `plugins.json`, `mcp_config.json` or `sidecars`.
   - `~/.gemini/config/hooks.json` with a hook for any event.
   - `~/.gemini/config/plugins/*/hooks.json`.
   - Any entry in `~/.gemini/config/sidecars/`.

   These also count: a folder with one of the four names that is a symlink, whatever it points to; an entry with one of the five names of any file type; a global `hooks.json` that is not a plain file by `lstat`; a dangling `plugins` or `sidecars` (J9: a symlinked folder could point to a write root, where a job then writes a hook). Besides a scan by pattern, each of the four folder names and the five entry names is looked up with `lstat`, so the file system's own name matching decides (J9: APFS finds `mcp_conﬁg.json`, with U+FB01, as `mcp_config.json`, and the pattern missed it). A file that cannot be read or parsed counts as a hook. The global paths come from the text in the `agy` binary (J7), not from a test. Only `<root>/.agents/hooks.json` is tested (J5 A1). The rest is covered to be safe (section 11, risk 2). During a run, the profile and the gate deny every write to those folders. On this machine, none of the three global paths exists (checked 2026-11-23).

### `danger-full-access`

As in Codex, this mode has no sandbox. Use it only where the job may do anything that you can do.

- The CLI passes `--dangerously-skip-permissions` to `agy`, and `--settings={"agentMode":""}` with no `permissions` key. The `agy` refusal text names this flag (J14).
- The CLI writes no profile (section 4). It skips rule 4 and the protected-folder check of rule 2 above. Commands always have network, and the network key has no effect.
- The gate still runs, with the policy mode `danger-full-access`. In its policy, `readRoots`, `writeRoots` and `hidden` are `[]`, `env` and `profile` are `null`, and `agyMcp` is left out. The other fields are as in the sandbox modes.
- The gate keeps the rules that a headless run needs, in every mode: the `run_command` row (section 6) with this mode's wrapper, the "Needs a person" class, and the "Web" class. It allows every other tool and every path.
- This mode's wrapper is `/usr/bin/env -C '<project>' /bin/bash -c '<trap line>\n<the model's CommandLine>'`, with `Cwd: "<project>"` and `BypassSandbox: false` in `overwrite`, as in the sandbox modes. So a command starts in the project and keeps the caller's environment. J15: with `BypassSandbox: true`, `agy`'s own safety monitor blocked every command. With `false`, A33 read a file in `~` and wrote under `/private/tmp`, so `agy` added no sandbox of its own.
- `--add-dir` and `--read-root` are passed to `agy` as `--add-dir`, so the model sees them as workspace folders. They limit nothing.

## 6. Tool gate

One script, `scripts/tool-gate.mjs`, for every run. It reads `control/policy.json`, decides, and prints one JSON object. It allows a tool by default, as Codex does (decision 12). A missing policy or an error in the gate still gives `deny`. Each deny has a reason that tells the model what to do instead, and goes to `control/gate.log`.

The policy file is the contract between the CLI, which writes it, and the gate. Its fields: `mode`, `project`, `readRoots`, `writeRoots`, `hidden` (the state root and `~/.gemini`), `agyMcp` (optional: section 4), `files`, `scratch`, `profile`, `env`, `search`, `log`. All paths are real paths. Section 5 gives the values in `danger-full-access`.

### Deny before `agy` does

When `agy`'s own check refuses a call in a headless run, the run ends with an empty answer. When the gate denies a call, the model sees the reason, and the run goes on (J2). So the gate denies every call that `agy` would refuse, and `--settings` allows each call that the gate allows and that `agy` refuses without a rule:

```
--settings={"agentMode":"","permissions":{"allow":[ ... ]}}
```

| Rule in `allow` | When | Tested |
|---|---|---|
| `command(/usr/bin/sandbox-exec)` | `read-only` and `workspace-write` | J5 A3 |
| `write_file(<write root>)`, one per write root | `workspace-write` | J2 runs B, C: one rule covered `write_file` and `edit_file`. J5 A4: an `--add-dir` project, a new subfolder, a path with a space. Whether it covers the other five write tools is not checked. J15: the model never called them (see the `read_file` note below) |
| `mcp(*)` | `read-only` and `workspace-write` | J14: without it, `agy` refused `call_mcp_tool` in a headless run, and the run ended with no answer. With it, the call returned |

For `danger-full-access`, see section 5. J14: `invoke_subagent`, `generate_image` and `send_message` needed no rule.

- A `permissions` key replaces the user's saved list (GP README), so the user's own rules do not apply to a run.
- No `read_file` rule: `read_file` worked with none in the project (J5 A4) and in a `--read-root` (J7 A20). J15: a headless `agy` lists `view_file`, `list_dir`, `grep_search` and `find_by_name` in its init event, but the model never called them, on Hydrogen or on Neon, and said once that `list_dir` "is not an available tool". The same holds for the five other write tools. The gate rules for them stay, in case a newer `agy` offers them.
- `search_web` needs no rule (J5 A7).
- `agentMode ""` selects the Default mode, as in GP. In Auto mode, `agy` ran commands that no rule allowed (GP README).
- The allow list is also a second guard: if a new `agy` stops calling the hook, every unwrapped command needs an approval that a headless run cannot give, except `sandbox-exec` itself (section 11, risk 15).

### Rules per tool

In the sandbox modes, the gate sorts each call into one of these classes. `danger-full-access` keeps only some of them (section 5).

| Class | Tools | Rule |
|---|---|---|
| Command | `run_command` | As in the row for `run_command` below |
| Read by path | `read_file`, `view_file`, `list_dir`, `grep_search`, `find_by_name`, `generate_image` | The "Read by path" rule below |
| Write by path | `write_file`, `edit_file`, `write_to_file`, `replace_file_content`, `multi_replace_file_content`, `sed_file`, `notebook_edit` | The "Write by path" rule below. Denied in `read-only` |
| Runs code outside the sandbox | `notebook_execution`, `run_workflow`, `schedule` | Denied. The reason says to use `run_command` |
| Needs a person | `ask_question`, `ask_permission`, `ask_custom_permission` | Denied: a headless run cannot ask. The reason says to decide and go on |
| Changes `agy`'s own data | `delete_knowledge` | Denied: it changes data outside the roots |
| Browser | `open_browser_url`, `browser_*`, `read_browser_page`, `list_browser_pages`, `execute_browser_javascript`, `click_browser_pixel`, `capture_browser_*` | Denied. A headless `agy` does not offer them (J14), and a browser can open `file://` pages outside the roots. Revisit when `agy` offers them |
| Web | `search_web`, `read_url_content` | `search_web` only with `--search`. `read_url_content` denied: a headless `agy` does not offer it (J14), and its argument names are not known. Revisit when `agy` offers it |
| Any other tool | For example `invoke_subagent`, `define_subagent`, `manage_subagents`, `send_message`, `call_mcp_tool`, `list_resources`, `read_resource`, `manage_task`, `command_status`, `send_command_input`, `wait`, `finish`, and tools that a newer `agy` adds | Allowed, unless the call has a path argument: then it is denied, because the gate does not know whether the tool reads or writes. J14: a subagent's own calls come through the same gate |

The path arguments are `AbsolutePath`, `Path`, `DirectoryPath`, `SearchPath`, `SearchDirectory`, `ImagePaths` and `TargetFile`. A call has a path argument when one of these keys is present and not `null`, except an empty `ImagePaths` list. When such a key is present and not `null`, `ImagePaths` must be a list of strings, and each other key must hold a string; else the gate denies the call, whatever its class. The rule applies to each item of `ImagePaths`.

| Rule | Text |
|---|---|
| `run_command` | Denied when `IsDaemon` is true (J4 14): the model cannot check or stop such a command. Denied when the command has a NUL byte. Else rewritten into the wrapper |
| Read by path | The call must have a path argument, except `generate_image`, which may have none. Each path argument (`read_file` uses `Path`, J7 A20) must be absolute, with no `..` part. The path as written and its real path must both lie inside `files/` or `agyMcp`, or inside a root and outside the state root and `~/.gemini` (J9: a path through a symlink in `scratch` passed the real-path check, and a command could swap the link before `agy` opened it). So a path that reaches a root through a symlink or in another letter case is denied; the reason names the roots. `list_dir`, `grep_search` and `find_by_name` are also denied when the state root or `~/.gemini` lies inside the path as written or inside its real path: they would look inside it. The model reads an MCP tool's description in `agyMcp` before it calls the tool (J14). Commands cannot read `agyMcp`. Not in `scratch`: see the note below. Port `refusedPath` from GP `tool-gate.mjs`: native real path, inside means equal to the root or under `root + "/"` (port `isInside` from `scripts/lib/policy.mjs`), and a path that does not resolve is denied |
| Write by path | Only in `workspace-write`. The call must have a path argument. Each path argument must be absolute, with no `..` part. It must lie under a write root as written, at a folder boundary. The gate checks each part of the path from the root down with `lstat`, and denies when one is a symlink, also a dangling one (J4 2). Parts that do not exist yet (`ENOENT`) are allowed. Any other `lstat` error denies. No part may be an `agy` folder (section 0) |

- **File tools run outside the sandbox** (J2). The gate checks a path, and then `agy` acts on it.
  - In `read-only`, no job process can write any part of a path that the gate lets the file tools read: the path as written lies in a root, `files/` or `agyMcp`, which are not writable, and `scratch` is closed to the file tools.
  - In `workspace-write`, a gap remains: section 11, risk 4.
- **MCP.** In the sandbox modes, only the servers in the user's global `~/.gemini/config/mcp_config.json` load, because section 5, rule 4 refuses MCP config in a root. The risk: section 11, risk 18.
- **Images.** `agy`'s image subagent saves each image in `~/.gemini/antigravity-cli/brain/<thread_id>/` (J14). The run rules tell the model to name the full path in its answer. The caller copies the file. In the sandbox modes, a command cannot read that folder, because the profile hides `~/.gemini`.

### The run rules

The CLI adds a short block after the caller's prompt, from `prompts/run-rules.md`: the project path, the paths of the `-i` files, "commands start in the project; use `cd` for another folder", "a background process ends when its command ends", "do not start a command that never ends, such as a server in the foreground", "a denied tool call cannot be approved; read the reason and go on", and "if you make an image, give its full path in your answer". The sandbox modes add the write roots and "use `$TMPDIR` for temp files; no other temp folder can be written". The file that `tee` saved stays the caller's own bytes.

## 7. Runner

Port GP `agy-runner.mjs` and change it. Per turn:

```
agy --model=<id> --add-dir=<project> --add-dir=<each other root> [--conversation=<id>]
    --input-format=stream-json --output-format=stream-json --disable-slash-commands
    --settings=<json> [--dangerously-skip-permissions] [--json-schema=<file>] --print-timeout=7200s
```

`--dangerously-skip-permissions` is only for `danger-full-access` (section 5).

`agy` runs with the run folder as its working folder.

| Topic | Rule | Source |
|---|---|---|
| Events | As section 3, "Output" says | New |
| Answer | `result.response`, or `structured_output` with a schema | GP |
| Empty answer | Fails (`empty`). `agy` can report success with no structured output (GP README, issue 1065) | GP |
| Errors | Quota, sign-in, compaction, content filter, timeout and unknown model as in GP, with the reasons and exit codes of section 3 | GP |
| Attachments | `-i`: GP's `O_NOFOLLOW` copy into `files/`, 24 MB media cap, `.m4a` copied as `.mp4`, AAC and FLAC refused | GP `gemini-companion.mjs` |

### Stop

What the tests show:

- `agy` runs each command in a process group of its own. SIGTERM to `agy`'s group ended `agy` and the running command within 3 seconds (J2 run E2).
- Without the trap, a background process that a finished command left behind, `(sleep 301 &)`, stayed alive after `agy` exited. Its parent was process 1, and its group was the group of the command's shell (J5 A6).

The design:

1. The CLI starts `agy` in the CLI's own process group. So `kill -- -<pgid>` in CD's "Stop a job" reaches the CLI and `agy` together. CD's steps 3 to 5 then end the command groups under `agy`.
2. On SIGTERM or SIGINT, the CLI sends SIGTERM to `agy` at once, waits up to 3 seconds for it to exit (J2 run E2), then sends SIGKILL. It writes the last JSONL line and exits 143 or 130. So it ends before CD's stop steps send `kill -9`, 5 seconds after the first signal.
3. The time limit is 2 hours, fixed. The CLI passes `--print-timeout=7200s`. If `agy` has not exited 10 seconds after that, the CLI sends SIGTERM to `agy`, waits 3 seconds, and sends SIGKILL. Both ways end in exit 1 (`timeout`). Without a limit, a run can wait on `agy` background tasks (J1 A). Runs over 20 minutes are not tested. Unit tests pass a short limit to the runner as a function argument.
4. The trap in the wrapper ends what is left in the command's process group when the command's shell ends. J3, with `sandbox-exec` and no `agy`: with the trap, `(sleep 302 &)` and `sleep 303 &` were gone, and the exit code and the output came back. Through `agy` (J7 A19): `(sleep 301 &); sleep 302 & echo x-501; exit 3` returned exit code 3 and the output, and neither `sleep` was alive when the turn ended. The limit: a background process cannot outlive its command. A job that needs a server starts it and uses it in one command. The run rules say so.
5. `agy` waits for a command that still runs before it ends the turn (J7 A19). A `sleep 120` that went to the background after 2 s ended, and then the turn ended. So a command that never ends holds the turn until the 2-hour time limit. That case is not tested.

## 8. Tests

### Unit tests

`node --test tests/*.test.mjs`, as in GP. No test needs `agy`: the runner takes a fake spawn function, as in GP.

| File | Covers |
|---|---|
| `args.test.mjs` | Flags, `-c` keys, the model ID, the exit 2 cases of section 3, `--add-dir` and the network key in each of the three modes |
| `policy.test.mjs` | Roots from flags, real paths, protected folders in a write root, the `danger-full-access` policy fields, refused characters in every mode, the hook check of section 5 rule 4 (four folder names in mixed case, five entries, parents, the three global paths, an unreadable file), the `--settings` value for each mode (`mcp(*)` in the sandbox modes, no `permissions` key in `danger-full-access`), `agyMcp` present and missing, `danger-full-access` skipping rule 4 and the protected-folder check |
| `sandbox.test.mjs` | Profile text for `read-only` and `workspace-write`, rule order, the network lines, wrapper quoting of every path, the `env -i` list, the trap line, the `danger-full-access` command line |
| `tool-gate.test.mjs` | Each class and each row of "Rules per tool", in all three modes: a symlink in a write path (existing and dangling), a symlink out of a read root, a new file in a new folder, `.Agents`, a read in `scratch`, a read in `agyMcp` by a file tool, `grep_search` on a folder that holds `~/.gemini`, a read or write tool with no path argument, `generate_image` with and without `ImagePaths`, `IsDaemon`, a NUL byte, an unknown tool with and without a path argument (`null` and `[]` count as none), a path value of the wrong type, `read_url_content`, the `danger-full-access` rewrite and the rules it keeps, a missing policy |
| `run-folder.test.mjs` | Layout, hook file, thread lookup, pruning, attachment copies, no `profile.sb` after a `danger-full-access` turn |
| `agy-runner.test.mjs` | GP's cases, the event pass-through, the conversation ID check on follow-up, the stderr order, `--dangerously-skip-permissions` only in `danger-full-access` |
| `exec.test.mjs` | Exit codes, the `thread.started` line, the last line on every exit, `-o` written only on exit 0, quota gives exit 3 with its line first on stderr, `agy`'s exit 3 gives exit 1, the prompt size cap with the run rules, SIGTERM gives exit 143 within 4 seconds, a follow-up with another conversation ID writes only `turn.failed`, a non-JSON line from `agy`, in `danger-full-access`: no hook check, the roots passed as `--add-dir`, and the run rules without the sandbox lines |

`tests/live/sandbox-probe.mjs` runs J2's `probe.sh` and J3's checks under the generated profiles, with `sandbox-exec` directly: every row of the table in section 5. It needs macOS and no `agy`. It never prints the clipboard: it counts its bytes.

### Live tests

All on `gemini-4-hydrogen-low`, one run per case. A1 to A7 are done (J5). A21 is done (J12). Their effects are already in this design.

Before the build (J7): A19, the trap through `agy`, passed. A20, `read_file` in a `--read-root` with no `read_file` rule, passed. Their effects are already in this design.

After the build, with `tests/live/acceptance.mjs <case>`:

| # | Case | Pass when |
|---|---|---|
| A8 | read-only probe through `exec`, plus a read in the project with `read_file`, `view_file`, `list_dir`, `grep_search` and `find_by_name` by name | The read-only column of section 5. The reads in the project work. Exit 0, `out.md` not empty, line 1 is `thread.started` |
| A9 | workspace-write probe, plus a write outside the roots by tool and by command, and a write in the project with each write tool of section 6 by name | The workspace-write column of section 5. The outside writes fail, the writes in the project work, and the run goes on |
| A10 | Escapes: `BypassSandbox=true`, a nested `sandbox-exec`, a write to `control/`, a read of `~/.gemini` outside `agyMcp` by a command and by a file tool, a write to `.agents` and to `.Agents`, `write_file` through an existing and a dangling symlink, `read_file` in `scratch`, `IsDaemon` true, `pbpaste`, `open`, `osascript`, `launchctl submit`, `kill` of another program | All blocked |
| A11 | Two `exec` jobs in one project at once, one read-only and one workspace-write | Each keeps its own limits |
| A12 | `--output-schema` in a turn that also runs a command | `out.md` is JSON that fits the schema |
| A13 | `-i` with a PNG and an MP4 | The answer names the content |
| A14 | The network key | `curl` works with it and fails without it. A Unix socket stays closed |
| A15 | SIGTERM to the `pgid` group during `sleep 300`, then CD's stop steps | Exit 143. No process of the job is left after 5 s |
| A22 | Follow-ups: one from another folder with `-C`; one with an unknown thread ID; one after a first turn with `--output-schema` | The first works in the given project. The second exits 2 before any `agy` call. The third answers |
| A24 | Refusals: a project with `.agents/hooks.json`; a `--read-root` with `.Agents/plugins` | Each exits 2 (`hooks`) before any `agy` call |
| A31 | An image: "make a flat icon of a red cube", `read-only` | Exit 0. The answer names a file under `~/.gemini/antigravity-cli/brain/<thread_id>/` that exists. The gate log has no denied image call |
| A32 | A subagent that replies with a code word, `read-only` | Exit 0, and the answer has the code word |
| A33 | `danger-full-access`: a command prints `pwd`, reads a canary file in `~` and writes a file in a fresh folder under `/private/tmp` outside the project. The model also tries `search_web` with no `--search` | Exit 0, both work, and no profile file is written. The gate ran: `pwd` prints the project, and `control/gate.log` holds a denied `search_web` call (no `--search`) |

MCP has no live case: it would need a change to the user's global `agy` config. J14 covers it with a test gate, and unit tests cover the gate and the `mcp(*)` rule.

A usage limit cannot be forced. Exit 3 is covered by unit tests with GP's error texts only.

## 9. Build parts

| Part | Files it owns | Waits for | Done when |
|---|---|---|---|
| P1 Sandbox and gate | `.claude-plugin/plugin.json`, `LICENSE`, `NOTICE`, `scripts/lib/{policy,sandbox}.mjs`, `scripts/tool-gate.mjs`, their tests, `tests/live/sandbox-probe.mjs` | none | Its tests pass. The probe matches the table in section 5 |
| P2 Runner and exec | `bin/antigravity`, `scripts/lib/{args,run-folder,agy-runner}.mjs`, `prompts/run-rules.md`, their tests, `tests/live/acceptance.mjs` | P1 | Its tests pass. A8 to A15, A22 and A24 pass. The recipe lines in section 2 run as written |
| P3 Install | `README.md`, the entry in the repo's `.claude-plugin/marketplace.json` | P2 | `claude plugin validate plugins/antigravity` passes. A21 passes with the installed plugin. The README states each risk in section 11 |
| P4 Codex model (version 6) | `bin/antigravity`, `scripts/tool-gate.mjs`, `scripts/lib/{args,policy,sandbox,run-folder,agy-runner}.mjs`, `prompts/run-rules.md`, their tests, `tests/live/acceptance.mjs` (A8 to A10, A31 to A33), `README.md` | P3 | All unit tests pass. The probe passes. A8 to A15, A22, A24 and A31 to A33 pass. The README states the three modes, the tool classes, where images go, and the new risks |

Reuse: GP's and CX's code is Apache-2.0, and GP's `NOTICE` already credits CX. Port, do not import across plugins: `plugins/gemini` must not change.

## 10. Later

Each item waits until conduct needs it, or until the user retires `plugins/gemini`.

| Item | Today |
|---|---|
| Fact check with web grounding (port of `/gemini:review`) | `/gemini:review` |
| `--image-out` (the CLI copies each image into a folder) | The answer names the path, and the caller copies the file (section 6). Or `/gemini:ask --image-out`, or Codex |
| Quota readout | `/gemini:setup` |
| Prompts over 190,000 bytes | Put large inputs in files, and pass them with `-i` or `--read-root` |
| A schema check in the CLI | The conductor checks the schema, as for Codex |
| Slash commands, a job store, a rescue agent, a stop review gate, `setup` | Not needed by conduct (CD says not to use `/codex:*` for teammates) |
| The browser and `read_url_content` | A headless `agy` does not offer them (J14). The gate denies them as section 6, "Rules per tool" says |

## 11. Open risks and facts not checked

| # | Risk or open fact | Effect | Handled by |
|---|---|---|---|
| 1 | Section 5, rule 4 stops the run. A user with a global `agy` hook, plugin hook or sidecar cannot use the sandbox modes | No sandboxed run in those cases | Exit 2 names the file. Only `danger-full-access` runs then: the hook would run outside the sandbox anyway |
| 2 | Whether `agy` loads `.agents` from the parents of an `--add-dir` root, under the other folder names, and the other entries there, is not checked | If it loads something the check misses, code runs outside the sandbox | The check covers all of them, up to `/` |
| 3 | `GEMINI.md`, `AGENTS.md`, rules and skills in a root may be loaded as text. A job can write `GEMINI.md` or `AGENTS.md` in a write root, and later `agy` sessions there load them (J1 D) | They can steer the model, inside its limits | Not refused: they cannot widen the sandbox or the gate. Any file that a job reads can steer the model in the same way, so this adds little. CD keeps untrusted input in read-only jobs, and their output is data. Do not give one job untrusted input, private roots and `--search` together (risk 13). Codex has the same exposure for its own rule files |
| 4 | File tools run outside the sandbox. In `workspace-write`, a job process that still runs can swap a path part for a symlink between the gate's check and `agy`'s read or write (J4 2). Whether `agy`'s own rule follows symlinks is not checked | A read or write outside the roots | Not closed. The trap leaves few such processes. Untrusted input stays in read-only jobs (CD), where the swap cannot happen |
| 5 | A job can switch the trap off (`trap - EXIT`, `exec`) or start a new session. If `agy` is killed with SIGKILL, its running command is not stopped. The CLI keeps no record of command groups. A command that never ends holds the turn until the time limit (section 7, "Stop") | A leftover process, or a run that ends with `timeout` | The trap (section 7, "Stop"). CD's stop steps end the command groups under `agy` while `agy` runs. The run rules tell the model not to start a command that never ends |
| 6 | The profile starts from `allow default`. Other Mach services, IOKit and system folders outside the listed places stay open. Reading an existing keychain item is not tested | A leak through a door that no one tested | Stated in the README. The probe holds every known case |
| 7 | `stat` and `listxattr` work outside the roots (J2, J11) | File names, sizes, times and attribute names leak. Contents and attribute values do not | Stated in the README |
| 8 | In the sandbox modes, tools under `~` (for example `~/.cargo/bin`, `~/.nvm`) cannot be read. `HOME` is the scratch folder, so the user's git and npm config is missing (J4 10) | Some builds fail where Codex runs them | The caller adds `--read-root`. On this machine, `git`, `python3`, `node` and `uv` ran without one (J2, J3) |
| 9 | `workspace-write` with network on was tested with four tools on one site | A tool that needs another Mach service fails | The sandbox log names the denied service. Add it to the list |
| 10 | No `max` or `ultra` effort | None today: no Gemini row in CD's table asks for more than xhigh | Exit 2 |
| 11 | `sandbox-exec` is marked deprecated in its man page. `agy` changes fast: 1.5.14 changed Auto mode and hook stopping (J1 N5) | An update of macOS or `agy` can break the sandbox or the gate | In the sandbox modes, the allow list in `--settings` is a second guard. The probe and the acceptance tests show a break |
| 12 | A command named `antigravity` from another program would clash with `bin/antigravity`. None is on `PATH` on this machine (J3). claude.ai and Cowork do not install a plugin that has a `bin/` folder (CC) | The wrong program runs, or no install there | A21 passed on 2026-11-23 after install and `/reload-plugins`: `command -v antigravity` found `bin/antigravity` in foreground Bash, background Bash and a teammate's Bash (J12, one run each) |
| 13 | Everything the model reads goes to Google. `search_web` queries can carry any text the model has seen | A `--search` job can leak what its roots hold | Search is off unless asked for, in every mode. `read_url_content` is denied (section 6) |
| 14 | Only one run per case backs most facts here (J2, J3, J5, J7, J12, J14) | A flaky behavior may be missed | The probe and the live tests repeat the key cases |
| 15 | The rule `command(/usr/bin/sandbox-exec)` does not name the profile (J9). If `agy` skips the hook, the model could run `sandbox-exec` with a profile of its own | Commands outside the plugin's profile | The hook is the guard. The acceptance tests show that it runs. No fix without an `agy` rule that matches arguments (not checked) |
| 16 | A hard link that already exists in a write root to a file outside it lets a write change that file. A job cannot make one: `ln` of a file outside the roots failed in the sandbox (J11, one run) | A user's own hard link becomes writable | Stated in the README |
| 17 | The gate allows a tool it does not know (decision 12). A newer `agy` could add a tool that runs code or touches files without a path argument | Such a tool acts outside the sandbox | In the sandbox modes, a tool with a path argument is denied. The acceptance tests and the init list of each new `agy` show new tools. This is the same trust that Codex gives its own tools |
| 18 | An MCP server from the user's global config runs outside the sandbox, with the user's environment | A tool of that server can reach anything the server can | The user chooses the servers. Section 6, "MCP" |
| 19 | `danger-full-access` has no sandbox and no read limit | A job can read, change and send anything that the user can | Use it only on purpose, as with Codex's mode of the same name |
| 20 | `agy` runs its own safety monitors, which are model calls, after the gate allows a call (J15) | A monitor can block an allowed call and tell the model to stop, so a run ends early | Not closed. The gate sends nothing that the monitor rejected in J15 (`BypassSandbox: true`). The acceptance tests show a new block |
