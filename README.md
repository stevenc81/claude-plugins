# claude-plugins

The Claude Code plugins I use every day, in one marketplace.

| Plugin | What it does |
|---|---|
| [orchestrate](plugins/orchestrate) | Runs a small team of Claude, Codex and Gemini agents, and picks a model for each job. |
| [gemini](plugins/gemini) | Fact-checks a conversation with Gemini and live web search, through the Antigravity CLI. |
| [antigravity](plugins/antigravity) | Runs Gemini jobs through the Antigravity CLI with the command line of `codex exec`, and with commands in a sandbox. |
| [show](plugins/show) | Shows pictures and plays narrated videos inline in the terminal, in Ghostty or kitty. |
| [self-improve](plugins/self-improve) | Improves a folder or a live target toward a goal in rounds, and tells you after each round if it got better or worse. |
| [specialists](plugins/specialists) | Makes one specialist agent per area, each with its own memory, so it keeps what it learns across sessions. |

## Install

```
/plugin marketplace add stevenc81/claude-plugins
/plugin install show@stevenc81
```

Use the same `install` line for `gemini@stevenc81`, `antigravity@stevenc81`, `orchestrate@stevenc81`, `self-improve@stevenc81` or `specialists@stevenc81`. Installing self-improve also installs orchestrate. Orchestrate installs no other plugin: its [README](plugins/orchestrate/README.md) says which Gemini plugin to add on which system. Each plugin's README lists what it needs on your machine.

## Updates

The plugins have no version numbers. Claude Code uses the git commit as the version, so every push to `main` is a new version. To get it:

```
claude plugin marketplace update stevenc81
claude plugin update <plugin>@stevenc81
```

Run the second line once for each plugin you installed: `orchestrate`, `gemini`, `antigravity`, `show`, `self-improve` or `specialists`. Then start a new session: `claude plugin update` says a restart applies the update. If an update adds a dependency, also run `/reload-plugins`: the Claude Code docs say that `claude plugin update` alone does not install it. To get updates without asking, turn on auto-update for the `stevenc81` marketplace under Marketplaces in `/plugin`.

## Licenses

Each plugin has its own license: orchestrate, show, self-improve and specialists use MIT, and gemini and antigravity use Apache 2.0.
