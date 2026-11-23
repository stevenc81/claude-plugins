# antigravity

Run Gemini jobs through the Antigravity CLI (`agy`) with the command line of `codex exec`. As in Codex, there are three modes: `read-only` and `workspace-write` run every command in a sandbox, and `danger-full-access` has no sandbox. The plugin is for the conduct skill of the `orchestrate` plugin: conduct writes `antigravity exec ...` where it writes `codex exec ...`.

The plugin has one command, `antigravity exec`. It has no slash commands, skills, agents or hooks for Claude Code. The design, with the source of each fact, is in [docs/design.md](docs/design.md).

## Requirements

- **macOS.** The sandbox is `sandbox-exec`. On another system, every call exits 2, in every mode. Tested on macOS 27.2.
- **Antigravity CLI**, signed in: run `agy -p hello` once in a terminal. Tested on `agy` 1.5.14.
- **Node.js 20 or later.** The tests ran on Node 26.13. Node 20 and 22 are not checked.
- **Claude Code**, not claude.ai or Cowork: they do not install a plugin that has a `bin/` folder.

## Install

```bash
/plugin marketplace add stevenc81/claude-plugins
/plugin install antigravity@stevenc81
/reload-plugins
```

Claude Code puts the plugin's `bin/` folder on the `PATH` of the Bash tool. So `antigravity` works in a Bash call, and not in your own terminal.

## Usage

One job, in one Bash call. This is the Codex line of the conduct skill with `antigravity` in place of `codex`:

```bash
ps -o pgid=,lstart= -p $$ > '<temp>/<job>/pgid'; tee '<temp>/<job>/prompt.md' <<'<end>' | antigravity exec --skip-git-repo-check --json -C '<project>' -s <sandbox> -m <model> -c model_reasoning_effort=<effort> -o '<temp>/<job>/out.md' - > '<temp>/<job>/out.jsonl'
```

A follow-up in the same thread. The thread ID is the `thread_id` of the first line of `out.jsonl`:

```bash
tee '<temp>/<job>/prompt-<n>.md' <<'<end>' | antigravity exec <access> resume <thread_id> --skip-git-repo-check --json -m <model> -c model_reasoning_effort=<effort> -o '<temp>/<job>/out-<n>.md' - > '<temp>/<job>/out-<n>.jsonl'
```

Grammar: `antigravity [--search] exec [flags] [resume <thread_id>] [flags] [-]`.

| Flag | Meaning |
|---|---|
| `-` or nothing | The prompt comes on stdin. A prompt in the arguments exits 2, and so does an empty prompt |
| `-C <dir>` | The project. Default: the current folder. Commands start there, in every mode |
| `-s <mode>` | `read-only` (default), `workspace-write` or `danger-full-access`. See [Modes](#modes) |
| `--add-dir <dir>` | One more folder to write. May repeat. Only with `workspace-write` or `danger-full-access` |
| `--read-root <dir>` | One more folder to read. May repeat |
| `-c sandbox_workspace_write.network_access=true` | Commands get network. Only with `workspace-write` or `danger-full-access`. In `danger-full-access`, commands always have network, so the key has no effect |
| `-m <family>` | `gemini-4-neon` (default), `gemini-4-argon` or `gemini-4-hydrogen` |
| `-c model_reasoning_effort=<effort>` | `low`, `medium`, `high` (default) or `xhigh`. Argon stops at `high` |
| `-o <file>` | Gets the final answer, and only on exit 0. The file is deleted when the turn starts |
| `--output-schema <file>` | A JSON Schema for the answer. `-o` then gets `agy`'s structured output. The CLI does not check it against the schema |
| `-i <file>` | A file for the model: image, PDF, video, audio or text. May repeat |
| `--json` | One JSON object per line on stdout |
| `--skip-git-repo-check` | Accepted, no effect |
| `antigravity --search exec` | Allows web search, in every mode. `exec --search` exits 2 |
| `resume <thread_id>` | One more turn in that thread |

Any other flag or `-c` key exits 2, and so does a flag given twice: a dropped flag could drop a limit.

What differs from `codex exec`:

- **In the sandbox modes, a job reads only its roots.** The roots are the project, each `--add-dir` and each `--read-root`. Codex reads the whole disk. Pass each input folder with `--read-root` and each input file with `-i`. Tools installed under `~`, such as `~/.cargo/bin`, need a `--read-root` too.
- **Models.** The CLI passes `<family>-<effort>` to `agy` as the model ID and checks neither part. `agy` refuses an unknown ID, and the call then exits 2 and says to run `agy models`. So `max`, `ultra`, Argon with `xhigh`, and a full ID in `-m` all exit 2.
- **The prompt** may have at most 190,000 bytes, with the run rules that the CLI adds after it (about 650 bytes, plus the paths of the project, the write roots and the `-i` files). A longer one exits 2: `agy` shows the model only the first 192,000 bytes of a message. Put large inputs in files.
- **A follow-up** takes the access flags again, as with Codex: `-C`, `-s`, the network key, `--add-dir` and `--read-root`. Without `-s` the turn is read-only. Pass `-i` and `--output-schema` again too. A thread is kept for 30 days after its last turn.
- **A background process ends with the command that started it.** A job that needs a server starts it and uses it in one command.
- **In the sandbox modes, `agy` hooks stop the run.** See [When a run is refused](#when-a-run-is-refused).

### Output

With `--json`, stdout gets one JSON object per line:

1. `{"type":"thread.started","thread_id":"<id>"}`.
2. Each `agy` event as `agy` wrote it: `init`, `step_update`, `result`. These lines have an `event` key and no `type` key. They show each tool step, so a live job can be told from a stuck one.
3. One last line, on every exit: `{"type":"turn.completed","thread_id":"<id>"}` or `{"type":"turn.failed","thread_id":<id or null>,"error":{"reason":"<reason>","message":"<text>"}}`.

Without `--json`, stdout gets only the final answer. On success, stderr is empty. On a failure, stderr gets the CLI's own line first, then the last 20 lines of `agy`'s stderr.

| Exit code | Meaning | `reason` |
|---|---|---|
| 0 | The turn ended with an answer, and `-o` holds it | none |
| 1 | The run failed | `agy_error` (also sign-in, compaction and content filter), `empty` (no answer; the message names the calls that the gate denied), `timeout`, `internal` |
| 2 | The call is wrong, or a check refused it | `usage`, `thread`, `hooks` (sandbox modes only) |
| 3 | Usage limit. stderr starts with `agy has no quota left` | `usage_limit` |
| 130, 143 | Stopped by SIGINT or SIGTERM | `interrupted` |

- A tool call that the gate denies does not fail the turn. The model sees the reason and goes on.
- The time limit of a turn is 2 hours. A turn that reaches it exits 1 (`timeout`), also when `agy` returned a partial answer.
- On SIGTERM or SIGINT, the CLI sends SIGTERM to `agy`, sends SIGKILL after 3 seconds, writes the last line and exits. `agy` runs in the CLI's process group, so `kill -- -<pgid>` from the `pgid` file reaches both.

## Modes

| | `read-only` | `workspace-write` | `danger-full-access` |
|---|---|---|---|
| Commands run in the sandbox | yes | yes | no: a command can do everything that you can |
| Commands write | only their scratch folder | the project, each `--add-dir`, and the scratch folder | anywhere |
| File tools read | the roots, the `-i` copies, and `agy`'s MCP tool descriptions | the same | anywhere |
| File tools write | nowhere | under the project and each `--add-dir` | anywhere |
| Network from commands | no | with the `-c` key | always |
| Command variables | a small fixed set | the same | yours, all of them |
| The `agy` hook check | yes | yes | no |
| Roots | the project and each `--read-root` | also each `--add-dir`, to write | the project, each `--add-dir` and each `--read-root` go to `agy` as workspace folders, and limit nothing |

In every mode, `agy` runs in a run folder that the plugin owns, with a `PreToolUse` hook, the gate (`scripts/tool-gate.mjs`). The gate rewrites every `run_command` call so that it starts in the project and ends its leftover background processes when it ends.

Use `danger-full-access` only where the job may do anything that you can do, as with Codex's mode of the same name. The CLI then passes `--dangerously-skip-permissions` to `agy`, writes no sandbox profile, and skips the hook check and the protected-folder check.

## What a run can do

### Commands, in the sandbox modes

The gate rewrites every `run_command` call into `sandbox-exec -f <profile> env -i -C <project> ... bash -c '<command>'`. `env -C` starts the command in the project: `agy` does not always apply the folder that the gate asks for. `agy --sandbox` is never used. In `danger-full-access` the rewrite is `env -C <project> bash -c '<command>'`, with no sandbox, and the command keeps your variables.

| A command can | read-only | workspace-write |
|---|---|---|
| Read the roots | yes | yes |
| Read `~`, `/private/tmp`, `/private/var/tmp`, the real `$TMPDIR`, other volumes | no | no |
| Read system paths (`/usr`, `/opt/homebrew`, `/Library`, `/etc`) | yes | yes |
| Write the write roots (the project and each `--add-dir`) | no | yes |
| Write its own scratch folder, which is its `HOME` and `TMPDIR` | yes | yes |
| Write elsewhere, or in a folder named `.agents`, `.agent`, `_agents` or `_agent` | no | no |
| Use the network | no | no, or yes with the `-c` key |
| Connect to a Unix socket | no | no, also with network on |
| Read the clipboard, signal or list other programs, start an app or a launchd job, read user preferences, list keychains | no | no |
| Read the value of an extended attribute outside the roots | no | no |
| Read the plugin's state folder or `~/.gemini`, also inside a root | no | no |

- A command gets only these variables: `PATH`, `HOME`, `TMPDIR`, `LANG`, `TERM`, `USER`, `LOGNAME` and `SHELL`. Your other variables, such as API keys, are not passed on.
- Temp files go in `$TMPDIR`. `/tmp` cannot be written. Bare `mktemp` worked in the tests: under this profile it makes its file in `$TMPDIR` (macOS 27.2).
- `tests/live/sandbox-probe.mjs` checks every row of this table with `sandbox-exec` directly.

### Tools

The gate allows every `agy` tool by default, as Codex allows its own tools. So subagents, images, MCP tools and new tools of a newer `agy` work. In the sandbox modes it sorts each call into one of these classes:

| Class | Tools | Rule |
|---|---|---|
| Command | `run_command` | Runs in the sandbox, in the project. Denied with `IsDaemon` or a NUL byte |
| Read by path | `read_file`, `view_file`, `list_dir`, `grep_search`, `find_by_name`, `generate_image` | The path must be absolute, with no `..` part. No folder in it may be a link or be written in another letter case than on disk; only the last part may be a link. As written and where it leads, it must lie inside a root, the `-i` copies, or `agy`'s MCP tool descriptions, and never in the plugin's state folder or `~/.gemini`. `list_dir`, `grep_search` and `find_by_name` may not name a folder that holds the state folder or `~/.gemini`. `generate_image` may have no path |
| Write by path | `write_file`, `edit_file`, `write_to_file`, `replace_file_content`, `multi_replace_file_content`, `sed_file`, `notebook_edit` | Denied in `read-only`. In `workspace-write`: under a write root as written, by an absolute path with no `..` part, no symlink and no `.agents` folder |
| Runs code outside the sandbox | `notebook_execution`, `run_workflow`, `schedule` | Denied. Use `run_command` |
| Needs a person | `ask_question`, `ask_permission`, `ask_custom_permission` | Denied: a headless run cannot ask |
| Changes `agy`'s own data | `delete_knowledge` | Denied |
| Browser | `open_browser_url`, `browser_*`, `read_browser_page`, `list_browser_pages`, `execute_browser_javascript`, `click_browser_pixel`, `capture_browser_*` | Denied. A headless `agy` does not offer them, and a browser can open `file://` pages outside the roots |
| Web | `search_web`, `read_url_content` | `search_web` only with `--search`. `read_url_content` is denied: a headless `agy` does not offer it |
| Any other tool | For example `invoke_subagent`, `send_message`, `call_mcp_tool`, `manage_task`, `finish` | Allowed, unless the call has a path argument: the gate does not know whether such a tool reads or writes |

- The path arguments are `AbsolutePath`, `Path`, `DirectoryPath`, `SearchPath`, `SearchDirectory`, `ImagePaths` and `TargetFile`. A call with one of them that is not a string (`ImagePaths`: not a list of strings) is denied, whatever the tool.
- In `danger-full-access`, the gate keeps only the command rewrite, the "Needs a person" class and the "Web" class, and allows every other tool and every path.
- A subagent's own tool calls go through the same gate.
- `agy` 1.5.14 also runs safety monitors of its own on each tool call, after the gate, in every mode (its log, one run per mode). A call that they block ends with "This tool call was blocked due to potential violation of a security policy", and the model is told to stop calling tools. The gate does not control them. One monitor blocked every command in `danger-full-access` while the gate set `BypassSandbox` to true, so the gate sets it to false in every mode.

### Images

`agy`'s image subagent saves each image in `~/.gemini/antigravity-cli/brain/<thread_id>/`, not in the project. The run rules tell the model to give the full path in its answer, and you copy the file from there. In the sandbox modes, a command cannot read that folder, because the sandbox hides `~/.gemini`.

### MCP

In the sandbox modes, only the MCP servers in your global `~/.gemini/config/mcp_config.json` load: the hook check refuses MCP config in a root. The model may read the tool descriptions that `agy` keeps in `~/.gemini/antigravity-cli/mcp` with a file tool, and call the tools. An MCP server runs outside the sandbox, with your environment (risk 18).

### When a run is refused

In the sandbox modes, `agy` would run hooks, plugins, sidecars and MCP servers from config folders outside the sandbox. So before each turn, the CLI exits 2 with the reason `hooks`, and names the file, when it finds one of these:

- In a root, in a parent folder of a root up to `/`, or in a parent of the run folder: a folder `.agents`, `.agent`, `_agents` or `_agent`, in any letter case, that holds `hooks.json`, `plugins`, `plugins.json`, `mcp_config.json` or `sidecars`.
- `~/.gemini/config/hooks.json` with a hook for any event.
- `~/.gemini/config/plugins/*/hooks.json`.
- Any entry in `~/.gemini/config/sidecars/`.

These also count: a folder with one of the four names that is a symlink, also an empty or a dangling one (a job could fill its target); `~/.gemini`, `~/.gemini/config`, its `plugins` or `sidecars` folder, or a plugin folder in `plugins`, that is a symlink, wherever it points; a global `hooks.json` that is not a plain file; and a file or folder that cannot be read. No sandbox-mode flag allows such a run. `danger-full-access` skips this check: with no sandbox, the hook adds nothing that the job could not do.

In the sandbox modes, a write root may not be, hold, or be inside the plugin's own folder, or the plugin's state folder or `~/.gemini`, each by its path and, when it is a symlink, by its target too; and it may not hold the Node binary that runs the CLI: that binary also runs the gate, outside the sandbox. Such a call exits 2 (`usage`). So a `workspace-write` job on this repository fails while the plugin is loaded from the working tree with `claude --plugin-dir`.

### State

`~/.antigravity-companion` holds one run folder per thread (`runs/<run-id>/`) and one file per thread (`threads/<thread_id>`). A run folder has the gate's `hooks.json`, this turn's policy and gate log, the sandbox profile (sandbox modes only), the `-i` copies, and the scratch folder. Each call deletes the run folders whose last turn is over 30 days old. `agy`'s own saved conversations and images are left alone. `ANTIGRAVITY_COMPANION_HOME` moves the state folder, for tests.

## Risks and facts not checked

The numbers are those of section 11 of the design.

1. **A global `agy` hook, plugin hook or sidecar stops every sandboxed run.** With one in `~/.gemini/config`, only `danger-full-access` runs: there the hook would run outside a sandbox anyway.
2. **What `agy` loads for an `--add-dir` root is not checked** beyond `<root>/.agents/hooks.json`: its parents, the other three folder names, and the other entries. The check covers all of them, up to `/`. If `agy` loads something that the check misses, code runs outside the sandbox.
3. **`GEMINI.md`, `AGENTS.md`, rules and skills in a root may be loaded as text.** A job can write `GEMINI.md` or `AGENTS.md` in a write root, and later `agy` sessions there load them. They can steer the model, inside its limits: they cannot widen the sandbox or the gate. Any file that a job reads can steer the model in the same way. Do not give one job untrusted input, private roots and `--search` together.
4. **The file tools run outside the sandbox.** The gate checks a path, and then `agy` acts on it. In `workspace-write`, a job process that still runs can swap a part of the path for a symlink between the check and the read or write, and so read or write outside the roots. This is not closed. Whether `agy`'s own rule follows symlinks is not checked. Keep untrusted input in read-only jobs: there a job can change no part of a path that the gate accepts.
5. **A job can leave a process behind.** It can switch off the wrapper's cleanup (`trap - EXIT`, `exec`) or start a new session. If `agy` is killed with SIGKILL, its running command is not stopped. The CLI keeps no record of command groups. A command that never ends holds the turn until the 2-hour time limit.
6. **The profile starts from `allow default`.** Other Mach services, IOKit and system folders outside the listed places stay open. Reading an existing keychain item is not tested. A leak through a door that no one tested is possible.
7. **`stat` works outside the roots.** File names, sizes, times and the names of extended attributes leak. Contents and attribute values do not.
8. **In the sandbox modes, tools under `~` cannot be read, and `HOME` is the scratch folder.** So your git and npm config is missing, and some builds fail where Codex runs them. Add a `--read-root`. On the test machine, `git`, `python3`, `node` and `uv` ran without one.
9. **The mode with network on was tested with four tools on one site.** A tool that needs another Mach service fails. The sandbox log names the denied service.
10. **No `max` or `ultra` effort.** Such a call exits 2.
11. **`sandbox-exec` is marked deprecated in its man page, and `agy` changes fast.** An update of macOS or `agy` can break the sandbox or the gate. In the sandbox modes, the `--settings` allow list is a second guard: if a new `agy` stops calling the hook, every command that is not wrapped needs an approval that a headless run cannot give. The probe and the acceptance tests show a break.
12. **A command named `antigravity` from another program would clash** with `bin/antigravity`. claude.ai and Cowork do not install a plugin that has a `bin/` folder.
13. **Everything the model reads goes to Google.** `search_web` queries can carry any text that the model has seen, so a `--search` job can leak what its roots hold. Search is off unless asked for, in every mode. `read_url_content` is always denied.
14. **Only one run per case backs most facts here.** A flaky behavior may be missed. The probe and the live tests repeat the key cases.
15. **The rule `command(/usr/bin/sandbox-exec)` does not name the profile.** If `agy` skips the hook, the model could run `sandbox-exec` with a profile of its own. The hook is the guard, and the acceptance tests show that it runs.
16. **A hard link that already exists in a write root to a file outside it lets a write change that file.** A job cannot make one: `ln` of a file outside the roots failed in the sandbox (one run). A hard link of your own becomes writable.
17. **The gate allows a tool that it does not know.** A newer `agy` could add a tool that runs code or touches files without a path argument, and that tool would act outside the sandbox. In the sandbox modes, a tool with a path argument is denied. The acceptance tests and the `init` event of each new `agy` show new tools. This is the same trust that Codex gives its own tools.
18. **An MCP server from your global config runs outside the sandbox,** with your environment. A tool of that server can reach anything that the server can. You choose the servers.
19. **`danger-full-access` has no sandbox and no read limit.** A job can read, change and send anything that you can. Use it only on purpose.

## Development

```bash
cd plugins/antigravity
npm test                              # node --test tests/*.test.mjs; needs no agy
node tests/live/sandbox-probe.mjs     # the sandbox table, with sandbox-exec; needs no agy
node tests/live/acceptance.mjs A8     # live cases A8 to A15, A22, A24 and A31 to A33; real agy runs on gemini-4-hydrogen-low
```

- The unit tests of the CLI run `bin/antigravity` with a stand-in for `agy` on `PATH` (`tests/fake-agy.mjs`).
- The acceptance tests use a new state root in `/private/tmp`, and remove it when every check passes. `ANTIGRAVITY_COMPANION_HOME` names another one, which must be outside `$TMPDIR`: `agy` applied the gate's folder only for a run folder under `$TMPDIR`, and that once hid a bug. The unit tests of the CLI keep their state root in `/private/tmp` for the same reason.
- A21 of the design, `command -v antigravity` in a Bash call with the installed plugin, has no script.
- A31 leaves its image in `~/.gemini/antigravity-cli/brain/`: it is `agy`'s own data.

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE). The runner, the gate and the attachment copy are adapted from the [gemini plugin](../gemini) of this repository.
