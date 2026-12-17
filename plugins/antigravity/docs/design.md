# antigravity plugin: design

This file is the single source of truth for the plugin. It states each rule and guarantee that the caller or the security depends on, once, with the reason for it. Small details, such as timeouts, buffer sizes, retry delays, lists of names or extensions, and messages, live in the code. [README.md](../README.md) has the requirements, the install steps, one example and the development commands.

Purpose: the plugin lets the conduct skill of the orchestrate plugin run Gemini jobs as it runs Codex jobs, with commands in a sandbox. It changes nothing in `plugins/gemini`. The plugin is tested with `agy` 1.5.32 on macOS 27.2.1.

## 0. Sources and terms

A claim about `agy`, Codex or macOS that no test or source backs says "not checked".

| Key | Source |
|---|---|
| GD | Google's `agy` docs at antigravity.google/docs (`hooks`, `build-plugins`, `sidecars`, `customization-discovery`, `settings`, `permissions`, `sandbox`) |
| CXS | Codex source, `openai/codex`, `codex-rs/protocol/src/permissions.rs` (`PROTECTED_METADATA_PATH_NAMES`, `default_read_only_subpaths_for_writable_root`) |
| GP | gemini plugin, `plugins/gemini`. The plugin ports its code and imports nothing from it. `NOTICE` credits it and the Codex plugin |
| CD | conduct skill, `plugins/orchestrate/skills/conduct/SKILL.md` |
| CC | Claude Code docs, plugins reference (code.claude.com/docs/en/plugins-reference) |

| Term | Meaning |
|---|---|
| Project | The folder given with `-C` |
| Read root | A folder that goes to `agy` as `--add-dir`, and that the file tools may read. In an untrusted run, commands too read file contents under the closed paths only in the read roots, `files/` and the scratch folder (section 5, "The profile", rule 3). Every write root is a read root too |
| Untrusted run | A turn with `--untrusted` or `--search` (section 5, "Modes"). Other turns are trusted |
| Write root | A folder that a run may read and write |
| Thread | One `agy` conversation. Its ID is the `thread_id` |
| Turn | One prompt and its answer in a thread |
| State root | `~/.antigravity-companion`, the plugin's own folder (section 4) |
| Run folder | The folder of one thread in the state root. `agy` runs there |
| Gate | The plugin's `PreToolUse` hook for `agy` (section 6) |
| Policy | `control/policy.json` in the run folder: what the turn may do. The CLI writes it, and the gate reads it |
| `agyMcp` | `~/.gemini/antigravity-cli/mcp`: the folder where `agy` keeps a description of each MCP tool |
| Wrapper | The command line that the gate puts around each command (section 5) |
| Guarded path | A path in a write root that stays read-only (section 5, rule 5) |
| `agy` folder | A folder named `.agents`, `.agent`, `_agents` or `_agent`: the four names of `agy`'s customization guide. Names match in any letter case, and `ſ` (U+017F) as `s`: APFS treats `.agentſ` as `.agents` |
| Config folder | An `agy` folder, or a folder named `.gemini` in any letter case. No job writes in one, at any depth (section 5, "The profile"; section 6, "Path rules") |

## 1. Decisions

| # | Decision | Reason |
|---|---|---|
| 1 | The plugin has one command, `antigravity exec`, in its `bin/` folder. CD writes `antigravity exec` where it writes `codex exec` | CC: files in `bin/` are on the Bash tool's `PATH`. CD uses `codex exec`, not the Codex plugin's commands |
| 2 | `agy` runs in a run folder that the plugin owns. The project comes in as `--add-dir`, and the wrapper starts each command in the project | The plugin writes nothing of its own into the project, and the run folders of two jobs in one project cannot clash |
| 3 | The plugin owns the sandbox: the gate rewrites each `run_command` into a `sandbox-exec` wrapper. `agy --sandbox` is never used | `agy`'s own sandbox cannot be read-only, the model can leave it (`BypassSandbox`), and a `sandbox-exec` inside it fails. Whether it is network-off is not checked: GD says yes, and another source says no |
| 4 | Commands read anywhere outside the hidden folders, and `HOME` is the caller's home folder. An untrusted run limits reads under `/Users`, `/Volumes` and the temp folders to the roots, and its `HOME` is the scratch folder (section 5, "Modes") | The user's rule: no restriction that Codex does not have. Codex reads `~` and keeps the real `HOME`; without both, `git` in a worktree, other repositories and `terraform` through `tenv` failed. Codex guards untrusted jobs with a permission profile that the caller picks (CD), and `--untrusted` is that choice here. `--search` turns it on, because `search_web` queries can carry what the model read (risk 13). The file tools keep their read rule (section 6, "Path rules") |
| 5 | Two modes, `read-only` and `workspace-write`, as in Codex. Codex's third mode, `danger-full-access`, is not offered: `-s danger-full-access` exits 2 | Conduct never uses it, and Codex keeps full access for the jobs that need it. Without it, there is no unsandboxed path and no follow-up state rule |
| 6 | State lives in `~/.antigravity-companion` | CC: the Bash tool does not get `CLAUDE_PLUGIN_DATA`, and in a session it held the folder of another plugin |
| 7 | A turn is refused when `agy` could load hooks, plugins, sidecars or MCP servers from a place that section 5, rule 4 lists. The user's global `mcp_config.json` is allowed (section 6, "MCP") | `agy` ran the project's own `.agents/hooks.json` |
| 8 | The wrapper signals what a command left in its process group when the command ends (section 5, "The wrapper") | A background process outlived `agy` |
| 9 | The profile also closes the clipboard, signals to other programs, app launch and most Mach services, and in an untrusted run user preferences (section 5, "The profile", rules 3 and 7). With the network key, the keychain service opens | Without these rules, a command read the clipboard and signaled another program. `gh` keeps its token in the keychain, and Codex with network on can list keychains |
| 10 | Commands get a fixed, small set of variables (`env -i`) | A deny list by name misses secrets such as `DATABASE_URL`. `agy` also passes its own `ANTIGRAVITY_CSRF_TOKEN` and `ANTIGRAVITY_LS_ADDRESS`, the token and address of its local server. Whether a command could use them is not checked |
| 11 | macOS only | The sandbox is `sandbox-exec` |
| 12 | The gate allows every tool by default, as Codex allows its own tools. It keeps commands in the sandbox, file writes in the write roots and file reads in the read roots (section 6) | Images, subagents and MCP then work |
| 13 | The CLI copies the turn's new images into the folder of `-o` (section 6, "Images") | A sandboxed command cannot read `agy`'s image folder |
| 14 | The one `command(...)` allow rule is the whole wrapper in front of the command. `deny` rules keep `write_file` out of the guarded paths and the config folders at the top of each write root, in the letter case on disk (section 6, "Settings"; risk 15) | With a hook that gave no answer, `agy` ran `sandbox-exec -p '(allow default)'` under a rule that named only `sandbox-exec`. In another such test, `write_file` wrote in `.git` |
| 15 | In `workspace-write`, each write root's `.git`, `.codex` and `.aws` that exist at the start of the turn stay read-only, close to Codex's rule (section 5, rule 5) | CXS. A job that writes `.git/hooks` or `.git/config` runs code in the user's next `git` call, outside the sandbox |
| 16 | A thread takes one turn at a time (section 4, "Lock") | Two turns in one run folder rewrite each other's policy, profile and `files/` |
| 17 | No job writes in a `.gemini` folder (section 0, "Config folder") | GD: a `.gemini/config.json` at a repository root makes `agy` read the `.agents` of another folder, and a job in `workspace-write` could write one |

## 2. How conduct uses antigravity

CD runs `antigravity exec` where it runs `codex exec`, with the same recipe, thread ID, done check and stop steps. CD owns the recipe and its own actions: the route choice, the image-job check, retries and safety stops. CD picks this route on macOS when the plugin is installed. Sections 3 to 7 hold the plugin's side, and CD's exec-route lines point to the rules that differ from Codex.

## 3. The exec CLI

`bin/antigravity` is a Node script with one command, `exec`. The parser is `scripts/lib/args.mjs`.

### Flags

Grammar: `antigravity [--search] exec <arguments>`. The arguments are the flags below, `resume <thread_id>` and `-`, in any order.

| Argument | Meaning |
|---|---|
| `-` | The prompt comes on stdin. It always does: `-` is optional |
| `-C <dir>` | The project. Default: the current folder |
| `-s <mode>` | `read-only` (default) or `workspace-write` (section 5). Any other value exits 2, `danger-full-access` too (decision 5) |
| `--add-dir <dir>` | One more write root. May repeat. Only with `workspace-write` |
| `--read-root <dir>` | One more read root. May repeat |
| `--untrusted` | The run is untrusted (section 5, "Modes"). `--search` makes it untrusted too |
| `-c sandbox_workspace_write.network_access=true` | Commands get network. Only with `workspace-write`. The only value is `true` |
| `-m <family>` | The model family: a model ID of `agy models` without its effort, such as `gemini-4-hydrogen`. Default `gemini-4-neon` |
| `-c model_reasoning_effort=<effort>` | The effort. Default `high`. Conduct uses `low`, `medium`, `high` and `xhigh` |
| `-o <file>` | Required. Gets the answer ("Output") |
| `--output-schema <file>` | A JSON Schema for the answer. The file must parse as JSON. `agy` gets it as `--json-schema`. The CLI does not check the answer against it: the caller does (CD "Results and retries" rule 1) |
| `-i <file>` | A file for the model. May repeat (section 7, "Attachments") |
| `--json` | No effect: stdout is always JSON lines |
| `--skip-git-repo-check` | No effect: `agy` runs in any folder |
| `--search` | Only before `exec`. Allows `search_web` |
| `resume <thread_id>` | One more turn in that thread ("Follow-up") |

- Any other argument exits 2 (`usage`): an unknown flag or `-c` key, such as `--help` or `-h`, a prompt in the arguments, or `--search` after `exec`. An argument that the table does not mark "May repeat" may appear once, and `-c` once per key. Given twice, it exits 2: a dropped flag could drop a limit.
- The value after a flag or after `resume` must not be empty or start with `-`, or the call exits 2 before the CLI touches any file: `-o --json -` would give the output file `--json`. For a path of such a name, write `./--json`.
- A relative path in any flag is joined to the current folder as text, and the file system resolves it, so a `..` comes after any link before it, as in a shell.
- The CLI passes `--model=<family>-<effort>` to `agy`, which puts the effort in the model ID. It checks neither part: any ID of the form `<family>-<effort>` that `agy` knows runs. `agy` refuses an unknown ID, and the call exits 2 (section 7, "How a turn ends"). So `max`, `ultra`, Carbon with `xhigh`, and a full ID in `-m` exit 2. The CLI always adds `-<effort>`, so an ID with no effort part, such as `gemini-pro-orchestrator`, does not work through `-m`.
- The prompt, with the run rules that the CLI adds after it (section 6), may have at most 190,000 bytes: `agy` shows the model only the first 192,000 bytes of a message (GP README). The run rules name the project, each write root and each `-i` copy, so their size grows with those paths. The CLI stops reading stdin once the prompt passes that size. A longer prompt, or one of no bytes, exits 2: a prompt of only white space runs. Large inputs go in files.
- On a system that is not macOS, every call exits 2 (decision 11).

### Order of a call

The CLI takes these steps in order.

1. It reads the flags and the prompt.
2. It finds the folders of the flags (each must exist and be a folder), the folder of `-o` (which must exist), and the schema.
3. It opens the state root and prunes it (section 4).
4. A follow-up finds its run folder and takes its lock (section 4). It makes no folder: if pruning removed the run folder, the call exits 2 (`thread`).
5. It runs the checks of section 4, "Paths", and section 5, rules 2, 4 and 5.
6. A new thread makes its run folder and takes its lock.
7. It sets the run folder up for the turn (section 4). Here an `-i` file that fails its check (section 7, "Attachments"), or a prompt over the cap with the run rules ("Flags"), exits 2. Then it runs `agy` (section 7).
8. After `agy`, it writes `-o` and the images ("Output").

A call refused before step 6 makes no run folder. A new thread refused in step 7 leaves its run folder, which pruning removes (the set-up writes the policy first). Two more refusals come from the run of `agy`: an unknown model and an unknown thread (section 7, "How a turn ends").

### Output

Stdout gets one JSON object per line:

1. `{"type":"thread.started","thread_id":"<id>"}`, when the first `agy` event with a conversation ID arrives (section 7, "How a turn ends").
2. After line 1, each event of `agy` as `agy` wrote it, also those that came before line 1: each line of `agy`'s stdout that parses as a JSON object with an `event` key and no `type` key. Other lines are kept with `agy`'s stderr. A turn whose events give no conversation ID passes none.
3. One `{"type":"image.saved","path":"<copy>"}` line per image copied (section 6, "Images").
4. One last line on every exit that the CLI makes itself, also on exit 2, while its stdout can be written: `{"type":"turn.completed","thread_id":"<id>"}` or `{"type":"turn.failed","thread_id":<id or null>,"error":{"reason":"<reason>","message":"<text>"}}`.

`-o`:

- The folder of `-o` must lie outside the state root and `~/.gemini`. The CLI does not check it: there, the set-up could empty `files/` around it, and writing `-o` or the images would change `agy`'s own folder.
- After `agy` ends with an answer, the CLI checks that the folder of `-o` is still the real path that it had at step 2: a job in a write root could turn that folder, or one above it, into a link during the turn. If it is not, the call exits 1 (`internal`), and nothing is written there. A process that outlived its command (risk 5) could still change the folder between that check and the writes. This is not closed.
- The CLI then replaces `-o` with the answer: it removes the old file, then makes the new one, which must not exist yet, never following a link at `-o`. Then it copies the images. An `-o` that is an existing folder is not refused before the turn: writing it then fails with exit 1 (`internal`).
- Exit 0 means: the turn has an answer, `-o` holds it, and each new image that the CLI found was copied (section 6, "Images"). On any other exit, the caller must not use `-o`, whatever it holds. The CLI removes `-o` only to replace it, never as a clean-up, so in a race a call can exit 1 with `-o` missing.

Stderr is empty on exit 0. On a failure it gets the CLI's message. After items 2 to 8 of section 7, "How a turn ends", the last lines of `agy`'s stderr follow, with its lines that are not events; after a stop that the CLI made (item 1), none do.

### Exit codes

| Exit | Meaning | `reason` |
|---|---|---|
| 0 | The turn has an answer, in `-o` | none |
| 1 | The run failed | `agy_error`, `empty` (no answer: the message names the calls that the gate denied), `timeout`, `internal` |
| 2 | The call is wrong, or a check refused it | `usage`, `thread`, `hooks` (section 5, rule 4) |
| 3 | Usage limit | `usage_limit` |
| 130, 143 | Stopped by SIGINT or SIGTERM | `interrupted` |

Section 7, "How a turn ends", gives the order in which the CLI picks the exit code of a run.

### Follow-up

`antigravity exec <access> resume <thread_id> ...` runs one more turn.

1. `<thread_id>` must match `^[A-Za-z0-9_-]+$`, the thread ID rule. The state root must have the file `threads/<thread_id>`, with that name in the same letter case, and the run folder that it names. Else exit 2 (`thread`).
2. As with Codex, the caller passes the access flags again, each `--read-root` and `--untrusted` too, and `-i` and `--output-schema` again. The CLI does not keep them: a follow-up without `--untrusted` or `--search` is trusted (risk 24). Without `-s` the turn is `read-only`. Without `-C` the project is the current folder.
3. `agy` runs with `--conversation=<thread_id>` in the thread's run folder, because a resumed conversation runs the hook of its original folder first.
4. An `agy` before 1.5.20 starts a new conversation, with no error, for an ID that it does not know (GP README). So the first conversation ID in `agy`'s events must be `<thread_id>`. Else the CLI stops `agy` as at the time limit (section 7) and exits 2 (`thread`). Stdout then has only `turn.failed`, and no thread file is written. Since 1.5.20, `agy` exits with the error `conversation "<id>" not found`, in a result event that has `<thread_id>`. The call then exits 1 (`agy_error`) with that message (section 7, "How a turn ends", item 3).

## 4. Run folder

The state root holds `threads/<thread_id>`, a file that names the thread's run folder, and `runs/<run-id>/`, one run folder per thread. A run folder holds `.agents/hooks.json` (the gate), `control/` (the policy, the profile and the gate log), `files/` (the `-i` copies), `scratch/` (the `TMPDIR` of the commands, and their `HOME` in an untrusted run) and `lock`. `ANTIGRAVITY_COMPANION_HOME` moves the state root, for tests. The state root holds copies of the caller's files, so the CLI sets its mode to 0700 in step 3 of each call (section 3, "Order of a call"): in a home folder that the `staff` group can open, other local users could read a folder of mode 0755.

- Set-up of a turn: the CLI empties `files/` and the gate log, writes the policy, the profile and `hooks.json`, and then copies the `-i` files. All are written for every turn: the flags can differ, and the plugin root changes on a plugin update (CC), so an old hook command would point at a deleted path. `scratch/` stays, so a follow-up finds the files of the turn before.
- The hook command runs the gate with the Node binary that runs the CLI. `agy` runs it with `sh -c` in the folder of `hooks.json`. The hook has a timeout, and `agy` denies a call whose hook runs past it.
- The thread file is written when `agy`'s first event gives the conversation ID.

### Lock

A thread takes one turn at a time (decision 16). The lock is the file `lock` in the run folder, opened with the macOS flags `O_EXLOCK` and `O_NONBLOCK`. While another process holds it, the open fails at once, and the call exits 2 (`thread`).

- The lock lives as long as the CLI. The system drops it when the CLI ends, also by SIGKILL, so no stale lock stays, and `agy` does not inherit it: Node opens files close-on-exec.
- The CLI ends, and frees the lock, only after `agy` has exited or was sent SIGKILL, on a signal and at the time limit too (section 7, "Stop"). A SIGKILL to the CLI alone would free the lock while `agy` runs: that is a mistake of the caller, and CD's "Stop a job" signals every group of the job.
- Pruning: in step 3 of each call, the CLI deletes each run folder whose policy is older than 30 days, and each thread file whose run folder is gone. A run folder with no policy is left alone, and an entry that cannot be deleted is skipped. It takes the folder's lock first, skips the folder when the lock is held, and checks the age again. A follow-up of a deleted thread exits 2 (`thread`). `agy`'s own conversations and images stay.

### Paths

- One helper, `realPath()`, makes every real path that goes into the policy, the profile or a rule, and every real path that the gate compares with them. It calls `fs.realpathSync.native`, which gives the letter case on disk: Node's plain `realpathSync` keeps `~/.GEMINI` as typed. It cuts `/System/Volumes/Data` from the front when the short path is the same file and is its own real path.
- The state root and `~/.gemini` are hidden, each by its real path and by its own path: a write root that holds a link to one could repoint the link, and a listing tool would list the target.
- No path that goes into the profile or a `--settings` rule, and no value of a wrapper variable (section 5), may hold `"`, `\`, `(`, `)` or a control character (`\p{Cc}`). Else the call exits 2 (`usage`), and the message names the path or the variable. The profile and the rules hold each path as is, and `agy` ignores a rule that it cannot parse (GD): a command would then have no rule. The home folder needs no check of its own: `~/.gemini` holds it.
- `<USERTMP>` is the parent of the real path of `getconf DARWIN_USER_TEMP_DIR`, because `$TMPDIR` can be unset. If that folder does not exist, or is not under `/private/var/folders/`, the call exits 2.
- The policy has `agyMcp` only when `~/.gemini/antigravity-cli/mcp` is a folder that is its own real path: a link there could open another folder to the file tools.
- In a shell command, the hook command and the wrapper, each value is in single quotes, with each `'` inside it written as `'\''`.

## 5. Sandbox

### Modes

| | `read-only` | `workspace-write` |
|---|---|---|
| Write roots | None | The project and each `--add-dir` |
| Read roots | The project and each `--read-root` | Also the write roots |
| Commands | In the sandbox: "What a command can do" | The same |
| File tools read | `files/`, `agyMcp`, and the read roots outside the hidden folders (section 6) | The same |
| File tools write | Nowhere | In the write roots, outside the guarded paths and the config folders (section 6) |

Each mode runs trusted or untrusted. A run is untrusted with `--untrusted` or `--search` (decision 4). An untrusted run differs in two ways: the profile has rule 3, and `HOME` is the scratch folder.

In both modes, `agy` runs in the run folder with the gate as its `PreToolUse` hook, the project, each `--add-dir` and each `--read-root` go to `agy` as `--add-dir`, and the gate rewrites each `run_command` call into the wrapper.

### The wrapper

`wrapCommand` in `scripts/lib/sandbox.mjs` builds it: `sandbox-exec -f <profile> env -i -C <project> <variables> dash -c <cleanup> _ <command>`.

- The gate allows the call and rewrites its `CommandLine` into the wrapper, its `Cwd` into the project and its `BypassSandbox` into `false`. `agy` checks its allow rules against the rewritten command. With `BypassSandbox` `true`, `agy`'s safety monitor blocked every command. With `false`, `agy` adds no sandbox of its own.
- `agy`'s own terminal sandbox must stay off. The CLI passes neither `--sandbox` nor the auto mode, and the saved setting `enableTerminalSandbox` in `~/.gemini/antigravity-cli/settings.json` must keep its default, off (GD). With it on, each command would run inside `agy`'s sandbox, where the nested `sandbox-exec` fails, so every command would fail. Its effect is not checked.
- `env -i` gives a command only these variables (decision 10): `PATH` from the CLI, or `/usr/bin:/bin:/usr/sbin:/sbin` when it is unset or empty; `LANG` and `TERM` from the CLI when they are set and not empty; `USER` and `LOGNAME` from `os.userInfo()`; `HOME` as the real path of the caller's home folder (section 4, "Paths"), or the scratch folder in an untrusted run; `TMPDIR` as the scratch folder; `XDG_CACHE_HOME` as `<scratch>/.cache`; and `SHELL` as `/bin/bash`. The shell adds `PWD`, `SHLVL` and `_`. `git`, `python3 -m venv`, `node` and `uv` run with them. `uv` needs `XDG_CACHE_HOME`, because a command cannot write in `~` outside the write roots.
- `env -C` starts the command in the project. `agy` does not always apply the gate's `Cwd`: with the run folder outside `$TMPDIR`, a command started in the run folder, which the profile hides, and `getcwd` failed. The cause is not known.
- The cleanup: `dash` runs the command in `bash`, then ignores SIGTERM, sends SIGTERM once to the command's process group, and exits with `bash`'s status. `agy` gives each command a group of its own (section 7, "Stop"). The cleanup is outside `bash`, so a `trap` or `exec` in the command cannot skip it: an `EXIT` trap inside `bash` 3.2 sometimes left a process, and the `dash` cleanup left none in the tests. It is a best effort: the `dash` shell runs in the same sandbox, and a command that kills it stops the cleanup (risk 5).
- A server and its client must run in one command: the cleanup stops the server when the command ends.
- A second `sandbox-exec` inside the wrapper fails with "sandbox_apply: Operation not permitted", so the model cannot swap the profile.

### The profile

`profileText` in `scripts/lib/sandbox.mjs` writes the profile for each turn. A later rule wins. The rules, in order:

1. Allow all, then close the network unless the network key is on.
2. Close all writes. Open `/dev/null`, `/dev/tty`, `/dev/dtracehelper`, `/dev/fd/` and each write root.
3. Only in an untrusted run: close the contents and the extended attributes of files (`file-read-data`, `file-read-xattr`) under `/Users`, `/Volumes`, `/private/tmp`, `/private/var/tmp` and `<USERTMP>`. Open them in each read root. With `file-read*`, `getcwd`, `git` and `venv` broke under `~/repos`, so `stat` and `listxattr` work everywhere (risk 7). An allow rule for reads must name `file-read-data` too. One more file opens to reads: Claude Code puts its own `rm` first on `PATH`, a script in `~/.claude/rm-guard/<id>/` that refuses to delete folders such as the home folder. Without the read, every `rm` fails. The script stays in use, and the rule opens no write.
4. Close the hidden folders to reads and writes. Open `files/` and the scratch folder to reads, and the scratch folder to writes.
5. Close the guarded paths to writes, and close the rename and removal of each folder above a guarded path that is a write root or lies in one (rule 5).
6. Close writes to each config folder, in any letter case, at any depth.
7. Close Mach lookups except four services, signals to other programs, the process info of other programs, app launch, Apple events and launchd jobs (decision 9). With network on, six more Mach services open, and Unix sockets stay closed except the DNS socket of `mDNSResponder`. One of the six is the keychain service, `com.apple.SecurityServer`: a command can then read keychain items that need no prompt, such as `gh`'s token.

Each root goes in as `(subpath "<real path>")`.

### What a command can do

| A command can | `read-only` | `workspace-write` |
|---|---|---|
| Read the roots, `files/` and its scratch folder | yes | yes |
| Read the contents or extended attributes of files under `/Users` (which holds `~`), `/Volumes`, `/private/tmp`, `/private/var/tmp` or `<USERTMP>`, outside the roots | yes; in an untrusted run only the `rm` guard ("The profile", rule 3) | yes; in an untrusted run only the `rm` guard ("The profile", rule 3) |
| Read any other path, such as `/usr`, `/opt/homebrew`, `/Applications`, `/Library` and `/etc` | yes | yes |
| Read the state root, other than `files/` and its scratch folder, or `~/.gemini`, also inside a root | no | no |
| Write the write roots | no | yes |
| Write a guarded path, or move a folder above one (rule 5) | no | no |
| Write its scratch folder, which is its `TMPDIR` and holds its `XDG_CACHE_HOME`, and in an untrusted run is its `HOME`, unless a guarded path or a config folder covers it ("The profile", rules 5 and 6) | yes | yes |
| Write in a config folder, or anywhere else but `/dev/null`, `/dev/tty`, `/dev/dtracehelper` and `/dev/fd/` | no | no |
| Use the network | no | only with the network key |
| Connect to a Unix socket | no | no. With network on, only `mDNSResponder` |
| Read the clipboard, signal or list other programs, start an app or a launchd job | no | no |
| Use the keychain, such as `security list-keychains` or `gh`'s token | no | only with the network key |
| Read user preferences (`defaults read`) | yes; no in an untrusted run | yes; no in an untrusted run |

The writable scratch folder differs from Codex `read-only`, which cannot write its `TMPDIR`: code that saves temp output runs here in `read-only`.

`tests/live/sandbox-probe.mjs` checks each row with `sandbox-exec` directly.

### Rules that keep the sandbox whole

1. **The profile file is out of reach.** It is in `control/` under the state root, where no profile lets a command write: only the scratch folder there is writable.
2. **No write root may hold a protected folder.** Protected are the hidden folders (section 4, "Paths"), the plugin root, and the Node binary that runs the hook, by its path and its real path: a job could replace that binary, and the next hook would run its code outside the sandbox. If a write root is one of them, holds one, or lies inside one, the call exits 2 (`usage`). A later deny rule is not enough: a command can rename the parent of a protected folder and put a link in its place. So a `workspace-write` job on this repository fails while the plugin is loaded from the working tree (`claude --plugin-dir`). It works with the installed copy.
3. **A read root may hold the state root or `~/.gemini`.** The profile hides them from commands, except `files/` and the scratch folder, and the gate hides them from the file tools, except `files/` and `agyMcp`. The plugin root stays readable: its code is not secret.
4. **No other `agy` config.** `agy` could run hooks, plugins, sidecars and MCP servers from its config outside the sandbox. So the call exits 2 (`hooks`), and names the path, when the CLI finds any of these:
   - In a root, in a parent of a root up to `/`, or in a parent of the run folder: an `agy` folder that is a link, or that holds an entry named `hooks.json`, `plugins`, `plugins.json`, `mcp_config.json` or `sidecars`, of any file type; a `.gemini` that is a link; or a `.gemini/config.json` (GD: at a repository root, its `personal_customization_dir` makes `agy` read the `.agents` of another folder).
   - In `~/.gemini/config`: a `hooks.json` or a `plugins.json`, or any entry in `plugins/` or `sidecars/`. Every installed `agy` plugin counts, enabled or not: GD and the `agy` binary say that a plugin can hold hooks, MCP servers and sidecars, and that `plugins.json` names plugin folders elsewhere. `agy plugin uninstall <name>` removes one.
   - A link at `~/.gemini`, `~/.gemini/config`, `config/plugins`, `config/sidecars` or `config/mcp_config.json`, wherever it points: a link could point into a write root, where a job could then write a hook or an MCP server.
   - A folder that cannot be listed, or a name that cannot be looked up. Rule 4 reads no file's content, so a file that cannot be read counts only by its name.

   Names match in any letter case: each folder is scanned with a pattern, and each name is also looked up with `lstat`, so that the file system's own matching decides (APFS finds `mcp_conﬁg.json`, with U+FB01, as `mcp_config.json`, and a pattern misses it). The run folder is not checked as a parent of itself: it holds the gate's own `hooks.json`, and a job can write there only in `scratch/`. A read root at or inside a run folder is checked like any root, so it finds that `hooks.json`, and the call exits 2 (`hooks`). A write root there exits 2 (`usage`) first, by rule 2. `agy`'s built-in plugins in `~/.gemini/antigravity-cli/builtin` are not checked: they come with `agy`, and a job cannot write there. Only `<root>/.agents/hooks.json` was seen loaded by `agy`. The other places come from the `agy` binary and GD (risk 2). Tests check that the CLI refuses each place. No flag skips this check.
5. **Guarded paths in a write root** (decision 15). Commands can read them, and file tools too under the read rule (section 6). No job can write, rename or delete them.
   - CXS: Codex keeps these read-only at the top of each writable root: `.git` as a folder or a file, the git folder that a `.git` pointer file names, and `.agents`, `.codex` and `.aws` when they are folders.
   - The plugin guards each write root's `.git`, `.codex` and `.aws` that exists when the turn starts, of any file type. A `.git` that is a file, or a link to one, is a pointer when its text starts with `gitdir:`, and its path is guarded too (a relative path starts at the write root; an empty path is not followed). For each such name and pointer, the CLI follows the path as the file system does and guards the name, each link that it passes, also links reached through other links, and the place that it leads to: a job that replaced such a link would change what the name means. If a `.git` file cannot be read, or a path stops inside a write root at a part that is missing or cannot be looked up (such as `EACCES`), the call exits 2 (`usage`): a job could make that place. A path that stops outside every write root guards only the links passed before the stop. A link loop ends the walk, with no exit 2, and the links passed stay guarded. `.agents` is a config folder, closed at any depth. Codex does not guard the `commondir` of a worktree, and the plugin does not either.
   - A guarded path counts when it lies inside a write root or holds one. The guard wins: a write root that is, or lies inside, a guarded path takes no writes. How Codex treats such a root is not checked.
   - The profile closes the guarded paths ("The profile", rule 5): a deny on the path of a link stops `rm`, `mv` and `ln -sfn` on the link, and the rename rule stops an `mv` of the root spelled in another letter case. The gate denies a file-tool write in one (section 6).
   - In a repository whose `.git` is guarded, `git status` and `git diff` work, and `git add` and `git commit` fail. A repository that a job makes during the turn is not guarded yet. `git log` is not checked. The run rules tell the model to leave its changes in the files.
   - A guarded name that a job makes during a turn, such as a `.git` from `git init`, is guarded from the next turn on. A missing `.codex` is not guarded, unlike in Codex: the profile compares the path of a new file as typed, so `.CODEX` would pass.

## 6. Tool gate

One script, `scripts/tool-gate.mjs`, for every turn. It reads the policy, decides, and prints one JSON object. It allows a tool by default (decision 12). A missing policy, a policy with no known mode, or an error in the gate gives a deny. Each deny has a reason for the model, which says what to do instead where there is a way. The gate adds each deny to `control/gate.log` when it can. A deny that cannot be logged still stands.

### Rules per tool

The lists of tool names and of path keys are in `scripts/tool-gate.mjs`. A path argument is a key of that list that the call has, with a value that is not `null`. An empty `ImagePaths` list names no path. A path argument of the wrong type denies the call, whatever the class: `ImagePaths` must be a list of strings, and the other keys strings.

| Class | Tools, for example | Rule |
|---|---|---|
| Command | `run_command` | Rewritten into the wrapper (section 5). Denied when `CommandLine` is not a string or has a NUL byte, and when `IsDaemon` is set and not `false`: the run cannot check or stop a daemon |
| Needs a person | `ask_question` | Denied: no one can answer in a headless run |
| Web | `search_web`, `read_url_content` | `search_web` only with `--search`. `read_url_content` is denied: a headless `agy` does not offer it, and its argument names are not known |
| Read by path | `read_file`, `list_dir`, `generate_image` | The read rule below |
| Write by path | `write_file`, `edit_file` | Denied in `read-only`. In `workspace-write`, the write rule below |
| Runs code outside the sandbox | `notebook_execution`, `schedule` | Denied |
| Changes `agy`'s own data | `delete_knowledge` | Denied |
| Browser | `open_browser_url`, `browser_*` | Denied: a headless `agy` does not offer them, and a browser can open `file://` pages outside the roots |
| Any other tool | `invoke_subagent`, `send_message`, `call_mcp_tool`, `finish` | Allowed, unless the call has a path argument: the gate does not know whether such a tool reads or writes |

A subagent's tool calls go through the same gate. `agy` runs safety monitors of its own after the gate (risk 19).

### Path rules

| Rule | |
|---|---|
| Read | The call must have a path argument, except `generate_image`. Each path must be absolute, with no `..` part, and must be its own real path, compared after removing `.` parts, empty parts and a trailing `/`: no link in any part, and each name as it is on disk. It must lie inside `files/` or `agyMcp`, or inside a read root and outside the hidden folders. The deny reason tells the model to read other files with a command, such as `cat`. A tool that lists or searches a folder is also denied when a hidden folder lies inside the path. A path that does not exist is denied |
| Write | The call must have a path argument. Each path must be absolute, with no `..` part and no config folder in it. As written, it must lie under a write root, at a folder boundary. From the outermost write root that holds it, the gate checks each part that exists with `lstat`: a link denies, also a dangling one, and so does any `lstat` error other than a missing part. Parts that do not exist yet are allowed. The path must not lie inside a guarded path, compared as written, and no part that exists may be a guarded path, compared by device and inode, so that the file system decides which names are that path, such as `.GIT` |

The file tools run outside the sandbox: the gate checks a path, and then `agy` acts on it. In `read-only`, no job process can write any part of a path that the read rule accepts: each part is a real folder or file in a root, `files/` or `agyMcp`, and the job can write none of them. A write starts its check at the outermost write root, whose parent no job can write. A gap remains in `workspace-write`, and in any mode while another process writes in a read root, such as a job in `workspace-write` or a process left over from an earlier turn: risk 4. The read rule stays within the read roots also in a trusted run: `agy` refuses a `read_file` of a file outside its `--add-dir` folders and its own folders in a headless run, and the run ends with no answer. A rule that opened it would let `agy` read the hidden folders when the gate gives no answer (risk 15).

### Settings

`settingsFor` in `scripts/lib/policy.mjs` builds the `--settings` value. `agentMode` `""` selects the Default mode, as in GP: in Auto mode, `agy` ran commands that no rule allowed (GP README). The `permissions` key replaces the user's saved list (GP README). The Project and Shared scopes are not checked (risk 20).

When `agy`'s own check refuses a call in a headless run, the run ends with an empty answer. When the gate denies a call, the model sees the reason, and the run goes on. So the gate denies each call that `agy` would refuse, and `permissions` allows the calls that the gate allows and that `agy` needs a rule for:

| Rule | Mode | Why |
|---|---|---|
| Allow `command(<the wrapper without the command>)` | Both | `agy` refuses a command that no rule allows |
| Allow `write_file(<write root>)`, one per write root | `workspace-write` | One rule covers `write_file` and `edit_file` |
| Allow `mcp(*)` | Both | Without it, `agy` refused `call_mcp_tool`, and the run ended with no answer |
| Deny `write_file(<path>)` for each guarded path, and for each config folder name at the top of each write root | `workspace-write` | A second guard when the gate gives no answer |

`read_file` needs no rule, and neither do `search_web`, `invoke_subagent`, `generate_image` and `send_message`. Not checked: whether the `write_file` rule covers the five other write tools. A headless `agy` never offered them.

The rules are also a second guard for a call that the gate gives no answer to (decision 14). These facts hold for `agy` 1.5.20 (risks 15 and 20). `agy` denies the call when the hook exits with a non-zero code, is killed, prints text that is not JSON, or runs past its timeout. When the hook exits 0 and prints nothing, `agy` decides by its own rules alone. The gate prints a decision for each error that it catches, so it gives no answer only when Node cannot start or dies, which `agy` denies. `agy` compares a `command(...)` rule word by word: with the whole wrapper as the rule, it refused a command with another profile, a command without `env -i`, a second command after `;`, a `$(...)` word and a `>` redirect. So with no answer from the gate, a command runs only inside this turn's wrapper. What stays open then: risk 15.

### MCP

Rule 4 refuses MCP config in a root, a parent of a root and a global plugin. So of the places that the plugin knows, only the user's global `~/.gemini/config/mcp_config.json` loads MCP servers (risk 2). The model reads an MCP tool's description in `agyMcp` with a file tool before it calls the tool. An MCP server runs outside the sandbox: risk 18.

### Images

`agy`'s image subagent saves each image at the top of `~/.gemini/antigravity-cli/brain/<thread_id>/`, which a sandboxed command cannot read. So the CLI copies the images (decision 13; `scripts/lib/images.mjs`, ported from GP):

1. Before and after the turn, it lists the image files at the top of that folder, each with its size, modification time and inode. Image files are regular, not empty, and have an image extension. It finds the folder from the real `~/.gemini`. `antigravity-cli`, `brain` and the thread's folder must be real folders: a link there could lead to any folder. If one is not, or a folder cannot be listed, it lists no images. A new thread has none before its turn. The caller's image check fails an image job with no image (CD).
2. It copies each image that is new or changed into the folder of `-o`, in name order, with GP's `copyRegularFile`: `O_NOFOLLOW`, the same open file, and no overwrite. A name that the folder already has, `-o` too, gets `-2`, `-3` and so on before the extension. `agy`'s folder is not changed.
3. Each copy gets an `image.saved` line (section 3, "Output"). If a copy fails, the call exits 1 (`internal`), and the message names the image. The copies made before it stay, with their lines.

### The run rules

The CLI adds the block in `prompts/run-rules.md` after the caller's prompt. It names the project, the write roots and the `-i` copies, and tells the model the limits of the run. The file that `tee` saved stays the caller's own bytes.

## 7. Runner

`scripts/lib/agy-runner.mjs`, ported from GP. `agy` runs in the run folder and in the CLI's process group. The prompt goes to `agy` on stdin as one stream-json message (GP). Its flags: the model ID, each root as `--add-dir`, `--conversation` on a follow-up, stream-json in and out, `--disable-slash-commands` (so a prompt that starts with `/` does not run as a local `agy` command), `--settings`, `--json-schema` with a schema, and `--print-timeout`. Each flag with a value has the `--flag=value` form, so `agy` cannot take a neighboring flag as the value.

### How a turn ends

The thread ID is the conversation ID of `agy`'s first event that has one. An empty `conversation_id` counts as none. The answer, without a schema, is the result's `response`, a string that is not blank. With a schema, it is the result's `structured_output` as JSON text, also when that is `null`, `false`, `0` or `""`. A result with no such key has no answer.

When `agy` ends or is stopped, the first of these that applies decides the exit:

1. The CLI stopped `agy` ("Stop"): on SIGTERM or SIGINT, exit 143 or 130 (`interrupted`); at the time limit, exit 1 (`timeout`); on a follow-up whose first conversation ID is not `<thread_id>`, exit 2 (`thread`, section 3, "Follow-up"); when the CLI could not go on, such as on a closed stdout or a first ID that breaks the thread ID rule, exit 1 (`internal`).
2. `agy` could not start: exit 1 (`agy_error`).
3. `agy` exited with a non-zero code, or its last result has the status `ERROR`. Text that says the model is unknown gives exit 2 (`usage`). A used-up quota or rate limit, by GP's test, gives exit 3 (`usage_limit`). All else gives exit 1, in this order: `agy_error` for a content-safety block or a sign-in error; `timeout` when `agy` printed its time-limit notice; `agy_error` for any other error that `agy` reported; `timeout` for a bare exit 3 after `agy` ran its whole time limit (`agy` uses code 3 for its time limit and for other errors); else `agy_error`.
4. `agy` reported a content-safety block, in an `AGY_ERROR` line, an error step, the result's error or a stop reason, though it exited 0 (GP README). The answer text is never checked. Exit 1 (`agy_error`).
5. `agy` printed its time-limit notice: it can return a partial answer with exit 0. Exit 1 (`timeout`).
6. There is no `result` event, its status is there and is not `SUCCESS`, or no event gave a conversation ID. Exit 1 (`agy_error`).
7. `agy` compacted the conversation, and the answer is empty or an error step came before the compaction: the model most likely lost the task (GP README). Exit 1 (`agy_error`).
8. The turn has no answer: `agy` can report success with no structured output (GP README, `agy` issue 1065), or end a run when its own check refuses a call (section 6, "Settings"). Exit 1 (`empty`), and the message names the calls in the gate log and in `agy`'s `denied_actions`.
9. Else the turn has an answer, and the CLI writes `-o` and the images (section 3, "Output").

### Attachments

Each `-i` file must be a regular file. A link as its last part, or a link in a folder of its path that root does not own, exits 2, as in GP. Media over a size cap, and AAC and FLAC, exit 2 (GP README, "Media"). The check and the copy into `files/` use the same open file, so the file cannot be swapped in between, and the copy holds at most the size that the file had at the check. An `.m4a` file is copied as `.mp4`. The run rules give the model the path of each copy.

### Stop

- `agy` runs each command in a process group of its own. In a test, SIGTERM to `agy`'s group ended `agy` and its running command within 3 seconds.
- The CLI starts `agy` in its own process group, so CD's `kill -- -<pgid>` reaches both. CD's stop steps 3 to 5 then end the command groups.
- On SIGTERM or SIGINT, from the CLI's first line of code on, also while it reads the prompt, the CLI sends SIGTERM to `agy` if it runs, and SIGKILL 3 seconds later, writes the last line, and exits 143 or 130. A signal that comes while the CLI writes `-o` and the images ends the call with 143 or 130 after those writes. It aims to end before CD's stop steps send `kill -9`, 5 seconds after the first signal. A long file operation, or a write to a full pipe, can delay it past that, and `kill -9` then ends it.
- The time limit of a turn is 2 hours from `agy`'s start (`--print-timeout`). If `agy` has not exited shortly after it, the CLI stops `agy` as above. Both ways exit 1 (`timeout`), also when `agy` returned a partial answer. Without a limit, a run can wait on `agy`'s background tasks. Runs over 20 minutes are not tested.
- `agy` waits for a running command before it ends the turn, so a command that never ends holds the turn until the time limit. The run rules tell the model not to start one.

## 8. Tests

The commands are in the README, "Development".

- No unit test needs `agy`: the runner takes a fake spawn function, and the CLI tests run `bin/antigravity` with `tests/fake-agy.mjs` as `agy` on `PATH`.
- `tests/live/sandbox-probe.mjs` checks each row of section 5, "What a command can do", with `sandbox-exec` directly. It checks every row in an untrusted run, and the rows that differ in a trusted run also in a trusted run. It needs macOS and no `agy`. It never prints the clipboard: it checks only that a command reads none of it.
- `tests/live/acceptance.mjs` runs the live cases on `gemini-4-hydrogen-low`. Each case states its turns and its pass rule in the code. A case checks that a command in a trusted run reads a file under `~` outside the roots, and that one in an untrusted run cannot.
- The acceptance tests and the CLI unit tests keep their state root in `/private/tmp` by default, outside `<USERTMP>`: `agy` applied the gate's `Cwd` only for a run folder under `$TMPDIR`, and that once hid a bug (section 5, "The wrapper"). The acceptance tests refuse an `ANTIGRAVITY_COMPANION_HOME` inside `<USERTMP>`. The probe runs no `agy`, so its state lives in the user temp folder.
- Of the file tools, the live cases call only `read_file`, `write_file` and `edit_file`: the tested headless `agy` offered the model no other file tool. Unit tests cover the gate rules for the others.
- MCP has no live case: it would need a change to the user's global `agy` config. Unit tests cover it.
- A usage limit cannot be forced. Unit tests cover exit 3 with GP's error texts.

## 9. Risks and facts not checked

1. **A global `agy` hook, plugin, `plugins.json` or sidecar stops every run** until the user removes it, also a disabled plugin or one that holds only text. Section 5, rule 4.
2. **Rule 4 may miss a place that `agy` loads code from,** because its places come from docs and the `agy` binary, and only one is tested. Code from such a place runs outside the sandbox. Section 5, rule 4.
3. **`GEMINI.md`, `AGENTS.md`, rules and skills in a root may be loaded as text.** A job can write them in a write root, and later `agy` sessions there load them. They can steer the model, inside its limits, as any file that a job reads can. Codex has the same exposure for its own rule files. Give a job with untrusted input `--untrusted` (risk 13).
4. **A file-tool path can be swapped after the check** in `workspace-write`, or in any mode when another process writes in a read root. A job process that still runs can swap a part of the path for a link between the gate's check and `agy`'s read or write, and so reach outside the roots. This is not closed. `agy` applied a `deny` rule to the place that a link led to; whether it does so for an allow rule is not checked. Keep untrusted input in `read-only` jobs with `--untrusted`. Section 6, "Path rules".
5. **A process can outlive its command:** one that starts its own session, ignores SIGTERM, or kills the cleanup shell escapes the cleanup. If `agy` is killed with SIGKILL, its running command is not stopped. Such a process can still write after the turn has ended and the thread's lock is free. Section 5, "The wrapper".
6. **The profile starts from `allow default`.** IOKit, the folders outside the closed ones, and every operation that no rule names stay open. With network on, the keychain service is open (risk 13). A leak through a door that no one tested is possible. Section 5, "The profile".
7. **`stat` and `listxattr` work in the hidden folders, and in an untrusted run outside the roots.** File names, sizes, times and the names of extended attributes leak. Contents and attribute values do not.
8. **Writes under `HOME` fail.** In a trusted run, `HOME` is the caller's home folder, which no job can write outside the write roots. A tool that writes there, other than its cache through `XDG_CACHE_HOME`, fails as in Codex `read-only`: `npm` cannot write its logs in `~/.npm`. In an untrusted run, `HOME` is the scratch folder and `/Users` is closed, so the caller's git and tool config is missing, and some builds fail where Codex runs them. A `--read-root` opens a folder.
9. **The network mode was tested on one site with `curl`, Python, Node and `git ls-remote`, and with `gh` on GitHub.** The acceptance tests repeat only `curl`, a Unix socket and the keychain. A tool that needs another Mach service fails, and the sandbox log names the service.
10. **No `max` or `ultra` effort.** Section 3, "Flags". CD asks for no more than `xhigh`.
11. **`sandbox-exec` is marked deprecated in its man page, and `agy` changes fast.** An update of macOS or `agy` can break the sandbox or the gate. The probe and the acceptance tests show a break.
12. **Programs are found on `PATH`.** A command named `antigravity` from another program would clash with `bin/antigravity`, and CD would send it the prompt. CD picks the route when `command -v antigravity` finds a program, and it does not check which one. After install, the test found the plugin's in foreground Bash, background Bash and a teammate's Bash. The CLI runs the first `agy` on the caller's `PATH`: a job that can write a folder on that `PATH` can put a program there that runs later outside the sandbox, as with Codex. claude.ai and Cowork do not install a plugin that has a `bin/` folder (CC).
13. **Data can leave a job in these known ways:** Google gets all that the model reads, and in a trusted run the model can read any file outside the hidden folders, such as `~/.aws` or `~/.ssh`; `search_web` queries, with `--search`, can carry any text that the model has seen; commands with the network key can send what they read, also keychain items that need no prompt, such as `gh`'s token; the tools of the user's global MCP servers reach what those servers can (risk 18); and when the gate gives no answer, whatever `agy`'s own rules allow, `search_web` too (risks 15 and 20). The gate denies the tools known to open web pages, `read_url_content` and the browser tools, and allows a tool that it does not know (risk 17). Untrusted input in a trusted run could steer the model to read secrets and send them out these ways, so such a job needs `--untrusted`, as Codex needs its permission profile (CD). The CLI cannot tell untrusted input from trusted input: only `--search` turns `--untrusted` on by itself. Section 6, "Rules per tool".
14. **One run per case backs most facts here.** A flaky behavior may be missed. The probe and the live tests repeat the key cases.
15. **With no answer from the gate, only `agy`'s own rules hold.** GD says that `agy` ignores a hook's non-zero exit, so another `agy` version may give no answer on more gate failures than 1.5.20 does. `write_file` can then write anywhere in the write roots: the `deny` rules keep it out of the guarded paths and of the config folders at the top of a write root only when the path has the letter case on disk, and the gate's check for links is gone. `search_web` works without `--search`: `agy` has no rule for it (GD). What `agy` then lets the file tools read is not checked. Section 6, "Settings".
16. **A hard link that already exists in a write root, to a file outside it or inside a guarded path, lets a write change that file.** The gate compares only the path and the inode of a guarded entry, not of the files in it. A job cannot make such a link: `ln` of a file outside the roots, and of a file in `.git`, fails in the sandbox. Only a write root that already holds one is exposed. Section 6, "Path rules".
17. **The gate allows a tool that it does not know** (section 6, "Rules per tool"). A newer `agy` could add a tool that runs code or touches files without a path argument, and that tool would act outside the sandbox. The `init` event of each new `agy` lists its tools. Decision 12.
18. **An MCP server from the user's global config runs outside the sandbox,** with the caller's environment, and its tools reach anything that the server can. The user chooses the servers. Section 6, "MCP".
19. **`agy`'s own safety monitors, which are model calls, run after the gate allows a call.** A monitor can block an allowed call, with "This tool call was blocked due to potential violation of a security policy", and end a run early. The gate does not control them. The acceptance tests show a new block.
20. **Some `agy` settings are outside the plugin's reach.** `agy` gets the CLI's environment, and its binary names variables such as `ANTIGRAVITY_APP_DATA_DIR` and `ANTIGRAVITY_PERM_GRANTS`. Its changelog says that permission rules per project live in `~/.gemini/config/projects/` and win over the global settings, and GD says that `agy` combines the global rules with those of the Project and Shared scopes. Whether such a rule widens a run's allow list is not checked.
21. **A repository can make a folder of a write root read-only for the job.** A hostile `.git` pointer can name any folder in a write root, also the write root itself, which then takes no writes. It only removes writes. Whether Codex behaves the same is not checked. Section 5, rule 5.
22. **On a volume that keeps letter cases apart, some names are found only in lower case.** Rule 4 finds the global names `~/.gemini`, `config`, `plugins`, `sidecars` and a linked `config/mcp_config.json` only by `lstat`, not by a pattern scan, and the fallback `deny` rules name the five config folders of a write root in lower case, so an existing `.Agents` there gets no rule by its name on disk. Whether `agy` reads its config in another letter case there is not checked. The gate still denies writes to `.Agents`, so the second gap matters only when the gate gives no answer (risk 15). Section 5, rule 4; section 6, "Settings".
23. **The guarded walk goes on where the file system would fail.** It drops `.`, empty parts and a trailing `/` after a file, goes up on `..` after a file, and ends a chain of more than 32 links as a loop. So it can guard a place that git cannot use. Where the file system succeeds, the walk follows the same parts, so it never guards less than the file system follows. Section 5, rule 5.
24. **The CLI does not keep `--untrusted` for a thread.** A follow-up without it and without `--search` is trusted, also in a thread that read untrusted input, as a Codex follow-up without its profile uses the plain sandbox (CD, "Codex, a follow-up"). CD repeats it with the other access flags. Section 3, "Follow-up".
