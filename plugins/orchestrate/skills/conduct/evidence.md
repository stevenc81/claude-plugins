# Evidence for the routing table

This file holds the facts behind the "Pick the model" table in SKILL.md: the sources, the numbers, and the reason for each choice. SKILL.md holds the rules, including the tests for a board and how to refresh this file ("Refresh the evidence"). Do not copy benchmark scores into SKILL.md.

Checked on 2026-12-17: a full refresh, after OpenAI released GPT-6.3 Astra on 2026-12-11. The conductor (Claude Opus 5.5) and a Codex gpt-6.1-sol reader each read the numbers from copies downloaded that day. They agreed on every score that both read. Only the conductor read the four MathArena contest scores. A Gemini 4 Neon critic checked the changes. Older numbers and reasons are in git history.

Names and terms: Opus, Sonnet and Haiku are the Claude 5.5 models. Fable 5.2 is Claude Fable 5.2, which the Claude Code alias `fable` runs. 6.1 Sol is gpt-6.1-sol, 6.2 Astra is gpt-6.2-astra and 6.3 Astra is gpt-6.3-astra. Neon, Carbon and Hydrogen are Gemini 4 Neon, Gemini 4 Carbon and Gemini 4 Hydrogen. AA is Artificial Analysis. "Tie" means that the 95% intervals overlap, or on Bug Hunt that the ranges of the runs overlap. "Lead" means that they do not overlap.

Models not in the table:

- 6.2 Astra: 6.3 Astra leads it on WebDev and AA-Briefcase and ties it on Bug Hunt. The user approved the replacement on 2026-12-17.
- gpt-6.2-sol and gpt-6.1-terra: no board that decides a row puts them first among OpenAI's models.
- Sonnet: it ties Opus on AA-Briefcase at max, and Opus scores higher at every lower effort.
- Carbon: at its top effort, it ties Neon's top effort on WebDev and Bug Hunt, and scores below it on AA-Briefcase.
- The Orchestrator models in `agy models` (gemini-pro-orchestrator, -neon and -argon): they plan with one model and work with another, and take no effort, so the antigravity CLI cannot call them (antigravity plugin `docs/design.md`, section 3).
- Opus and Sonnet in `agy models`: conduct runs Claude through the Agent tool. The antigravity CLI can run them too, on a quota apart from the Gemini one. The user chose on 2026-12-17 not to use that route.
- Older or special models in `~/.codex/models_cache.json` (read 2026-12-17): gpt-6-astra, gpt-6-sol, gpt-6-luna, gpt-5.6-sol, gpt-5.6-terra, gpt-5.6-luna, gpt-reserve and codex-auto-review.

## Why each choice

One line per row of the "Pick the model" table. The numbers are in the sections below. Three rows show a lead of the first choice over the second, at the efforts in the table: Front-end, Analysis and Web research. On the other rows, the order is a default.

| Job | Why |
|---|---|
| Coding, shell and deploy work, research that runs code | WeirdML: Fable 5.2 at xhigh leads 6.1 Sol and Opus. It lists no 6.2, 6.3 or Gemini 4 Neon model. FrontierCode-AA 2.0 has no intervals, so it shows no lead. No board measures shell work. OpenAI's advice speaks against max for most tasks, but does not choose between high and xhigh. So 6.3 Astra runs at xhigh, its effort in the Debugging row, the nearest measured job. Confidence is low: max has the highest score on FrontierCode, and high scores about the same as xhigh. On 2026-12-17, one adviser per vendor (Neon, Fable 5.2, 6.3 Astra) each chose xhigh, before and after they read the other answers. |
| Front-end | WebDev: 6.3 Astra at max leads every other model. Opus and Fable 5.2 tie behind it. Fable 5.2 is second because the Coding row already uses it at xhigh, the effort that WebDev measured. |
| Debugging, root cause, code review | Bug Hunt: 6.3 Astra at xhigh ties its own max. Its high is below its max, but another judge scored it, so the two do not compare. At xhigh it ties Neon at high and 6.2 Astra at high. Neon at high ties its own xhigh. 6.3 Astra ran on a newer Codex CLI than 6.2 Astra. No kept board measures code review. Bug Hunt finds and fixes bugs, the nearest job. |
| Math | MathArena, October contests, the newest that list both models and flag neither: 6.1 Sol at max ties Opus at high. The site flags 6.3 Astra, 6.2 Astra, Neon, Carbon and Fable 5.2 as released after these contests, so their scores do not count (test 2). The flag is about the release date. It does not prove that a model saw the contests. |
| Analysis, reports, documents | AA-Briefcase v1.1 (spreadsheets, slides and memos, graded by people's votes and a rubric): Opus at max leads 6.3 Astra at max, which leads Neon at xhigh. Both lose much below max. |
| Judgment, planning, critique | No kept board measures this job. Neon is first: in "Checking a thesis" it critiques from a third vendor, after Codex checks the facts. Fable 5.2 is second at high, Anthropic's advice for most work (see "Effort"). |
| Web research and fact check | Arena Search Factuality: 6.1 Sol at max leads Opus at medium, the best table model from another vendor. It leads on Search too, but Search Factuality reuses those votes, so the two boards are one result. Neither board lists 6.3 Astra yet. |
| Video or audio input | No kept board. Only Gemini takes video and audio in this setup ("Long context and media"), so the second choice is None. In one test each, Neon at low and at medium heard every word of a short MP4. Hydrogen at low lost the last word (gemini plugin README, "Media"). Neon at high on video is not tested. |
| Bulk simple work and speed-critical short answers | No board measures quality on simple work. AA output speed at low, no intervals: Haiku is the fastest Claude model and Hydrogen the fastest Gemini model. Google's Vertex guide names Hydrogen low for classification, summarization and metadata extraction (see "Effort"). |

## Sources

### Sources used

A refresh reads numbers only from these five sources, and only from the boards that the "How to read it" column names. The tests are in SKILL.md, "Refresh the evidence", step 5.

| Source | What it decides | Notes on the tests | How to read it |
|---|---|---|---|
| Bug Hunt Bench | The Debugging row. Only rows with 3 or more runs. | 105 real bugs in two TypeScript repos, with a held-back answer key. The setup differs between rows: the machine, the CLI build, the judge and the sign-in. The 6.2, 6.3 and Neon rows ran with file timestamps flattened. Most other rows ran with them intact, and the timestamps mark the files where the bugs were planted. | bughunt.productcompass.pm/data/benchmark.json. Use rows where `superseded` is null. `n_runs` gives the run count, and each row's `caveat` and `note` give the runs and the setup. |
| MathArena | The Math row | New contests, 4 runs per problem. Epoch AI funds it with a grant. A model released after a contest fails test 2 on that contest: the site flags it. | matharena.ai/models/<model>, "Competition performance", and only contests that flag neither model. "±" is a 95% interval. Do not use the headline score: it averages all current contests, and flagged ones too. The flags are on matharena.ai/competition_tables/<contest>, as a `contamination-warning` span. |
| WeirdML v3 | Fable 5.2 for research that runs code | One researcher at the Norwegian Defence Research Establishment runs it, and Epoch AI pays most API costs. Each model runs in its own CLI. The test answers are hidden. | htihle.github.io/assets/data/weirdml_v3.json, list `models`: `score` and `interval` (95%, multiply by 100), `runs`, `reasoning_effort`. |
| arena.ai: WebDev, Search, Search Factuality | The Front-end and Web research rows | People's votes, not graded answers. arena.ai sells evaluations to model labs, and ranks its own Max router first on Agent Arena. | The Hugging Face dataset lmarena-ai/leaderboard-dataset, files `<subset>/latest-00000-of-00001.parquet`. Subsets: `webdev`, `search_style_control` and `search_factuality`, rows with `category` "overall". `[low, high]` is a 95% interval. arena.ai returns 403 to plain web tools. |
| Artificial Analysis: AA-Briefcase v1.1, FrontierCode-AA 2.0, output speed | The Analysis row. FrontierCode and output speed have no intervals, so they show no lead: they only show where models stand. | AA sells custom benchmarking and "technical testing for models listed (& not listed) in our public benchmarks" to AI providers (artificialanalysis.ai/contact). The Claude rows are named "Default Fallback". What that means, and how many tasks a fallback model answered, is not checked. | The model pages, artificialanalysis.ai/models/<base slug>. Each page holds one variant object per effort, `{"id":…,"slug":"<slug>",…}`. The suffix-less slug is the top effort. Read `headline.outputSpeed` (tokens divided by total request time), `frontierCode20` (132 private tasks, 3 attempts each) and `briefcaseBreakdown.overall` (the Elo with its 95% interval). Use no other AA board or index. |

Vendor docs and model cards are not used for ranking: model makers run them. They stay the source for prices, limits, effort names and the vendors' advice on effort.

### Sources not used

| Source | Why not used |
|---|---|
| Terminal-Bench 4.1 (tbench.ai, Vals, AA) | Public tasks. An audit of 4.1 found problems in 23 of 66 tasks (34.8%). |
| Epoch FrontierMath | OpenAI funds it. |
| SWE-rebench, METR time horizons | They list none of the table's models (checked 2026-12-01). |
| About 50 other boards and sites | Rejected or dropped on 2026-12-01 and 2026-12-08. The lists and reasons are in this file in git history (commits 0682028 and 6e7ee23). |

## Numbers

All read on 2026-12-17. Effort is in brackets where the board gives it. The tables list only the numbers that a reason or a rule needs.

### Bug Hunt Bench (updated 2026-12-14)

Mean bugs fixed of 105, the runs, and the list cost per run.

| Model | Rows with 3 or more runs |
|---|---|
| 6.3 Astra | max 64.7 (64/66/64) $27.16; xhigh 63.3 (63/60/67) $23.27; high 59.7 (62/62/55) $19.32 |
| 6.2 Astra | max 62.7 (65/62/61) $28.35; xhigh 60.2 (60/61/59/59/62) $22.82; high 59.6 (57/65/62/57/57) $19.84 |
| Neon | xhigh 60.4 (61/63/60/59/59) $34.13; high 57.6 (57/62/59/53/57) $31.71; medium 44.0 (43/48/41) $11.26 |
| Fable 5.2 | max 58.0 (56/53/65) $139.65; xhigh 49.0 (54/45/48) $61.01 |
| Carbon | high 57.3 (58/62/52) $31.32 |
| Opus | max 41.7 $58.53; xhigh 36.0 $34.98 |

grok-4.7 judged the 6.2 Astra, Neon and Fable 5.2 rows, and 6.3 Astra at max and xhigh. Neon at high judged 6.3 Astra at high. CLI builds: 6.3 Astra codex-cli 0.177.1, 6.2 Astra codex-cli 0.166.0, Neon `agy` 1.5.20, Fable 5.2 Claude Code 2.1.321.

### MathArena

| Contest | 6.1 Sol [max] | Opus [high] |
|---|---|---|
| 10/2026 ArXivMath | 90.4 ±6.0 | 79.8 ±8.1 |
| 10/2026 BrokenArXiv | 80.3 ±7.5 | 77.8 ±7.8 |

Both models are flagged on the September contests. The November contests do not list 6.1 Sol.

### WeirdML v3

Score with a 95% interval, all at xhigh: Fable 5.2 43.1 [41.7, 44.4], 6.1 Sol 38.3 [36.1, 40.3], Opus 31.2 [30.0, 32.4], Haiku 11.7 [10.1, 13.3].

### arena.ai

| Board (published) | Scores, with 95% intervals |
|---|---|
| WebDev (12-15) | 6.3 Astra [max] 1949.0 [1928.3, 1969.7], Opus [max] 1817.6 [1807.9, 1827.2], Fable 5.2 [xhigh] 1816.7 [1804.2, 1829.1], 6.2 Astra [max] 1776.3 [1765.4, 1787.2], Carbon [high] 1758.4 [1748.2, 1768.5], Neon [xhigh] 1758.4 [1748.5, 1768.2] |
| Search (11-19) | 6.1 Sol [max] 1248.9 [1241.4, 1256.4], Opus [medium] 1212.9 [1205.9, 1219.8] |
| Search Factuality (11-19) | 6.1 Sol [max] 1236.2 [1230.2, 1242.1], Opus [medium] 1206.5 [1200.7, 1212.2] |

### Artificial Analysis

| Test | Numbers |
|---|---|
| Output speed at low effort, tokens per second, no intervals | Claude: Haiku 227.5, Sonnet 138.6, Fable 5.2 110.4, Opus 109.5. Gemini: Hydrogen 178.7, Neon 130.3, Carbon 78.4. |
| FrontierCode-AA 2.0 (low / medium / high / xhigh / max), no intervals | Fable 5.2 38.4 / 41.3 / 49.1 / 47.6 / 48.8. 6.3 Astra 23.3 / 44.8 / 45.0 / 44.6 / 48.4. |
| AA-Briefcase v1.1, Elo, with the 95% interval of the top effort | Sonnet (low / medium / high / xhigh / max) 1268.0 / 1433.2 / 1628.1 / 1729.8 / 1804.4 [1795.9, 1813.9]. Opus (same order) 1275.9 / 1611.5 / 1674.9 / 1753.0 / 1790.3 [1781.3, 1800.2]. 6.3 Astra [xhigh] 1689.2, [max] 1751.7 [1739.7, 1763.8]. Neon [xhigh] 1691.4 [1680.8, 1701.4]. 6.2 Astra [max] 1637.7 [1628.2, 1647.8]. Carbon [high] 1610.6 [1600.8, 1621.2]. |

## Effort

Scores at each effort are in "Numbers".

| Model or topic | Limits and vendor advice |
|---|---|
| Opus | Claude Code docs: max "is prone to overthinking". |
| Fable 5.2 | Anthropic: "Start with `high`. Most of the gain in capability is already present at `high`." "Step up to `xhigh` for your hardest long-running coding and agentic work." At `max` it "runs slower and costs more than at `xhigh`, often for only a small gain" (platform.claude.com/docs/en/build-with-claude/effort, read 2026-11-10). |
| All Claude | Anthropic: xhigh is for "long-running agentic and coding tasks (over 30 minutes)". |
| Codex | OpenAI: max is for "the hardest problems, when depth matters more than speed or usage". Ultra splits work across parallel subagents. "Most tasks do not need Max or Ultra." (learn.chatgpt.com/docs/models, read 2026-12-17). 6.3 Astra answered at low, xhigh and max (live test on 0.178.0, 2026-12-17). It also has `persistent`, for long work on one goal. On AA-Briefcase, persistent (1735.5 [1723.5, 1747.8]) ties max, so conduct does not use it. |
| Neon | Low, medium, high and xhigh. `max` fails. Google: high is the default and "recommended default for most tasks, including complex coding, agentic execution, tool calling, and multimodal knowledge work". xhigh is for "hard, multi-step engineering, analytical, and scientific problems where `high` falls short" (ai.google.dev/gemini-api/docs/whats-new-gemini-4-neon, read 2026-11-20). |
| Hydrogen | Low, medium, high and xhigh. `max` fails. Vertex guide: high for "multi-step agentic tool loops, code generation, architectural refactoring, and complex multimodal analysis", medium for "general coding, tool use, document Q&A, and video understanding", low for "high-throughput classification, routing, summarization, and structured metadata extraction" (read 2026-11-13). |

## Long context and media

| Fact | Numbers | Source |
|---|---|---|
| Context window | Claude, Fable 5.2 too: 1M, 128k output. Hydrogen and Neon: 1M, 65,536 output tokens by default. The output cap through `agy`: not checked. Codex: 6.1 Sol 500k. 6.3 Astra 272k, and up to 872k with `model_context_window` in the Codex config. | platform.claude.com (read 2026-11-10); ai.google.dev (read 2026-10-25 and 2026-11-20); aistudio.google.com (read 2026-11-13); ~/.codex/models_cache.json (6.1 Sol read 2026-11-18, 6.3 Astra read 2026-12-17); learn.chatgpt.com/docs/models (read 2026-12-17) |
| Context through `agy` | Sent in parts in one session, a document stayed whole up to about 165k tokens. At about 169k tokens on Argon (no longer offered), `agy` compacted the conversation into a summary. This is what `agy` allowed, not the API's 1M. The limit is not checked on newer versions or with Neon. agy issue #1245 reports compaction on Argon at about 240k to 280k tokens. The gap is not explained. The caps and the long-prompt tests: gemini plugin README, "`/gemini:ask`". | Live tests with gemini-4-argon-low, 2026-10-20; issue #1245, read 2026-10-25 |
| Media input in this setup | `codex exec` takes images only (`-i`), though the 6.3 Astra API also takes audio. The Claude Code Read tool takes images and PDFs. Only Gemini takes audio and video. What Gemini got from each format: gemini plugin README, "Media". | `codex exec --help` on 0.178.0 and developers.openai.com, 2026-12-17; Read tool description, 2026-10-16 |

## Plans, quotas and prices

Only "Low-cost mode" in SKILL.md uses these facts.

| Fact | Numbers | Source |
|---|---|---|
| Antigravity quota | Neon, Carbon, Hydrogen and the Orchestrator models share one "Gemini Models" quota, with a weekly and a 5-hour limit. Claude models have their own. Google publishes no message count. | `agy -p /usage --output-format=json` on 1.5.32, 2026-12-17 |
| Why the low-cost step | One effort step lower costs less: on Bug Hunt, Opus at max costs 1.7 times its xhigh cost, Fable 5.2 at max 2.3 times, and Neon at high 2.8 times its medium cost. It can also lose quality. On Bug Hunt, Neon fixed 44.0 bugs at medium instead of 57.6 at high. 6.3 Astra fixed 59.7 at high and 63.3 at xhigh, with different judges. How the plans count usage against a limit: not checked. | "Numbers" |

## Codex CLI and plugin

| Fact | Numbers | Source |
|---|---|---|
| `codex exec` output | `-o <file>` holds only the final answer. The first `--json` line holds the `thread_id`. `--output-schema` gave valid JSON with every required key, but Codex does not guarantee the schema: OpenAI says to validate the output yourself. | Live tests on 0.163.0 with gpt-6-luna, low, 2026-10-20; OpenAI docs on structured output |
| `codex exec resume <thread_id>` access | 2026-10-26, 0.164.0: turn 1 ran `codex exec -C <A> -s workspace-write --add-dir <t> ...`. Turn 2 ran from `/` as `codex exec -C <A> -s workspace-write --add-dir <t> resume <thread_id> ...`. In turn 2, `pwd` printed `<A>`, and Codex wrote a file in `<A>` and a file in `<t>`. `codex exec resume --help` lists no `-C`, `-s` or `--add-dir`, but `exec` takes them before `resume`. The profile and the network flag were not tested in that place. 2026-10-20, flags after `resume`: with `-c sandbox_mode=workspace-write`, write access kept. With the turn-1 permission-profile flags, the profile kept. With no access flag: read-only, though turn 1 was workspace-write. So "resume restores a thread's permissions" (Codex changelog, 2026-10-15) did not hold for `exec resume`. | Live tests with gpt-6-luna, low, 2026-10-26 and 2026-10-20 |
| Sandbox reads | Every `-s` mode can read the whole disk, including `~`. A permission profile with `":minimal"="read"` blocked `~`, `$TMPDIR` and `/opt/homebrew`. With `"/opt/homebrew"="read"` added, Python ran. Sibling folders under `/private/tmp` stayed readable and writable in both profile tests. I have not checked why. The docs name the values `read`, `write` and `deny`. On 0.164.0, `"<temp>"="none"` and `"<temp>"="deny"` each blocked a read and a write. | Live tests with gpt-6-luna, low, 2026-10-20; `codex sandbox` on 0.164.0, 2026-10-26; learn.chatgpt.com/docs/permissions, read 2026-10-26 |
| Config precedence | OpenAI docs say that a `sandbox_mode` in any loaded config file wins over `default_permissions`. Live test on 0.164.0, with `codex sandbox` (no model): the profile blocked a read under `<temp>`. The profile plus `-c sandbox_mode=read-only` still blocked it. `-c sandbox_mode=read-only` alone read it. A `sandbox_mode` line in a config file was not tested. | learn.chatgpt.com/docs/permissions, read 2026-10-26; live test, 2026-10-26 |
| Input inside a denied `<temp>` | Codex 0.171.0: a reader job ran with the profile `"<temp>"="deny"` and `"<temp>/data"="read"`, and read every file in `<temp>/data`. On 0.167.0, a reader job with the same two entries reported that the policy denied the data folder. The cause of that failure is not checked. | Reader jobs, 2026-11-20 and 2026-11-10 |
| Web search and images | `codex --search exec ...` works with gpt-6.1-sol (2026-10-16). With `-s workspace-write -C <folder>`, Codex made a PNG with its `image_gen.imagegen` tool, which saved it under `~/.codex/generated_images/`, and Codex copied it into the `-C` folder. In the same test, `codex --search exec` opened example.com with its `web.run` tool, a web search tool, not a JavaScript browser. | Live tests; the image test on Codex CLI 0.164.0 with gpt-6.1-sol, low, one run, 2026-10-26 |
| Codex plugin 1.0.6 (`codex:codex-rescue`, `/codex:*`) | Effort up to xhigh only: max and ultra fail. Sandbox only read-only or `--write`. No network, web search, images or output schema. Resumes only the newest task of the session. The agent may rewrite the prompt. | Plugin source, read 2026-10-20 |

## Known gaps

The sections above state what each row lacks. Not stated there:

- Bug Hunt ran each model as a full agent in its own CLI, with commands. On the Gemini ask route (`/gemini:ask`), Neon runs no commands and reads only the files that the prompt names. No test measures Neon in that setup.
- The user asked on 2026-11-20 for a second source for debugging. None was found that passes the tests and lists the table's models (last search 2026-12-01).
- Speed: AA measures each vendor's API. The time that `agy`, `codex exec` or a Claude Code teammate adds is not measured.
- Tool versions on 2026-12-17: `agy` 1.5.32 and Codex 0.178.0. On `agy` 1.5.32, the gemini plugin's `smoke-agy.mjs` passed, and so did the sandbox probe and all 13 antigravity live cases. Case A31 (an image) passed on its second run: in the first, Hydrogen at low answered with SVG code and made no image. The long-prompt and media tests in the gemini plugin README ran on older `agy` versions. Most `codex exec` tests ran on 0.163.0 and 0.164.0.
