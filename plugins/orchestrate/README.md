# orchestrate

A skill that turns one Claude Code session into the conductor of a small agent team. The team can mix Claude, Codex and Gemini. For each job, the skill picks a model and an effort level from a table of public benchmark results. It also says how to brief each agent and how to check a claim with three vendors. When you ask for it, a low-cost mode moves jobs to cheaper settings of the same vendor.

## Goal

The skill sends each job to the model that is best at it, and it uses each plugin only for what it does well. Every run must be reliable: each teammate's result comes back to the conductor, or the conductor sees a clear failure and acts on it. The work must also be secure, and as simple as possible. Check every change against this goal.

The rules are in [`skills/conduct/SKILL.md`](skills/conduct/SKILL.md). The benchmark numbers, their sources and the reason for each model choice are in [`skills/conduct/evidence.md`](skills/conduct/evidence.md). The date the model facts were checked is at the top of `evidence.md`.

## What you need

- Claude Code.
- The Codex CLI (`codex`), signed in. It is needed only for jobs that the plan gives to Codex.
- For jobs that the plan gives to Gemini: the Antigravity CLI (`agy`), signed in, and one plugin from this marketplace:
  - On macOS: the [antigravity plugin](../antigravity/README.md). Gemini jobs then run through `antigravity exec`, with commands in a sandbox.
  - On other systems: the [gemini plugin](../gemini/README.md). Gemini jobs then run through `/gemini:ask` and `/gemini:review`, with no commands.

Conduct picks the Gemini route by itself (`skills/conduct/SKILL.md`, "How to call each vendor"). If you have both plugins on macOS, it uses the antigravity plugin. The plugin runs Codex through the Codex CLI, so it does not need OpenAI's codex plugin.

## Install

```
/plugin marketplace add stevenc81/claude-plugins
/plugin install orchestrate@stevenc81
/plugin install antigravity@stevenc81   # on macOS
/plugin install gemini@stevenc81        # on other systems
/reload-plugins
```

Then ask for an agent team in plain words, or type `/orchestrate:conduct`.

## License

MIT. See `LICENSE`.
