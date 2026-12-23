# Evidence for the routing table

This file holds the facts behind the "Pick the model" table in SKILL.md: the sources, the numbers, and the reason for each choice. SKILL.md holds the rules, including the tests for a board and how to refresh this file ("Refresh the evidence"). Do not copy benchmark scores into SKILL.md.

Checked on 2026-12-23: a full refresh, after Anthropic released Claude Opus 5.6 and Sonnet 5.6 on 2026-12-21. The conductor (Claude Opus 5.6) read the numbers with scripts from copies downloaded that day. A Codex gpt-6.3-astra reader checked them against the same copies and found no wrong number. A Gemini 4 Neon critic checked the changes. Later that day, the user asked for the newest version of each model family, so gpt-6.3-astra took both rows of gpt-6.1-sol. Older numbers and reasons are in git history.

Names and terms: the Claude Code aliases `opus` and `haiku` run Claude Opus 5.6 and Claude Haiku 5.5 (code.claude.com/docs/en/model-config, read 2026-12-23). An alias moves to a new version by itself. Astra is gpt-6.3-astra and Neon is gemini-4-neon. AA is Artificial Analysis.

Models not in the table:

- Claude Fable 5.2: the user approved its removal on 2026-12-23, to have one Claude model for hard work. Opus 5.6 fixes more bugs on Bug Hunt at xhigh, with other judges and CLI builds, and scores higher on FrontierCode. They tie on AA-Briefcase at max. Fable 5.2 scores higher on MathArena, where the site flags both.
- Claude Opus 5.5: at max it leads Opus 5.6 on AA-Briefcase, and at high it leads Opus 5.6 at max on MathArena's October contests. The `model` setting of the Agent tool takes only aliases, and `opus` runs 5.6. An agent file or an environment variable can pin 5.5, but that adds a moving part. `agy` lists it, but the user chose on 2026-12-17 not to run Claude through `agy`.
- Claude Sonnet 5.6: Opus 5.6 leads it at every effort on AA-Briefcase and Bug Hunt.
- Gemini Helium: Google released it on 2026-12-18 as the successor of Gemini 4 Hydrogen (ai.google.dev/gemini-api/docs/changelog, read 2026-12-23). At xhigh it leads Neon on AA-Briefcase, but Neon leads it on Bug Hunt. Neon keeps one Gemini model for every Gemini job.
- Gemini 4 Carbon: at its top effort, it ties Neon's top effort on WebDev and Bug Hunt, and Neon leads it on AA-Briefcase.
- gpt-6.2-sol, the newest Sol: Astra scores higher on every MathArena contest that lists both. On Search Factuality, gpt-6.2-sol trails Opus 5.5 at medium.
- gpt-6.1-terra, the newest Terra: no board that decides a row puts it first among OpenAI's models.
- The Orchestrator models in `agy models`: they plan with one model and work with another, and take no effort, so the antigravity CLI cannot call them (antigravity plugin `docs/design.md`, section 3).
- Older or special models in `~/.codex/models_cache.json` (read 2026-12-23): gpt-6.2-astra, gpt-6.1-sol, gpt-6-astra, gpt-6-sol, gpt-6-luna, gpt-5.6-sol, gpt-5.6-terra, gpt-5.6-luna, gpt-reserve and codex-auto-review.

## Why each choice

Only WebDev shows a clean lead of a first choice over the second: Astra over Neon for front-end work. On the other rows, the boards do not list both models, their setups differ, or the two tie. So the order there is a default.

| Job | Why |
|---|---|
| Coding, shell and deploy work, research that runs code | No board with intervals measures this job. FrontierCode has no intervals: Opus scores 50.9 to 54.3 at every effort, and Astra at most 48.4. Exception for the efforts: both come from Bug Hunt, the nearest measured job, not from the vendors' advice. Opus at xhigh leads its own high, medium and low. Its max leads its xhigh by one bug at the edge of the ranges, but it took 439 minutes and $216 per run, against 48.5 minutes and $35. Astra at xhigh ties its own max. |
| Front-end, debugging, root cause, code review | WebDev: Astra at max leads every other model, but the board lists no Opus 5.6. Bug Hunt: Astra at max ties its own xhigh. WebDev measured only max, so the shared row uses max. Neon at high ties its own xhigh on Bug Hunt. Neon, not Opus, is second, so that a review of Claude's work still has a next model on a third vendor. On Bug Hunt, Neon at high and Opus at xhigh tie, with different judges and CLIs. No used board measures code review by itself. Bug Hunt finds and fixes bugs, the nearest job. |
| Math | No board can compare the models here: MathArena flags every score of Astra, Neon and Opus 5.6, because they came out after the contests (test 2). Astra is first at max, the only effort that MathArena measured. It has the highest score on each contest below, flagged. Neon is second at high, Google's default. Opus lost this place with version 5.6: at max, it scores far below Opus 5.5 at high and below Neon at high. |
| Analysis, reports, documents | AA-Briefcase (spreadsheets, slides and memos, graded by people's votes and a rubric): Opus at max ties Astra at max. Each leads its own xhigh. Opus is first because it did this job before, and a tie changes nothing. |
| Judgment, planning, critique | No used board measures this job. Neon is first: in "Checking a thesis" it critiques from a third vendor, after Codex checks the facts. Opus is second at medium, Anthropic's advice (see "Effort"). |
| Web research and fact check | No board lists Astra or Opus 5.6, so the quality of both on web research is not measured. Astra is first because it is OpenAI's newest model, and OpenAI names research as a use for it (learn.chatgpt.com/docs/models, read 2026-12-23). Exception for the effort: it runs at max, the only effort at which the Search boards measured the GPT-6 models, not at OpenAI's general advice. This choice has a risk: on Search Factuality, gpt-6.1-sol leads its successor gpt-6.2-sol, and also gpt-6.2-astra. Look at this row first when the board lists Astra. Opus 5.6 takes the place of 5.5 at medium, which is also Anthropic's advice. |
| Video or audio input | No used board. Only Gemini takes video and audio in this setup ("Long context and media"). In one test each, Neon at low and at medium heard every word of a short MP4 (gemini plugin README, "Media"). Neon at high on video is not tested. |
| Bulk simple work and speed-critical short answers | No board measures quality on simple work. AA output speed at low, no intervals: Haiku is the fastest Claude model. Neon keeps Gemini to one model. Exception: Neon runs at low, not at Google's default, because the row is for speed. |

## Sources

### Sources used

| Source | What it decides | Notes on the tests | How to read it |
|---|---|---|---|
| Bug Hunt Bench | Debugging. Only rows with 3 or more runs. | 105 real bugs in two TypeScript repos, with a held-back answer key. The setup differs between rows: the machine, the CLI build, the judge and the sign-in. The Astra and Neon rows ran with file timestamps flattened. The notes of the Opus 5.6 rows do not say. Intact timestamps mark the files where the bugs were planted. | bughunt.productcompass.pm/data/benchmark.json. Use rows where `superseded` is null. `n_runs` gives the run count, and each row's `caveat` and `note` give the runs and the setup. |
| MathArena | The Math row | New contests, 4 runs per problem. Epoch AI funds it with a grant. A model released after a contest fails test 2 on that contest: the site flags it. | matharena.ai/models/<model>, "Competition performance", and only contests that flag neither model. "±" is a 95% interval. Do not use the headline score: it averages all current contests, and flagged ones too. The flags are on matharena.ai/competition_tables/<contest>, as a `contamination-warning` span. |
| arena.ai: WebDev, Search, Search Factuality | Front-end work, and the Web research row | People's votes, not graded answers. arena.ai sells evaluations to model labs, and ranks its own Max router first on Agent Arena. | The Hugging Face dataset lmarena-ai/leaderboard-dataset, files `<subset>/latest-00000-of-00001.parquet`. Subsets: `webdev`, `search_style_control` and `search_factuality`, rows with `category` "overall". `[low, high]` is a 95% interval. arena.ai returns 403 to plain web tools. |
| Artificial Analysis: AA-Briefcase v1.1, FrontierCode-AA 2.0, output speed | The Analysis row. FrontierCode and output speed have no intervals, so they show no lead: they only show where models stand. | AA sells custom benchmarking and "technical testing for models listed (& not listed) in our public benchmarks" to AI providers (artificialanalysis.ai/contact). The Claude rows are named "Default Fallback". What that means, and how many tasks a fallback model answered, is not checked. | The model pages, artificialanalysis.ai/models/<base slug>. Each page holds one variant object per effort, `{"id":…,"slug":"<slug>",…}`. The suffix-less slug is the top effort. Read `headline.outputSpeed` (tokens divided by total request time), `frontiercode20` (132 private tasks, 3 attempts each) and `briefcaseBreakdown.overall` (the Elo with its 95% interval). Use no other AA board or index. |

Vendor docs and model cards are not used for ranking: model makers run them. They stay the source for prices, limits, effort names and the vendors' advice on effort.

### Sources not used

| Source | Why not used |
|---|---|
| Terminal-Bench 4.1 (tbench.ai, Vals, AA) | Public tasks. An audit of 4.1 found problems in 23 of 66 tasks (34.8%). |
| Epoch FrontierMath | OpenAI funds it. |
| SWE-rebench, METR time horizons | They list none of the table's models (checked 2026-12-01). |
| WeirdML v3 | The user dropped it on 2026-12-23. It decided only Fable 5.2's place, and it lists no Opus 5.6. |
| About 50 other boards and sites | Rejected or dropped on 2026-12-01 and 2026-12-08. The lists and reasons are in this file in git history (commits 0682028 and 6e7ee23). |

## Numbers

Effort is in brackets where the board gives it. The tables list only the numbers that a reason or a rule needs.

### Bug Hunt Bench (updated 2026-12-22)

Mean bugs fixed of 105, the runs, and the list cost per run.

| Model | Rows with 3 or more runs |
|---|---|
| Astra | max 64.7 (64/66/64) $27.16; xhigh 63.3 (63/60/67) $23.27; high 59.7 (62/62/55) $19.32 |
| Opus 5.6 | max 64.3 (68/65/60) $216.14; xhigh 58.0 (57/59/58) $34.95; high 52.7 (51/52/55) $22.25; medium 51.0 (49/52/52) $18.29; low 51.3 (52/50/52) $17.95 |
| Neon | xhigh 60.4 (61/63/60/59/59) $34.13; high 57.6 (57/62/59/53/57) $31.71; medium 44.0 (43/48/41) $11.26; low 29.7 (28/31/30) $5.03 |
| Models not in the table | Fable 5.2 xhigh 49.0 (54/45/48) $61.01, max 58.0 (56/53/65) $139.65. Carbon high 57.3 (58/62/52). Helium xhigh 45.0 (49/40/46). Sonnet 5.6 max 49.0 (51/49/47). |

Judges: GPT-6.2 Sol for Opus 5.6 and Sonnet 5.6, Neon at high for Astra at high, and Grok for the other Astra, Neon and Fable 5.2 rows. CLI builds: Astra codex-cli 0.177.1, Opus 5.6 Claude Code 2.1.354, Neon `agy` 1.5.20, Fable 5.2 Claude Code 2.1.321.

### MathArena

| Contest | Astra [max], flag | Neon [high], flag | Opus 5.6 [max], flag | gpt-6.2-sol [max], flag | Opus 5.5 [high] | Fable 5.2 [max], flag |
|---|---|---|---|---|---|---|
| 10/2026 ArXivMath | 97.9 ±4.1 | 95.7 ±5.8 | 51.1 ±14.3 | 95.7 ±5.8 | 79.8 ±8.1 | 93.6 ±7.0 |
| 10/2026 BrokenArXiv | 96.9 ±4.6 | 88.9 ±8.4 | 44.4 ±13.3 | 88.9 ±8.4 | 77.8 ±7.8 | 73.5 ±11.8 |

### arena.ai

| Board (published) | Scores, with 95% intervals |
|---|---|
| WebDev (12-21) | Astra [max] 1939.5 [1921.3, 1957.6], Opus 5.5 [max] 1819.8 [1810.4, 1829.3], Fable 5.2 [xhigh] 1817.2 [1805.2, 1829.2], Neon [xhigh] 1761.3 [1751.7, 1770.8], Carbon [high] 1759.2 [1749.5, 1768.9], Helium [xhigh] 1756.2 [1742.4, 1770.0] |
| Search (11-19) | gpt-6.1-sol [max] 1248.9 [1241.4, 1256.4], gpt-6.2-astra [max] 1248.8 [1228.2, 1269.5], gpt-6.2-sol [max] 1227.6 [1208.1, 1247.2], Opus 5.5 [medium] 1212.9 [1205.9, 1219.8] |
| Search Factuality (11-19) | gpt-6.1-sol [max] 1236.2 [1230.2, 1242.1], Opus 5.5 [medium] 1206.5 [1200.7, 1212.2], gpt-6.2-astra [max] 1192.5 [1175.0, 1210.1], gpt-6.2-sol [max] 1183.1 [1166.4, 1199.8]. The two 6.2 models have 1,077 and 1,202 votes, gpt-6.1-sol 33,142. |

### Artificial Analysis

| Test | Numbers |
|---|---|
| Output speed at low effort, tokens per second, no intervals | Haiku 227.7, Helium 213.4, Sonnet 5.6 155.8, Neon 123.0, Opus 5.6 122.3. |
| FrontierCode-AA 2.0 (low / medium / high / xhigh / max), no intervals | Opus 5.6 54.3 / 52.9 / 53.2 / 53.2 / 50.9. Astra 23.3 / 44.8 / 45.0 / 44.6 / 48.4. Fable 5.2 38.4 / 41.3 / 49.1 / 47.6 / 48.8. |
| AA-Briefcase v1.1, Elo (low / medium / high / xhigh / max), with the 95% interval of the last two | Opus 5.6 1614.5 / 1645.6 / 1677.2 / 1700.5 [1689.6, 1711.9] / 1756.9 [1745.6, 1768.6]. Astra 1166.9 / 1485.9 / 1645.0 / 1687.2 [1677.3, 1698.1] / 1747.9 [1735.5, 1759.0]. |
| AA-Briefcase v1.1, other models, top effort | Opus 5.5 1787.4 [1778.5, 1796.7]. Fable 5.2 1777.5 [1768.1, 1787.6]. Helium 1751.4 [1739.5, 1764.4]. Sonnet 5.6 1731.5 [1720.1, 1743.6]. Neon 1690.7 [1680.6, 1700.2]. Carbon 1610.6 [1600.8, 1621.2]. |

## Effort

| Model or topic | Limits and vendor advice |
|---|---|
| Opus 5.6 | Anthropic: "Start with `medium`, the default." "Use a higher level where the gain in quality is worth the cost." (platform.claude.com/docs/en/build-with-claude/effort, read 2026-12-23). Claude Code docs: max "is prone to overthinking" (read 2026-12-23). |
| All Claude | Anthropic: xhigh is for "long-running agentic and coding tasks (over 30 minutes)". |
| Codex | OpenAI: max is for "the hardest problems, when depth matters more than speed or usage". Ultra splits work across parallel subagents. "Most tasks do not need Max or Ultra." (learn.chatgpt.com/docs/models, read 2026-12-17). Astra answered at low, xhigh and max (live test on 0.178.0, 2026-12-17). It also has `persistent`, for long work on one goal. On AA-Briefcase, persistent (1735.5 [1723.5, 1747.8]) ties max, so conduct does not use it. |
| Neon | Low, medium, high and xhigh. `max` fails. Google: high is the default and "recommended default for most tasks, including complex coding, agentic execution, tool calling, and multimodal knowledge work". xhigh is for "hard, multi-step engineering, analytical, and scientific problems where `high` falls short" (ai.google.dev/gemini-api/docs/whats-new-gemini-4-neon, read 2026-11-20). |

## Long context and media

| Fact | Numbers | Source |
|---|---|---|
| Context window | Claude: 1M, 128k output. Neon: 1M, 65,536 output tokens by default. The output cap through `agy`: not checked. Codex: Astra 272k, and up to 872k with `model_context_window` in the Codex config. | platform.claude.com (read 2026-12-23); ai.google.dev (read 2026-11-20); ~/.codex/models_cache.json (read 2026-12-23); learn.chatgpt.com/docs/models (read 2026-12-17) |
| Context through `agy` | Sent in parts in one session, a document stayed whole up to about 165k tokens. At about 169k tokens on Argon (no longer offered), `agy` compacted the conversation into a summary. This is what `agy` allowed, not the API's 1M. The limit is not checked on newer versions or with Neon. agy issue #1245 reports compaction on Argon at about 240k to 280k tokens. The gap is not explained. The caps and the long-prompt tests: gemini plugin README, "`/gemini:ask`". | Live tests with gemini-4-argon-low, 2026-10-20; issue #1245, read 2026-10-25 |
| Media input in this setup | `codex exec` takes images only (`-i`), though the Astra API also takes audio. The Claude Code Read tool takes images and PDFs. Only Gemini takes audio and video. What Gemini got from each format: gemini plugin README, "Media". | `codex exec --help` on 0.178.0 and developers.openai.com, 2026-12-17; Read tool description, 2026-10-16 |

## Low-cost step

One effort step lower costs less: on Bug Hunt, Opus at xhigh costs 1.6 times its high cost, and Neon at high 2.8 times its medium cost. It can also lose quality. Neon fixed 44.0 bugs at medium instead of 57.6 at high. Opus fixed 52.7 at high instead of 58.0 at xhigh. How the plans count usage against a limit: not checked.

## Codex CLI and plugin

| Fact | Numbers | Source |
|---|---|---|
| `codex exec` output | `-o <file>` holds only the final answer. The first `--json` line holds the `thread_id`. `--output-schema` gave valid JSON with every required key, but Codex does not guarantee the schema: OpenAI says to validate the output yourself. | Live tests on 0.163.0 with gpt-6-luna, low, 2026-10-20; OpenAI docs on structured output |
| `codex exec resume <thread_id>` access | 2026-10-26, 0.164.0: turn 1 ran `codex exec -C <A> -s workspace-write --add-dir <t> ...`. Turn 2 ran from `/` as `codex exec -C <A> -s workspace-write --add-dir <t> resume <thread_id> ...`. In turn 2, `pwd` printed `<A>`, and Codex wrote a file in `<A>` and a file in `<t>`. `codex exec resume --help` lists no `-C`, `-s` or `--add-dir`, but `exec` takes them before `resume`. The profile and the network flag were not tested in that place. 2026-10-20, flags after `resume`: with `-c sandbox_mode=workspace-write`, write access kept. With the turn-1 permission-profile flags, the profile kept. With no access flag: read-only, though turn 1 was workspace-write. So "resume restores a thread's permissions" (Codex changelog, 2026-10-15) did not hold for `exec resume`. | Live tests with gpt-6-luna, low, 2026-10-26 and 2026-10-20 |
| Sandbox reads | Every `-s` mode can read the whole disk, including `~`. A permission profile with `":minimal"="read"` blocked `~`, `$TMPDIR` and `/opt/homebrew`. With `"/opt/homebrew"="read"` added, Python ran. Sibling folders under `/private/tmp` stayed readable and writable in both profile tests. I have not checked why. The docs name the values `read`, `write` and `deny`. On 0.164.0, `"<temp>"="none"` and `"<temp>"="deny"` each blocked a read and a write. | Live tests with gpt-6-luna, low, 2026-10-20; `codex sandbox` on 0.164.0, 2026-10-26; learn.chatgpt.com/docs/permissions, read 2026-10-26 |
| Config precedence | OpenAI docs say that a `sandbox_mode` in any loaded config file wins over `default_permissions`. Live test on 0.164.0, with `codex sandbox` (no model): the profile blocked a read under `<temp>`. The profile plus `-c sandbox_mode=read-only` still blocked it. `-c sandbox_mode=read-only` alone read it. A `sandbox_mode` line in a config file was not tested. | learn.chatgpt.com/docs/permissions, read 2026-10-26; live test, 2026-10-26 |
| Input inside a denied `<temp>` | Codex 0.171.0: a reader job ran with the profile `"<temp>"="deny"` and `"<temp>/data"="read"`, and read every file in `<temp>/data`. On 0.167.0, a reader job with the same two entries reported that the policy denied the data folder. The cause of that failure is not checked. | Reader jobs, 2026-11-20 and 2026-11-10 |
| Web search and images | `codex --search exec ...` works with gpt-6.1-sol (2026-10-16), and with gpt-6.3-astra at max and the permission profile (0.180.0, 2026-12-23). With `-s workspace-write -C <folder>`, Codex made a PNG with its `image_gen.imagegen` tool, which saved it under `~/.codex/generated_images/`, and Codex copied it into the `-C` folder. In the same test, `codex --search exec` opened example.com with its `web.run` tool, a web search tool, not a JavaScript browser. | Live tests; the image test on Codex CLI 0.164.0 with gpt-6.1-sol, low, one run, 2026-10-26 |
| Codex plugin 1.0.6 (`codex:codex-rescue`, `/codex:*`) | Effort up to xhigh only: max and ultra fail. Sandbox only read-only or `--write`. No network, web search, images or output schema. Resumes only the newest task of the session. The agent may rewrite the prompt. | Plugin source, read 2026-10-20 |

## Known gaps

The sections above state what each row lacks. Not stated there:

- Bug Hunt ran each model as a full agent in its own CLI, with commands. On the Gemini ask route (`/gemini:ask`), Neon runs no commands and reads only the files that the prompt names. No test measures Neon in that setup.
- The user asked on 2026-11-20 for a second source for debugging. None was found that passes the tests and lists the table's models (last search 2026-12-01).
- Speed: AA measures each vendor's API. The time that `agy`, `codex exec` or a Claude Code teammate adds is not measured.
- On 2026-12-23, every model and effort in the table answered one short live call, on `agy` 1.6.2, Codex 0.179.0 and Claude Code 2.1.357. On `agy` 1.6.3 the same day, the gemini plugin's `smoke-agy.mjs` and all 13 antigravity live cases passed with Helium at low. The sandbox probe last ran on 2026-12-17, on `agy` 1.5.32. The long-prompt and media tests in the gemini plugin README ran on older `agy` versions. Most `codex exec` tests ran on 0.163.0 and 0.164.0.
