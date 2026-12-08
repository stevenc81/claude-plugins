# Evidence for the routing table

This file holds the facts behind the "Pick the model" table in SKILL.md: the sources, the numbers, and the reason for each choice. SKILL.md holds the rules, including the tests for a board and how to refresh this file ("Refresh the evidence"). Do not copy benchmark scores into SKILL.md.

Checked on 2026-12-01: a full refresh. The user gave the conductor freedom to change the sources. Two scouts, one Claude Opus 5.5 and one Codex gpt-6.1-sol, re-tested the sources and searched for new ones. A Gemini 4 Neon critic judged both proposals. The conductor chose 14 boards from six sources and downloaded each one that day. One Claude Opus 5.5 reader and one Gemini 4 Neon reader read every number from those copies, and agreed on every number. The Codex reader stopped on a usage limit, so Gemini read in its place. A Gemini 4 Neon critic and a Claude Fable 5.2 critic then checked the table.

Simplified on 2026-12-08, with no new numbers: 13 rows became 8, 14 boards became 9, and 5 source tests became 2. The Confidence column and the old tie-breakers were removed. Three proposals, from Claude Fable 5.2, Codex gpt-6.1-sol and Gemini 4 Neon, each read this file and a research report of 2026-12-07 (see "Known gaps"). The conductor kept the changes that the numbers in this file support. The numbers are still those of 2026-12-01.

Names and terms: Opus, Sonnet and Haiku are the Claude 5.5 models. Fable 5.2 is Claude Fable 5.2, which the Claude Code alias `fable` runs. 6.1 Sol is gpt-6.1-sol, Terra is gpt-6.1-terra, 6.2 Sol is gpt-6.2-sol and 6.2 Astra is gpt-6.2-astra. Neon, Carbon and Hydrogen are Gemini 4 Neon, Gemini 4 Carbon and Gemini 4 Hydrogen. AA is Artificial Analysis. "Tie" means the 95% intervals overlap. Where a board gives a standard error (SE), the interval is ±1.96 × SE. On Bug Hunt, a tie means the ranges of the runs overlap. A "lead" means they do not overlap. The tables list the 11 models in scope: the four Claude models, the four Codex models above, Neon, Carbon and Hydrogen.

Models not in the table:

- Sonnet: on AA-Briefcase, the one kept board that put it first, it ties Opus at max, and Opus scores higher at every lower effort.
- Terra: it was second for shell work only because of Arena bash reliability, which no longer decides a row.
- Carbon: it ties Neon or scores below it on every board with intervals that lists both (WebDev, Bug Hunt, Briefcase).
- 6.2 Sol: no board that decides a row puts it first among its vendor's models.
- Gemini 4 Argon: `agy models` no longer lists it on 1.5.20.
- The three Orchestrator models in `agy models` (gemini-pro-orchestrator, -neon and -argon): they plan with one model and work with another, and take no effort, so the antigravity CLI cannot call them (antigravity plugin `docs/design.md`, section 3).
- The Claude models in `agy models`: conduct runs Claude through the Agent tool.
- In Codex: gpt-6-astra, gpt-6-sol, gpt-6-luna, gpt-5.6-sol, gpt-5.6-terra, gpt-5.6-luna, gpt-reserve and codex-auto-review (~/.codex/models_cache.json, read 2026-12-01).

## Why each choice

One line per row of the "Pick the model" table. The numbers are in the sections below. Two rows show a lead of the first choice over the second, at the efforts in the table: Analysis and Web research. On the other rows, the order is a default. Where a row changed on 2026-12-08, its line says why. A tie never changes a row (SKILL.md, "Refresh the evidence").

| Job | Why |
|---|---|
| Coding, shell and deploy work, front-end, research that runs code | Four rows merged on 2026-12-08: no board separates their first choices from Fable 5.2, and one row needs fewer models and rules. Front-end, WebDev: Fable 5.2 at xhigh ties Opus and leads Neon at xhigh, Carbon at high and 6.2 Astra at max, which tie. WebDev did not measure 6.2 Astra at high. Research that runs code, WeirdML: Fable 5.2 at xhigh leads 6.1 Sol and Opus. WeirdML lists no 6.2 or Gemini model. Coding, FrontierCode-AA 2.0, no intervals: Fable 5.2 at high 49.1, at xhigh 47.6; 6.2 Astra at high 47.1, at xhigh 49.0. No lead. Shell: no board kept. Arena bash reliability put Opus and Fable 5.2 in a tie first, and Terra was the best non-Claude model, but what it counts is not checked, and it no longer decides a row. Fable 5.2 runs at xhigh, the one effort that WebDev and WeirdML measured. 6.2 Astra runs at high: on Bug Hunt its high ties its max, and on FrontierCode its scores from high to max differ by less than 4 points. |
| Debugging, root cause, code review | Bug Hunt Bench: 6.2 Astra at high (57 to 65 bugs in 5 runs) ties its own xhigh and max, and Neon at xhigh (61 in each of 3 runs). 6.2 Astra runs at high, the lowest effort in its top tie: $19.84 per run, against $28.35 at max. Neon runs at xhigh: its high (54 to 58) is below its xhigh. 6.2 Astra and Neon ran in the most similar setup on the board: Linux cloud machines, grok-4.7 as judge, timestamps flattened. No kept board measures code review. Bug Hunt finds and fixes bugs, the nearest job, so code review shares this row. |
| Math | MathArena: 6.1 Sol at max (80.6 ±2.5) ties Opus at high (75.3 ±2.8). 6.2 Astra, Neon, 6.2 Sol, Carbon and Fable 5.2 score 82.2 to 92.9, but the site flags them as released after the October contests, so their scores do not count (test 2). The flag is about the release date. It does not prove that a model saw the contests. |
| Analysis, reports, documents | AA-Briefcase v1.1 (spreadsheets, slides and memos, graded by people's votes and a rubric): at max, Sonnet ties Opus, and both lead Neon at xhigh, the best non-Claude model. Opus replaced Sonnet on 2026-12-08: they tie at max, Opus scores higher at every lower effort, and the table needs one Claude model fewer. Fable 5.2 at max ties Opus but not Sonnet. Opus, Sonnet and Fable 5.2 score much lower below max. |
| Judgment, planning, critique | No kept board measures this job. Arena Hard Prompts (votes on hard chat prompts) and Agent Arena steerability measure other things, and they put different models first, so they were dropped on 2026-12-08. Neon stays first. In "Checking a thesis" it critiques from a third vendor, after Codex checks the facts. Fable 5.2 is second at high, Anthropic's advice for most work (see "Effort"). Before 2026-12-08 it ran at max, which no kept board backs for this job. |
| Web research and fact check | Arena Search: 6.1 Sol at max ties 6.2 Astra and 6.2 Sol, and leads Opus at medium. Arena Search Factuality: 6.1 Sol at max leads Opus at medium and 6.2 Astra. Search Factuality reuses the Search votes and adds a factuality signal at 25% of the score, so the two boards are one result, not two. Opus at medium is the best non-OpenAI model on both. The 2026-12-07 research read other leaders on Search for the same publish date, with 6.2 Astra at 1191 (its section 8). It may be another subset. This is not checked. |
| Video or audio input | No kept board. Only Gemini takes video and audio in this setup, so the second choice is None. Neon replaced Hydrogen on 2026-12-08, because the table picks by capability. In one test each, Neon at low and at medium heard every word of a short MP4. Hydrogen at low lost the last word, and Hydrogen at medium heard it (gemini plugin README, "Media"). Neon at high on video is not tested, and no test compares Neon with Hydrogen at the efforts in the table. Google calls high the default for "multimodal knowledge work" (see "Effort"). |
| Bulk simple work and speed-critical short answers | No board measures quality on simple work. Two rows merged on 2026-12-08: they named the same two models. AA output speed at low, no intervals: Haiku 210.5 and Hydrogen 153.8 tokens per second, the fastest model of each vendor. AA does not say how long its test answers are, so a very short answer may rank differently. Google's Vertex guide names Hydrogen low for classification, summarization and metadata extraction (see "Effort"). |

## Sources

### Sources used

A refresh reads numbers only from these five sources, and only from the boards that the "How to read it" column names. The tests are in SKILL.md, "Refresh the evidence", step 5.

| Source | What it decides | Notes on the tests | How to read it |
|---|---|---|---|
| Bug Hunt Bench | The Debugging row, and the efforts of 6.2 Astra and Neon. Only rows with 3 or more runs. | The setup differs between rows. The machine (a Windows laptop or Linux cloud machines), the CLI build, the judge (Codex gpt-5.5, grok-4.7 or gpt-6.1-sol) and the sign-in differ. The 6.2 and Neon rows ran with file timestamps flattened. The other rows ran with them intact: the timestamps mark the files where the bugs were planted. Carbon high and medium ran through a Gemini API key and a local gateway. The operator added runs 4 and 5 to two rows after seeing the first three. 105 real bugs in two TypeScript repos, with a held-back answer key. | bughunt.productcompass.pm/data/benchmark.json. Use rows where `superseded` is null. `n_runs` gives the run count, and each row's `caveat` and `note` give the runs and the setup. |
| MathArena | The Math row | New contests, 4 runs per problem. Epoch AI funds it with a grant. A model released after a contest fails test 2 on that contest: the site flags it. Use a model's headline score only if no contest in it is flagged for that model. | matharena.ai/models, the headline table. "±" is a 95% bootstrap interval. Cost is per problem. The flags are on matharena.ai/competition_tables/<contest>, as a `contamination-warning` span with the title "Model was released after competition release." |
| WeirdML v3 | Fable 5.2 for research that runs code | One researcher at the Norwegian Defence Research Establishment runs it, and Epoch AI pays most API costs. Each model runs in its own CLI. The test answers are hidden. | htihle.github.io/assets/data/weirdml_v3.json, list `models`: `score` and `interval` (95%, multiply by 100), `runs`, `reasoning_effort`, `mean_api_cost_usd` per run. |
| arena.ai: WebDev, Search, Search Factuality | Fable 5.2 for front-end; the Web research row | People's votes, not graded answers. arena.ai sells evaluations to model labs, and ranks its own Max router first on Agent Arena. | The Hugging Face dataset lmarena-ai/leaderboard-dataset, files `<subset>/latest-00000-of-00001.parquet`. Subsets: `webdev`, `search_style_control` and `search_factuality`. `[low, high]` is a 95% interval. arena.ai returns 403 to plain web tools. |
| Artificial Analysis: AA-Briefcase v1.1, FrontierCode-AA 2.0, output speed | The Analysis row. FrontierCode and output speed have no intervals, so they show no lead: they only show where models stand. | AA sells custom benchmarking and "technical testing for models listed (& not listed) in our public benchmarks" to AI providers (artificialanalysis.ai/contact). The Claude rows are named "Default Fallback". What that means, and how many tasks a fallback model answered, is not checked. | Read every number from the model pages, artificialanalysis.ai/models/<base slug>. Each page holds one variant object per effort, `{"id":…,"slug":"<slug>",…}`, and each object holds every eval's value. The suffix-less slug is the top effort. Read `headline.outputSpeed` (AA: "Output tokens divided by total request time, including time to first token", averaged over 5 days), `frontierCode20` (FrontierCode-AA 2.0: 132 private tasks, 3 attempts each) and the AA-Briefcase v1.1 Elo with its 95% interval (private tasks, one generation per task). Use no other AA board or index. |

Vendor docs and model cards are not used for ranking: model makers run them. They stay the source for prices, limits, effort names and the vendors' advice on effort.

### Sources not used

| Source | Why not used |
|---|---|
| Dropped on 2026-12-08 | Vals Code Migration v1.1: it lists no 6.2, Gemini or Terra model, and its top three tie. Arena bash reliability: what it counts is not checked, and with Terra gone it decides no row. Arena steerability and Hard Prompts: they do not measure judgment, and they disagreed. AA CritPt v2: no intervals, and it ranked only a second choice. Their numbers are in git history (commit 0682028). |
| Dropped on 2026-12-01 | Six Vals boards (Finance Agent, Excel Modeling, Tax Agent, Legal Research, HLAB, Immigration): their leaders differed, and AA-Briefcase measures the Analysis job more directly. MysteryMechanism and Vibe Code Bench: most models tied. AA-AnalystAgent: it lacks Fable 5.2 and the Gemini models. Arena Agent overall and Instruction Following. |
| Terminal-Bench 4.1 (tbench.ai, Vals, AA) | Public tasks. An audit of 4.1 found problems in 23 of 66 tasks (34.8%). Epoch found scoring errors in 30 of 66 tasks of 4.0. |
| Epoch FrontierMath | OpenAI funds it. |
| SWE-rebench | It lists none of the table's models: its newest are Opus 5 and Fable 5 (checked 2026-12-01). |
| METR time horizons | It lists none of the table's models, and its page says it is no longer updated (last update 2026-09-08). |
| About 40 other sites | The 2026-12-01 refresh rejected them under the 5 tests of that time. Most reasons were paid work for labs, one run per model, public tasks, copies of other boards, or no fit with a row. The list is in git history (commit 0682028). They were not scored again under the 2 tests of 2026-12-08. |

## Numbers

All read on 2026-12-01 from copies downloaded that day. Effort is in brackets where the board gives it.

### Bug Hunt Bench (rows with 3 or more runs)

Mean bugs fixed of 105, the runs, and the list cost per run. The file was updated 2026-11-25. Rows with 1 or 2 runs are not used.

| Model | Rows with 3 or more runs |
|---|---|
| 6.2 Astra | max 62.7 (65/62/61) $28.35; xhigh 60.2 (60/61/59/59/62) $22.82; high 59.6 (57/65/62/57/57) $19.84; medium 50.3; low 46.3 |
| Neon | xhigh 61.0 (61/61/61) $34.42; high 56.0 (58/54/56) $20.33; medium 48.3; low 29.7 |
| Fable 5.2 | max 58.0 (56/53/65) $139.65; xhigh 49.0 (54/45/48) $61.01 |
| Carbon | high 57.3 (58/62/52) $31.32; medium 56.0 (55/57/56) $24.95; low 46.0 (48/45/45) $7.67 |
| 6.2 Sol | max 54.7 (54/54/56) $7.00; high 49.7; xhigh 49.0; medium 45.7; low 36.0 |
| Sonnet | max 51.3 (57/54/43) $154.03; xhigh 36.0 $42.86; high 34.3; medium 23.3; low 19.0 |
| 6.1 Sol | max 44.3 (44/42/47) $5.88; xhigh 42.7 (41/43/44) $4.35 |
| Opus | max 41.7 (43/39/43) $58.53; xhigh 36.0 $34.98; high 31.7; medium 30.3; low 22.3 |
| Terra | max 40.7 (34/42/46) $3.88; xhigh 11.3; high 9.7; medium 7.3; low 6.0 |
| Hydrogen | xhigh 32.7 (43/27/28) $7.07; high 28.3; medium 24.7; low 10.3 |
| Haiku | xhigh 18.3 (16/19/20) $4.80 |

Setup: the Claude rows ran in Claude Code (2.1.280 to 2.1.321), judged by Codex gpt-5.5, except Fable 5.2 (Linux cloud machines, grok-4.7). The 6.1 rows ran in codex-cli 0.159.0 on a Windows laptop, judged by grok-4.7. The 6.2 rows ran in codex-cli 0.166.0 on Linux cloud machines, judged by grok-4.7, with file timestamps flattened. The 6.2 Astra high and xhigh rows got runs 4 and 5 "after high's first three scored above xhigh's". Neon was rerun on 2026-11-25 on `agy` 1.5.16 on Linux cloud machines with a Google AI Ultra sign-in, grok-4.7 as judge, timestamps flattened. The old Neon xhigh row (63.0, `agy` 1.5.11, Windows laptop) is superseded. Carbon high and medium ran on `agy` 1.5.5 through a Gemini API key and a local gateway, on Linux cloud machines. Carbon low ran on `agy` 1.5.8 on the laptop, judged by gpt-6.1-sol. Hydrogen ran on `agy` 1.5.8 on the laptop, judged by gpt-6.1-sol.

### MathArena

Headline, with 95% intervals: 6.2 Astra [max] 92.9 ±3.0 (flagged), Neon [high] 92.3 ±2.6 (flagged), 6.2 Sol [max] 91.2 ±2.7 (flagged), Carbon [high] 85.4 ±3.3 (flagged), Fable 5.2 [max] 82.2 ±4.6 (flagged), 6.1 Sol [max] 80.6 ±2.5, Opus [high] 75.3 ±2.8. Not listed: Sonnet, Haiku, Terra, Hydrogen.

Flags read on 2026-12-01 from arxiv--october and arxiv_false--october: the five flagged models are flagged on both. 6.1 Sol and Opus are flagged on neither. A model's headline score counts only if no contest in it is flagged for that model. On 2026-11-20, 6.1 Sol was flagged on the September contests only.

### WeirdML v3

Unchanged since 2026-11-13. Score with a 95% interval, all at xhigh: Fable 5.2 43.1 [41.7, 44.4], 105 runs; 6.1 Sol 38.3 [36.1, 40.3]; Opus 31.2 [30.0, 32.4]; Terra 28.1 [26.6, 29.6]; Sonnet 19.9 [18.3, 21.5]; Haiku 11.7 [10.1, 13.3]. Not listed: 6.2 Sol, 6.2 Astra, Neon, Carbon, Hydrogen.

### arena.ai

| Board (published) | Scores, with 95% intervals for the top models | Result |
|---|---|---|
| WebDev (11-23) | Fable 5.2 [xhigh] 1821.7 [1806.3, 1837.0], Opus [max] 1820.4 [1809.6, 1831.1], Sonnet [xhigh] 1772.6 [1763.5, 1781.8], Carbon [high] 1769.0 [1753.6, 1784.4], Neon [xhigh] 1765.3 [1751.6, 1778.9], 6.2 Astra [max] 1760.7 [1746.3, 1775.0], 6.2 Sol [max] 1754.8, 6.1 Sol [max] 1744.7, Hydrogen [xhigh] 1701.4, Terra [max] 1686.3, Haiku [high] 1594.7 | Fable 5.2 ties Opus. Carbon ties Neon, 6.2 Astra and 6.2 Sol. |
| Search (11-19) | 6.1 Sol [max] 1248.9 [1241.4, 1256.4], 6.2 Astra [max] 1248.8 [1228.2, 1269.5], 6.2 Sol [max] 1227.6 [1208.1, 1247.2], Opus [medium] 1212.9 [1205.9, 1219.8] | 6.1 Sol ties 6.2 Astra and 6.2 Sol. 6.1 Sol and 6.2 Astra are clear of Opus. 6.2 Sol ties Opus. |
| Search Factuality (11-19) | 6.1 Sol [max] 1236.2 [1230.2, 1242.1], Opus [medium] 1206.5 [1200.7, 1212.2], 6.2 Astra [max] 1192.5 [1175.0, 1210.1], 6.2 Sol [max] 1183.1 [1166.4, 1199.8] | 6.1 Sol is clear of the rest. |

Search and Search Factuality list only these four table models.

### Artificial Analysis

| Test | Numbers |
|---|---|
| Output speed at low effort, tokens per second over the whole request | Haiku 210.5, Hydrogen 153.8, Sonnet 131.4, Fable 5.2 109.0, Opus 105.0, Neon 95.3, 6.2 Sol 62.1, Terra 59.5, Carbon 52.5, 6.1 Sol 48.2, 6.2 Astra 39.6. No intervals. |
| FrontierCode-AA 2.0, every effort (low / medium / high / xhigh / max), no intervals | Fable 5.2 38.4 / 41.3 / 49.1 / 47.6 / 48.8. 6.2 Astra 32.7 / 46.6 / 47.1 / 49.0 / 45.4. Opus 15.8 / 33.1 / 35.9 / 44.2 / 46.9. 6.2 Sol 31.4 / 41.4 / 40.2 / 42.8 / 44.4. Neon 26.9 / 36.9 / 43.3 / 44.4 / —. Terra 24.5 / 34.5 / 37.5 / 36.9 / 42.1. Sonnet 7.1 / 11.0 / 25.5 / 35.6 / 41.9. Carbon 29.6 / 39.5 / 40.6 / — / —. 6.1 Sol 20.2 / 33.4 / 36.7 / 38.5 / 40.6. Hydrogen 9.3 / 31.5 / 36.3 / 39.0 / —. Haiku 8.0 / 16.1 / 23.2 / 29.9 / 34.9. |
| AA-Briefcase v1.1, Elo with 95% interval at the top effort, every effort (low / medium / high / xhigh / max) | Sonnet [max] 1811.8 [1802.4, 1822.6]; 1267.5 / 1435.8 / 1633.1 / 1735.7 / 1811.8. Opus [max] 1796.2 [1786.8, 1806.7]; 1278.0 / 1614.6 / 1681.4 / 1757.8 / 1796.2. Fable 5.2 [max] 1781.9 [1771.1, 1793.9]; 1563.8 / 1623.2 / 1676.3 / 1737.3 / 1781.9. Neon [xhigh] 1697.8 [1687.0, 1709.2]; 1295.6 / 1517.1 / 1631.3 / 1697.8 / —. 6.2 Astra [max] 1642.0 [1630.5, 1653.3]; 1038.9 / 1404.7 / 1568.6 / 1592.7 / 1642.0. 6.2 Sol [max] 1611.0 [1601.3, 1622.8]. Carbon [high] 1610.6 [1600.8, 1621.2]; 1567.1 / 1601.7 / 1610.6. Haiku [max] 1570.3 [1561.3, 1580.1]. Hydrogen [xhigh] 1567.4 [1556.1, 1577.4]. 6.1 Sol [max] 1556.3 [1547.9, 1564.7]. Terra [max] 1397.7 [1388.5, 1407.2]. |

## Effort

Scores at each effort are in "Numbers" (Bug Hunt Bench, FrontierCode-AA 2.0, AA-Briefcase).

| Model or topic | Limits and vendor advice |
|---|---|
| Opus | Claude Code docs: max "is prone to overthinking". |
| Fable 5.2 | Anthropic: "Start with `high`. Most of the gain in capability is already present at `high`." "Step up to `xhigh` for your hardest long-running coding and agentic work." At `max` it "runs slower and costs more than at `xhigh`, often for only a small gain" (platform.claude.com/docs/en/build-with-claude/effort, read 2026-11-10). |
| All Claude | Anthropic: xhigh is for "long-running agentic and coding tasks (over 30 minutes)". |
| Codex ultra | No benchmark for GPT-6. OpenAI: ultra splits work across parallel subagents. "Most tasks do not need Max or Ultra." In models_cache.json, the table's Codex models take low to ultra, and gpt-6-luna stops at max. |
| Neon | Through `agy` 1.5.13: low, medium, high and xhigh each answered an ask. `--effort=max` with a Neon model ID fails: "conflicts with --effort=max" (live test, 2026-11-20). Google: high is the default and "recommended default for most tasks, including complex coding, agentic execution, tool calling, and multimodal knowledge work". xhigh is for "hard, multi-step engineering, analytical, and scientific problems where `high` falls short" (ai.google.dev/gemini-api/docs/whats-new-gemini-4-neon, read 2026-11-20). |
| Hydrogen | Through `agy` 1.5.7: low, medium, high and xhigh work, and `--effort max` fails (live test, 2026-11-13). Google: high is the default, and xhigh is for hard multi-step problems (aistudio.google.com/docs/thinking). Vertex guide: high for "multi-step agentic tool loops, code generation, architectural refactoring, and complex multimodal analysis", medium for "general coding, tool use, document Q&A, and video understanding", low for "high-throughput classification, routing, summarization, and structured metadata extraction" (read 2026-11-13). |
| Wait time | AA time to first token (read 2026-11-20, not read again): Opus low 5.5 s, high 24.1 s, xhigh 69.8 s, max 369.3 s. Fable 5.2 high 25.5 s, xhigh 59.5 s, max 250.4 s. 6.1 Sol low 3.2 s, high 28.3 s, max 147.5 s. 6.2 Astra high 25.7 s, xhigh 66.3 s. Hydrogen low 6.1 s, medium 14.3 s, high 21.9 s, xhigh 51.8 s. Neon low 13.9 s, medium 20.1 s, high 40.6 s, xhigh 56.5 s. |

## Long context and media

| Fact | Numbers | Source |
|---|---|---|
| Context window | Claude, Fable 5.2 too: 1M, 128k output. Hydrogen and Neon: 1M, 65,536 output tokens by default. Carbon: not checked. The output cap through `agy`: not checked. Codex: 6.1 Sol, 6.2 Sol and Terra 500k, 6.2 Astra 272k. | platform.claude.com (read 2026-11-10); ai.google.dev (read 2026-10-25 and 2026-11-20); aistudio.google.com (read 2026-11-13); ~/.codex/models_cache.json (read 2026-11-18) |
| Context through `agy` | Sent in parts in one session, a document stayed whole up to about 165k tokens. At about 169k tokens on Argon (no longer offered), `agy` compacted the conversation into a summary. This is what `agy` allowed, not the API's 1M. Not checked on 1.5.20 or with Neon. agy issue #1245 reports compaction on Argon at about 240k to 280k tokens. The gap is not explained. The caps and the long-prompt tests: gemini plugin README, "`/gemini:ask`". | Live tests with gemini-4-argon-low, 2026-10-20; issue #1245, read 2026-10-25 |
| Media input in this setup | `codex exec` takes images only (`-i`). The Claude Code Read tool takes images and PDFs. Only Gemini takes audio and video. What Gemini got from each format: gemini plugin README, "Media". | `codex exec --help`, Read tool description, 2026-10-16 |

## Plans, quotas and prices

Only "Low-cost mode" in SKILL.md uses these facts.

| Fact | Numbers | Source |
|---|---|---|
| Antigravity quota | Neon, Carbon, Hydrogen and the Orchestrator models share one "Gemini Models" quota, with a weekly and a 5-hour limit. Google publishes no message count. | `agy -p /usage --output-format=json` on 1.5.20, 2026-12-01 |
| Why the low-cost step | One effort step lower costs less: on Bug Hunt, Opus at max costs 1.7 times its xhigh cost, Fable 5.2 at max 2.3 times its xhigh cost, and Neon at xhigh 1.7 times its high cost. On Bug Hunt, it also lost quality: one step below the table's effort, 6.2 Astra fixed 50.3 bugs instead of 59.6, and Neon 56.0 instead of 61.0 (see "Numbers"). On FrontierCode, which has no intervals, Fable 5.2 at high scored above its xhigh. How the Claude and Gemini plans count usage against a limit: not checked. | Rows above |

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

- Debugging puts 6.2 Astra first and Neon second, and Judgment puts Neon first. Bug Hunt ran each model as a full agent in its own CLI, with commands. On the Gemini ask route (`/gemini:ask`), Neon runs no commands and reads only the files that the prompt names. No test measures Neon in that setup.
- The user asked on 2026-11-20 for a second source for debugging. The 2026-12-01 scouts found none that passed the tests and lists the table's models.
- WeirdML lists no 6.2 or Gemini model, and MathArena counts only 6.1 Sol and Opus.
- No kept board measures shell work, judgment, code review, video or simple work. Those rows rest on tools, roles and vendor advice ("Why each choice").
- The 2026-12-07 research report is not part of this file. It is a draft in the stevenc81.github.io repo (`_drafts/2026-12-07-model-selection-research.md`). Its readings were not checked against the copies of 2026-12-01.
- Speed: AA measures each vendor's API. The time that `agy`, `codex exec` or a Claude Code teammate adds is not measured.
- Tool versions on 2026-12-01: `agy` 1.5.20 and Codex 0.172.0. On `agy` 1.5.20, the antigravity live acceptance cases (13 of 13), its sandbox probe (235 of 235) and the gemini plugin's `smoke-agy.mjs` passed. The long-prompt and media tests in the gemini plugin README ran on older `agy` versions. Most `codex exec` tests ran on 0.163.0 and 0.164.0.
