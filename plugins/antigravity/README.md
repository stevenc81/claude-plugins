# antigravity

Run Gemini jobs through the Antigravity CLI (`agy`) with the command line of `codex exec`, with commands in a sandbox. The plugin is for the conduct skill of the [orchestrate plugin](../orchestrate/README.md), which writes `antigravity exec ...` where it writes `codex exec ...`. That README has the setup of the whole team.

The plugin has one command, `antigravity exec`, and no slash commands, skills, agents or hooks for Claude Code. [docs/design.md](docs/design.md) holds every rule, limit and risk of the plugin, with the reason for it: the flags and exit codes are in [section 3](docs/design.md#3-the-exec-cli), and the modes and the sandbox in [section 5](docs/design.md#5-sandbox).

## Requirements

- **macOS.** Tested on macOS 27.2.
- **Antigravity CLI** (`agy`), installed as [Google's guide](https://antigravity.google/docs/getting-started?tab=cli) says, and signed in: run `agy -p hello` once in a terminal. The tested version is in [docs/design.md](docs/design.md).
- **Node.js 20 or later.** The tests ran on Node 26.13. Node 20 and 22 are not checked.
- **Claude Code**, not claude.ai or Cowork: they do not install a plugin that has a `bin/` folder.

## Install

```bash
/plugin marketplace add stevenc81/claude-plugins
/plugin install antigravity@stevenc81
/reload-plugins
```

Claude Code puts the plugin's `bin/` folder on the `PATH` of its Bash tool. Your own terminal finds `antigravity` only if you add that folder to its `PATH`.

## Example

A read-only review of a project. The answer goes to `out.md`, and the JSON lines of the run go to `out.jsonl`:

```bash
mkdir -p /tmp/review && antigravity exec --skip-git-repo-check --json -C ~/repos/my-project -s read-only -m gemini-4-neon -c model_reasoning_effort=high -o /tmp/review/out.md - > /tmp/review/out.jsonl <<'EOF'
List the three riskiest functions in src/, each with its file and line.
EOF
```

## Development

```bash
cd plugins/antigravity
npm test                              # unit tests; need no agy
node tests/live/sandbox-probe.mjs     # the sandbox, with sandbox-exec; needs no agy
node tests/live/acceptance.mjs A8     # one live case; real agy runs on gemini-4-hydrogen-low
```

The notes on the tests are in [design, section 8](docs/design.md#8-tests).
