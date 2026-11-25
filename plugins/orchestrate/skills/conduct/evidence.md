# Evidence for the routing table

This file holds the facts behind the "Pick the model" table in SKILL.md: the sources and their verdicts, the numbers, and the reason for each choice. SKILL.md holds the rules, including the 5 tests for a source and how to refresh this file ("Refresh the evidence"). Do not copy benchmark scores into SKILL.md.

Checked on 2026-11-20: a full refresh from the six sources in "Sources used". The conductor downloaded each source that day. One Claude Opus 5.5 reader and one Codex gpt-6.1-sol reader read every number from those copies. The two readers agreed on every number. The conductor checked on the pages the quotes that change a row or a verdict: the MathArena flags, the AA speed definition and the Bug Hunt setup notes.

Names and terms: Opus, Sonnet and Haiku are the Claude 5.5 models. Fable 5.2 is Claude Fable 5.2, which the Claude Code alias `fable` runs. 6.1 Sol is gpt-6.1-sol, Terra is gpt-6.1-terra, 6.2 Sol is gpt-6.2-sol and 6.2 Astra is gpt-6.2-astra (both released 2026-11-17). Argon and Hydrogen are Gemini 4 Argon and Gemini 4 Hydrogen (released 2026-11-12). Neon is Gemini 4 Neon: launch reports date it 2026-11-18, and Google's page gives no date. `agy models` lists it on agy 1.5.13. AA is Artificial Analysis. "Tie" means the 95% intervals overlap. Where a board gives a standard error (SE), the interval is ±1.96 × SE. On Bug Hunt, a tie means the ranges of the runs overlap. The tables list only the models in the "Pick the model" table.

Models not in the table: Gemini 3.8 Flash (Hydrogen replaces it), the two Orchestrator models in `agy models` (gemini-pro-orchestrator-g1-pro and gemini-pro-orchestrator-neon: they plan with one model and work with another, at a fixed effort), and the other vendors' models in `agy models`. Gemini 4 Carbon is on AA, MathArena and arena.ai, but `agy models` does not list it for this sign-in (agy 1.5.8 offers it with a `GEMINI_API_KEY`). In Codex: gpt-6-astra, gpt-6-sol, gpt-6-luna, gpt-5.6-sol, gpt-5.6-terra, gpt-5.6-luna, gpt-reserve and codex-auto-review (~/.codex/models_cache.json, read 2026-11-20).

## Why each choice

One line per row of the "Pick the model" table. The numbers are in the sections below.

| Job | Why |
|---|---|
| Hard coding, large refactor | No primary source. AA FrontierCode-AA 2.0 (code changes to real repositories, graded by tests and a rubric) measures this job most directly: Fable 5.2 at high has the best score, just above 6.2 Astra at xhigh, with no intervals. Neon at xhigh is 4.7 points lower. Agent Arena agrees: Fable 5.2 is clearly first. 6.2 Astra is the best non-Claude model on FrontierCode. Fable 5.2 runs at high because its higher efforts score no higher on FrontierCode. SKILL.md "Effort" raises a job over 30 minutes to xhigh. |
| Routine coding with a clear scope | Vals Code Migration (change existing code, graded by hidden tests) measures this job most directly: Sonnet leads it, tied with Fable 5.2 and Opus. The best non-Claude model on it is 6.1 Sol, out of the top tie. Code Migration lists neither 6.2 Astra nor Neon, so FrontierCode ranks them: at medium, 6.2 Astra 46.6, Neon 36.9, 6.1 Sol 33.4. Medium follows Anthropic's advice for well-specified tasks (see "Effort"). |
| Shell, infra and deploy work | Agent Arena bash reliability: Opus has the best score, now clear of Fable 5.2. Terra at max is the best non-Claude model, clear of 6.2 Astra and 6.1 Sol. Argon, Hydrogen and Neon score below the average model. One board only. |
| Debugging, root cause | Bug Hunt Bench, primary: Neon at xhigh has the best mean. It ties 6.2 Astra at max, xhigh and high, and Fable 5.2 at max, and is clear of all others. 6.2 Astra at max is the best non-Google model. The user kept the tie rule on 2026-11-20: Neon first, though Bug Hunt ran Neon as a full agent and the setups in conduct differ (see "Known gaps"). The new rows ran in a different setup from the old ones (see "Sources used"). |
| Code review | No source passed the tests. Bug Hunt Bench finds and fixes bugs, the nearest test, so the row follows Debugging. |
| Front-end and web UI | WebDev Arena (people's votes on web apps) measures this job most directly: Fable 5.2 at xhigh has the best score, tied with Opus at max, and clear of the rest. Of the non-Claude models, 6.2 Astra has the best score, tied with Neon and 6.2 Sol. |
| Math | MathArena, primary: 6.2 Astra, 6.2 Sol and Fable 5.2 have the best scores. MathArena flags each of them as released after the contests on every contest they ran, so their scores fail test 4 and do not count. 6.1 Sol leads the rest, tied with Opus. Opus is the best non-OpenAI model. |
| Scientific or data research that runs code | WeirdML v3, primary: Fable 5.2 at xhigh leads, clear of 6.1 Sol and the rest. WeirdML lists neither 6.2 Astra nor Neon, so the other boards rank them: Vals MysteryMechanism puts both in the top tie with Fable 5.2, and AA CritPt puts 6.2 Astra above 6.1 Sol and Neon. Confidence is Medium, not High, because WeirdML does not list 6.2 Astra or Neon yet. |
| Analysis, reports, documents | Six Vals boards with private sets, and their leaders differ: Fable 5.2 leads Finance Agent, Excel Modeling and Immigration, Neon leads Tax and Legal Research, and Argon leads HLAB. Neon is in the top tie on all 5 boards that list it (Immigration does not). Opus and Argon are each in the top tie on 5 of the 6: Opus falls out on HLAB, and Argon on Immigration. AA-AnalystAgent (no intervals) puts 6.2 Astra first, and lists neither Fable 5.2 nor Neon. None measures this job more directly than the others. No clear winner, so the choice follows the tools: Claude reads PDFs and runs code. Of the Claude models, Opus and Sonnet are each in 5 top ties, and Opus scores higher on 4 of those 5. Neon is second: it scores above Argon on 4 of the 5 boards that list both. Vals ran it at xhigh. |
| Judgment, planning, critique | The boards disagree, and none measures this job more directly than the others. Neon has the best score on Arena Hard Prompts, tied with Argon and Opus. Argon has the best score on Instruction Following, tied with Neon and Opus. Fable 5.2 is on neither board. On Agent Arena steerability, Fable 5.2 has the best score, tied with Neon, and both are clear of Argon. No clear winner, so the choice follows the tools: a Claude teammate reads the repo and runs code. Neon is second: it is in the top tie on all three boards. arena.ai ran it at high. |
| Fact check of claims | No source passed the tests. The row follows Web research. |
| Web research across many sources | Arena Search: 6.1 Sol has the best score, clear of Opus. It lists only these 2 table models. Opus is the best non-OpenAI model. High, not the board's max, keeps the wait short (see "Effort"). |
| Long documents or code over 100k tokens | No source passed the tests. Claude has a 1M context. Through `agy`, Gemini keeps far less before it compacts (see "Long context and media"). Argon is second: in the gemini plugin README's long-prompt test ("`/gemini:ask`"), Argon passed in October 2026, and Hydrogen failed some runs on `agy` 1.5.7. On `agy` 1.5.13, Argon low and Neon low each passed it once. |
| Video or audio input | No source passed the tests. Only Gemini takes video and audio in this setup. Hydrogen at medium: Google's Vertex guide names medium for video understanding, and high for complex multimodal analysis (see "Effort"). At low, Hydrogen lost the last spoken word of a video that medium heard (gemini plugin README, "Media"). No test covers long or dense video. On `agy` 1.5.13, Neon low and medium got a short MP3 and MP4 right, the last spoken word too (one run each). |
| Bulk simple work | No source measures quality on simple work. Haiku has the Claude Code tools. Google's Vertex guide names Hydrogen low for classification, summarization and metadata extraction (see "Effort"). Haiku is weak at long agent work: near the average model on Agent Arena, and under half the bugs of the top tie on Bug Hunt. |
| Speed-critical short answers | AA output speed at low effort, which counts the whole request, first token included: Haiku is fastest, and Hydrogen is the fastest non-Claude model. No intervals. The user chose this measure on 2026-11-20 as the simplest. The refresh of 2026-11-18 added the time to first token again, which counted it twice. AA does not say how long its test answers are, so a very short answer may rank differently. |

## Sources

### Sources used

A refresh reads numbers only from these six sources.

| Source | Verdict | Failed tests and why | How to read it |
|---|---|---|---|
| Bug Hunt Bench | Primary for rows with 3 or more runs. Secondary for rows with 1 or 2 runs (test 3). | None for rows with 3 or more runs. 105 real bugs in two TypeScript repos, a held-back answer key, each model in its own CLI. Doubts on test 2, open with the user since 2026-11-20: the judge model differs between rows (gpt-5.5, grok-4.7, gpt-6.1-sol), also within Argon's efforts. The 6.2 Sol, 6.2 Astra and Neon rows ran with file timestamps flattened, and the older rows ran with them intact. The timestamps mark the files where the bugs were planted. In unpublished runs with them, 6.2 Astra used them and scored 70.3 at max, against 62.7 without. Whether other models used them was not checked. The 6.2 Astra high and xhigh rows got runs 4 and 5 "after high's first three scored above xhigh's". | bughunt.productcompass.pm/data/benchmark.json. Use rows where `superseded` is null. `n_runs` gives the runs, and the row's `caveat` or `note` gives each run's score and the setup. `cost_usd` is a list cost per run. |
| MathArena | Primary | None. New contests, 4 runs per problem (not checked on 2026-11-20). Epoch AI funds it with a grant. Test 4 fails for a model released after the contests: the site flags it, and that model's score does not count. | matharena.ai/models, the headline table. "±" is a 95% bootstrap interval. Cost is per problem. The flags are on matharena.ai/competition_tables/<contest>, as a `contamination-warning` span with the title "Model was released after competition release." |
| WeirdML v3 | Primary | None. One researcher at the Norwegian Defence Research Establishment runs it, and Epoch AI pays most API costs. Each model runs in its own CLI. The test answers are hidden, and the site shows only 4 of its 11 tasks. Epoch's review of v2: "Verified". | htihle.github.io/assets/data/weirdml_v3.json, list `models`: `score` and `interval` (95%, multiply by 100), `runs`, `reasoning_effort`, `mean_api_cost_usd` per run. |
| Vals AI, boards with a private test set | Secondary | 1: "Companies pay Vals to test their models" (TechCrunch, 2026-09-19). | vals.ai/benchmarks/<slug>: html.unescape the Astro props, and read `benchmarkView.tasks.overall`. "±" is a standard error. Effort is in `compute_effort` or `reasoning_effort`. Neon's key is `google/cobalt-c-high-1p00`. MysteryMechanism, HLAB and Immigration show no effort: their runs use each model's default (Claude 5.5 and the Codex models max, Fable 5.2 and Argon high, Hydrogen xhigh; Neon not checked). HLAB's `dataset_type` says "public", but its page says the results come from the held-out set. |
| arena.ai | Secondary | 1: it ranks its own Max router first on Agent Arena, and sells evaluations to model labs. | The Hugging Face dataset lmarena-ai/leaderboard-dataset, files `<subset>/latest-00000-of-00001.parquet`. Subsets: `agent`, `agent_bash_reliability`, `agent_steerability` and `webdev` (no style-control version exists), `text_style_control` (categories hard_prompts and instruction_following) and `search_style_control`. `[low, high]` is a 95% interval. Agent scores are "net improvement" against the average model, multiplied by 100. arena.ai returns 403 to plain web tools. |
| Artificial Analysis | Secondary | 1: it sells custom benchmarking and "technical testing for models listed (& not listed) in our public benchmarks" to AI providers (artificialanalysis.ai/contact). | Speed: artificialanalysis.ai/models/<base slug>. The page holds one variant object per effort. Read `headline.outputSpeed` only from inside the variant object `{"id":…,"slug":"<slug>",…}`. AA defines it as "Output tokens divided by total request time, including time to first token", averaged over 5 days. The suffix-less slug is the top effort. No intervals. Tests: FrontierCode-AA 2.0 (132 private tasks, 3 attempts each), CritPt v2 full set (private) and AA-AnalystAgent (80 private questions, pass^5 over 5 runs), at artificialanalysis.ai/evaluations/<slug>. Only a headless browser shows every effort: open the model picker, "Select all", "Save". The score chart then lists all names, then all values in the same order. Use no other AA board or index. |

Vendor docs and model cards are not used for ranking (tests 1 and 2). They stay the source for prices, limits, effort names and the vendors' advice on effort.

### Sources not used

| Source | Failed tests and why |
|---|---|
| SWE-rebench | None, but it lists none of the table's models. Its newest window ends 2026-07-01 (not checked on 2026-11-20). |
| Epoch FrontierMath, ECI, SimpleQA Verified | 1: OpenAI funds FrontierMath, and Epoch does paid work for OpenAI and Google DeepMind. |
| Snorkel Senior SWE-bench | 1: it sells data and evaluation work to AI labs. 50 of its 100 tasks are public. |
| FACTS Search V2 and FACTS Grounding (Kaggle) | 1: Google runs them. FACTS Search was last updated 2026-10-10. |
| ARC Prize | 1: Google and xAI donate, and its donor page offers "Influence" and advisory groups on "next-gen benchmark criteria". 3: no intervals or run counts. |
| Roboflow Vision Evals | 4: the page does not say the set is private. It decides no row. |
| Coarena | 1: it sells eval access and licenses data to AI labs. It decides no row. |
| Plotly DataAnalyticsBench | 3: one run per model. |
| Vals: public task sets, the Vals Index, BioMysteryBench, ProgramBench, KSP, Vibe Code Bench 1-100 | 1, and 3 or 4. Vibe Code Bench 1-100 is not scored against the tests: it matches no row. |
| Artificial Analysis: Intelligence Index and other boards | 1, and 3 or 4. |
| Terminal-Bench 4 (tbench.ai, Vals, AA) | 2, 4, 5: Epoch found scoring errors in 30 of 66 tasks (45.5%). |
| METR time horizons | It lists none of the table's models. Dropped by the user on 2026-10-26. |
| LiveBench 2.0 | 1: Abacus.AI sponsors it and is ranked on it. 3. |
| Scale AI Labs, Surge AI boards | 1: data vendors to labs. 3 or 4. |
| DesignArena, Toloka Arena | 1: they sell data or evaluations to labs. |
| Exa ATLAS, GitHub ReviewBench, Qodo code review | 1: each ranks its own product. |
| Kagi LLM benchmark, gateway pages (OpenRouter, Eden AI, ZenMux) | 1: they resell model access. 3 or 2. |
| Fireworks Specialized Intelligence Index, benchlm.ai and other aggregators | 2: they copy other boards. |
| SimpleBench | Test 1 not checked. It fits no row. |
| o11y-bench (Grafana) | 2: open submissions. 4: public tasks. |
| Lech Mazur boards | 3 or 4. They fit no row. |
| FrontierSWE v2, VulcanBench | 1: paid work for labs. 4: public tasks. |
| Zapier AutomationBench | 3, 5: grading bugs in 34% of the public tasks. |
| Vectara, Parallel.ai, Deep Research Bench, HELM Long Context, Fiction.LiveBench, SWE-bench-Live, Martian, tau-bench, Video-MME, DuelLab GameBench | 2 or more of tests 2 to 5. |

## Numbers

All read on 2026-11-20 from copies downloaded that day. Effort is in brackets where the board gives it.

### Bug Hunt Bench (primary for rows with 3 or more runs)

Mean bugs fixed of 105, the runs, and the list cost per run. The file was updated 2026-11-19.

| Model | Rows with 3 or more runs | Rows with 1 or 2 runs |
|---|---|---|
| Neon | xhigh 63.0 (65/63/61) $46.34; high 57.0 (57/59/55) $29.11; medium 47.7; low 29.7 | — |
| 6.2 Astra | max 62.7 (65/62/61) $28.35; xhigh 60.2 (60/61/59/59/62) $22.82; high 59.6 (57/65/62/57/57) $19.84; medium 50.3; low 46.3 | — |
| Fable 5.2 | max 58.0 (56/53/65) $139.65; xhigh 49.0 (54/45/48) $61.01 | high 43.0, medium 41.5, low 41.0 |
| 6.2 Sol | max 54.7 (54/54/56) $7.00; high 49.7; xhigh 49.0; medium 45.7; low 36.0 | — |
| Sonnet | max 51.3 (57/54/43) $154.03; xhigh 36.0 $42.86; high 34.3; medium 23.3; low 19.0 | — |
| 6.1 Sol | max 44.3 (44/42/47) $5.88; xhigh 42.7 (41/43/44) $4.35 | high 36.5, medium 29.0, low 22.5 |
| Opus | max 41.7 (43/39/43) $58.53; xhigh 36.0 $34.98; high 31.7; medium 30.3; low 22.3 | — |
| Argon | high 40.7 (40/45/37) $7.16; medium 39.3 (33/39/46); low 35.3 | — |
| Terra | max 40.7 (34/42/46) $3.88; xhigh 11.3; high 9.7; medium 7.3; low 6.0 | — |
| Hydrogen | xhigh 32.7 (43/27/28) $7.07; high 28.3; medium 24.7; low 10.3 | — |
| Haiku | xhigh 18.3 $4.80 | max 21.5, high 16.0, medium 12, low 11 |

Harnesses: Claude Code, Codex CLI (0.166.0 on Linux cloud machines for the 6.2 rows, an older Codex on a Windows laptop for the other OpenAI rows), and the Antigravity CLI (Neon on 1.5.11, on a Windows laptop with the subscription sign-in). The 6.2 and Neon rows were judged by grok-4.7.

### MathArena (primary)

Headline, with 95% intervals: 6.2 Astra [max] 92.2 ±2.4 (flagged), 6.2 Sol [max] 89.5 ±2.2 (flagged), Fable 5.2 [max] 82.4 ±4.9 (flagged), 6.1 Sol [max] 80.6 ±2.5, Opus [high] 75.3 ±2.9, Argon [high] 62.1 ±9.9 (flagged). Cost per problem: 6.2 Sol $0.96, 6.1 Sol $1.07, 6.2 Astra $2.67, Opus $3.92, Fable 5.2 $38.89. Not listed: Sonnet, Haiku, Terra, Hydrogen, Neon.

Flags read on 2026-11-20 from four contest tables (arxiv--october, arxiv_false--october, arxivlean--september, arxiv--september): 6.2 Astra and 6.2 Sol are flagged on every contest they ran. Argon is flagged on all four. 6.1 Sol is flagged on the September contests only. The Fable 5.2 flags come from the 2026-11-18 refresh.

### WeirdML v3 (primary)

Unchanged since 2026-11-13. Score with a 95% interval, runs, and API cost per run, all at xhigh except Argon at high: Fable 5.2 43.1 [41.7, 44.5] 105 runs $28.93; 6.1 Sol 38.3 [36.1, 40.3] $5.29; Opus 31.2 [30.0, 32.4] $10.25; Terra 28.1 [26.6, 29.6] $2.86; Argon 20.3 [18.7, 21.8] $16.21; Sonnet 19.9 [18.3, 21.6] $9.27; Haiku 11.7 [10.1, 13.3] $2.30. Not listed: 6.2 Sol, 6.2 Astra, Hydrogen, Neon.

### Vals AI (secondary)

Score ±SE. Claude 5.5 and the Codex models ran at max, Fable 5.2 and Argon at high, and Hydrogen and Neon at xhigh, except where the row says otherwise. "Top tie" lists the models that tie the leader.

| Board (updated) | Scores | Top tie |
|---|---|---|
| Code Migration v1.1 (11-09) | Sonnet 86.88±1.52, Fable 5.2 83.27±3.12, Opus 81.01±3.21, 6.1 Sol 77.32±2.98, Argon 70.80±3.72, Haiku 52.36±3.49 | Sonnet, Fable 5.2, Opus |
| Vibe Code Bench v1.1 (11-18) | Fable 5.2 93.77±1.15, Neon 93.70±1.17, Sonnet 92.39, Argon 91.91, Haiku 90.44, Opus 90.29, 6.2 Astra 89.90±2.04, 6.1 Sol 88.93, Hydrogen 87.78, 6.2 Sol 87.62, Terra 84.00±2.87 | All but Terra |
| MysteryMechanism (11-18) | 6.2 Astra 53.15±3.36, Fable 5.2 51.80, Opus 49.55, Sonnet 49.10, 6.1 Sol 46.40, Argon 45.50, Neon 45.05±3.35, 6.2 Sol 36.94, Haiku 35.14 | 6.2 Astra to Neon |
| Finance Agent v2.1 (11-18) | Fable 5.2 69.47±1.98, Neon 68.56, Opus 67.85, Argon 67.66, Sonnet 67.28, Haiku 65.37, Hydrogen 65.12, 6.1 Sol 61.82±2.11, 6.2 Astra 60.75, 6.2 Sol 58.91, Terra 55.96 | Fable 5.2 to 6.1 Sol |
| Excel Modeling v1.1 (11-18) | Fable 5.2 77.38±2.19, Neon 76.46, 6.2 Astra 76.03, Sonnet 75.90, Opus 75.84, Hydrogen 75.80, Argon 74.83, 6.2 Sol 74.29, Terra 73.33, 6.1 Sol 71.09±2.75, Haiku 65.48±3.69 | All but Haiku |
| Tax Agent (11-18) | Neon 54.89±3.59, Hydrogen 52.31, Argon 49.22, Opus 44.54, Sonnet 41.96±3.56, Fable 5.2 32.09, Haiku 31.92, 6.2 Sol 24.84, 6.2 Astra 21.84, 6.1 Sol 21.75, Terra 17.08 | Neon, Hydrogen, Argon, Opus, Sonnet |
| Legal Research (11-18) | Neon 56.25±3.45, Argon 54.81, Hydrogen 53.85, Opus 50.48, Sonnet 48.08, Fable 5.2 46.15, Haiku 43.75, 6.2 Astra 42.79±3.44, 6.1 Sol 38.46, 6.2 Sol 37.02, Terra 25.96 | Neon to 6.2 Astra |
| HLAB-Vals-1.1, held-out set (11-18) | Argon 27.08±3.74, Neon 19.58±3.31, 6.2 Astra 16.25±3.08, 6.2 Sol 12.08, Hydrogen 11.25, Sonnet 10.42, Opus 9.17, 6.1 Sol 6.25, Fable 5.2 5.00, Haiku 4.17, Terra 1.67 | Argon, Neon, 6.2 Astra |
| Immigration, 262 private questions (11-09) | Fable 5.2 73.98±1.33, Opus 72.14±1.45, Sonnet 68.96±1.54, Argon 68.08±1.45, 6.1 Sol 67.81, Haiku 61.79 | Fable 5.2, Opus, Sonnet |

Each board also shows the cost per test.

### arena.ai (secondary)

| Board (published) | Scores, with 95% intervals for the top models | Result |
|---|---|---|
| Agent Arena overall (11-18) | Fable 5.2 [max] 27.42 [24.46, 30.38], Opus [max] 18.63 [16.60, 20.65], Neon [high] 18.41 [15.90, 20.93], Sonnet [max] 15.56, 6.2 Astra [max] 15.22, Hydrogen [high] 13.52, 6.2 Sol [max] 11.31, 6.1 Sol [max] 11.31, Terra [max] 10.48, Argon [high] 10.31, Haiku [high] −0.61 | Fable 5.2 is clear. |
| Bash reliability (11-18) | Opus [max] 14.04 [13.61, 14.47], Fable 5.2 [max] 13.06 [12.59, 13.52], Terra [max] 12.69 [12.35, 13.03], Sonnet [max] 11.93, 6.2 Astra [max] 7.69 [6.30, 9.08], Haiku 6.55, 6.1 Sol 4.34, 6.2 Sol 4.28, Hydrogen −4.55, Argon −5.96, Neon −5.97 | Opus is clear of Fable 5.2. Terra is clear of 6.2 Astra. |
| Steerability (11-18) | Fable 5.2 [max] 24.48 [22.29, 26.67], Neon [high] 21.20 [19.12, 23.28], Opus [max] 17.97 [16.08, 19.85], Hydrogen [high] 17.44, Sonnet 14.83, 6.2 Astra 13.98, 6.2 Sol 13.38, Terra 13.24, Argon 12.22 [11.25, 13.18], 6.1 Sol 11.45, Haiku 0.78 | Fable 5.2 ties Neon. Both are clear of Argon. |
| WebDev (11-18) | Fable 5.2 [xhigh] 1823.8 [1807.3, 1840.4], Opus [max] 1818.4 [1807.3, 1829.5], 6.2 Astra [max] 1780.6 [1760.3, 1800.9], Sonnet [xhigh] 1773.0, Neon [high] 1763.9 [1750.2, 1777.6], 6.2 Sol [max] 1756.7 [1737.9, 1775.5], 6.1 Sol [max] 1744.1, Hydrogen 1702.9, Terra 1682.5, Argon 1680.6, Haiku 1595.6 | Fable 5.2 ties Opus. 6.2 Astra ties Neon and 6.2 Sol. |
| Hard Prompts (11-18) | Neon [high] 1546.1 [1533.6, 1558.6], Argon [high] 1544.3 [1538.2, 1550.5], Opus [high] 1530.8 [1523.9, 1537.8], Hydrogen 1511.2, 6.1 Sol 1507.2, Sonnet 1498.4, Haiku 1447.2 | Neon ties Argon and Opus. |
| Instruction Following (11-18) | Argon [high] 1526.9 [1519.3, 1534.5], Neon [high] 1522.0 [1505.3, 1538.7], Opus [high] 1517.1 [1508.3, 1525.9], Hydrogen 1498.5, 6.1 Sol 1483.8, Sonnet 1479.9, Haiku 1422.2 | Argon ties Neon and Opus. |
| Search (11-09) | 6.1 Sol [max] 1248.5 [1240.5, 1256.4], Opus [medium] 1213.0 [1206.2, 1219.8] | 6.1 Sol is clear of Opus. |

Fable 5.2, Terra, 6.2 Sol and 6.2 Astra are not on Hard Prompts or Instruction Following. Search lists only 6.1 Sol and Opus.

### Artificial Analysis (secondary)

| Test | Numbers (no intervals) |
|---|---|
| Output speed at low effort, tokens per second over the whole request | Haiku 216.3, Hydrogen 157.7, Sonnet 132.7, Fable 5.2 108.1, Opus 102.9, Neon 97.1, 6.2 Sol 61.9, Terra 53.4, 6.1 Sol 48.9, 6.2 Astra 44.7. Argon has no low variant: at medium, 55.4. |
| FrontierCode-AA 2.0, best effort per model | Fable 5.2 [high] 49.1, 6.2 Astra [xhigh] 49.0, Opus [max] 46.4, Neon [xhigh] 44.4, 6.2 Sol [max] 44.4, Terra [max] 42.3, Sonnet [max] 41.7, 6.1 Sol [max] 40.6, Hydrogen [xhigh] 39.0, Haiku [max] 34.9, Argon [high] 25.7. Fable 5.2 at other efforts: xhigh 47.6, max 48.8. Neon: high 43.3, medium 36.9, low 26.9. At medium: 6.2 Astra 46.6, 6.1 Sol 33.4. |
| CritPt v2 full set, best effort per model | Fable 5.2 [max] 86.3, 6.2 Astra [max, high] 83.7, 6.1 Sol [xhigh, max] 82.6, Opus [max] 81.7, Terra [max] 81.4, Hydrogen [xhigh] 80.6, 6.2 Sol [max] 78.6, Neon [low, medium] 78.0, Sonnet [max] 75.7, Argon [high] 72.9, Haiku [xhigh] 66.3. |
| AA-AnalystAgent, pass^5 | 6.2 Astra [max] 62.5, Sonnet [max] 57.5, Opus [max] 56.3, 6.2 Sol [max] 53.8, Haiku [max] 53.8, 6.1 Sol [max] 50.0, Argon [high] 48.8. Not listed: Fable 5.2, Terra, Hydrogen, Neon. |

## Effort

Scores at each effort are in "Numbers" (Bug Hunt Bench, FrontierCode-AA 2.0).

| Model or topic | Limits and vendor advice |
|---|---|
| Opus | Claude Code docs: max "is prone to overthinking". |
| Sonnet | Anthropic, for agentic coding: "start with medium for well-specified tasks and move to high for harder or longer ones". |
| Fable 5.2 | Anthropic: "Start with `high`. Most of the gain in capability is already present at `high`." "Step up to `xhigh` for your hardest long-running coding and agentic work." At `max` it "runs slower and costs more than at `xhigh`, often for only a small gain" (platform.claude.com/docs/en/build-with-claude/effort, read 2026-11-10). |
| All Claude | Anthropic: xhigh is for "long-running agentic and coding tasks (over 30 minutes)". |
| Codex ultra | No benchmark for GPT-6. OpenAI: ultra splits work across parallel subagents. "Most tasks do not need Max or Ultra." In models_cache.json, the table's Codex models take low to ultra, and gpt-6-luna stops at max. |
| Argon | Through `agy`, Argon stops at high: `--effort=xhigh` and `--effort=max` fail (live test, 2026-10-26). Google: medium for most work, high for hard math, science and agent tasks. |
| Neon | Through `agy` 1.5.13: low, medium, high and xhigh each answered an ask. `--effort=max` with a Neon model ID fails: "conflicts with --effort=max" (live test, 2026-11-20). Google: high is the default and "recommended default for most tasks, including complex coding, agentic execution, tool calling, and multimodal knowledge work". xhigh is for "hard, multi-step engineering, analytical, and scientific problems where `high` falls short" (ai.google.dev/gemini-api/docs/whats-new-gemini-4-neon, read 2026-11-20). |
| Hydrogen | Through `agy` 1.5.7: low, medium, high and xhigh work, and `--effort max` fails (live test, 2026-11-13). Google: high is the default, and xhigh is for hard multi-step problems (aistudio.google.com/docs/thinking). Vertex guide: high for "multi-step agentic tool loops, code generation, architectural refactoring, and complex multimodal analysis", medium for "general coding, tool use, document Q&A, and video understanding", low for "high-throughput classification, routing, summarization, and structured metadata extraction" (read 2026-11-13). |
| Wait time | AA time to first token: Opus low 5.5 s, high 24.1 s, xhigh 69.8 s, max 369.3 s. Sonnet low 2.3 s, high 10.4 s, max 274.5 s. Fable 5.2 high 25.5 s, xhigh 59.5 s, max 250.4 s. 6.1 Sol low 3.2 s, high 28.3 s, max 147.5 s. Terra max 178.4 s. 6.2 Astra high 25.7 s, xhigh 66.3 s. Argon high 47.4 s. Hydrogen low 6.1 s, medium 14.3 s, high 21.9 s, xhigh 51.8 s. Neon low 13.9 s, medium 20.1 s, high 40.6 s, xhigh 56.5 s. |

## Long context and media

| Fact | Numbers | Source |
|---|---|---|
| Context window | Claude, Fable 5.2 too: 1M, 128k output. Argon, Hydrogen and Neon: 1M, 65,536 output tokens by default. The output cap through `agy`: not checked. Codex: 6.1 Sol, 6.2 Sol and Terra 500k, 6.2 Astra 272k. | platform.claude.com (read 2026-11-10); ai.google.dev (read 2026-10-25 and 2026-11-20); aistudio.google.com (read 2026-11-13); ~/.codex/models_cache.json (read 2026-11-18) |
| Context through `agy` | Sent in parts in one session, a document stayed whole up to about 165k tokens. At about 169k tokens on Argon, `agy` compacted the conversation into a summary. This is what `agy` allows, not the API's 1M. agy issue #1245 reports compaction on Argon at about 240k to 280k tokens. The gap is not explained. The caps and the long-prompt tests: gemini plugin README, "`/gemini:ask`". | Live tests with gemini-4-argon-low, 2026-10-20; issue #1245, read 2026-10-25 |
| Media input in this setup | `codex exec` takes images only (`-i`). The Claude Code Read tool takes images and PDFs. Only Gemini takes audio and video. What Gemini got from each format: gemini plugin README, "Media". | `codex exec --help`, Read tool description, 2026-10-16 |

## Plans, quotas and prices

Only "Low-cost mode" in SKILL.md uses these facts.

| Fact | Numbers | Source |
|---|---|---|
| Codex credits per 1M tokens (input / cached input / output) | 6.2 Astra 200 / 10 / 1,000. 6.2 Sol and 6.1 Sol 50 / 2.5 / 250. Terra 25 / 1.25 / 125. | learn.chatgpt.com/docs/pricing, read 2026-11-18 |
| Antigravity quota | Neon, Hydrogen, Flash and Orchestrator (Neon) share the "Gemini Models" quota. Argon has its own weekly quota. More: gemini plugin README, "`/gemini:ask`" and "Which model runs the review?". Google publishes no message count. | `agy -p /usage` on 1.5.13, 2026-11-20; gemini plugin README |
| Why the low-cost steps | One effort step lower: on Bug Hunt, Opus at max costs 1.7 times its xhigh cost, Sonnet 3.6 times, Fable 5.2 2.3 times, and Neon at xhigh 1.6 times its high cost (see "Numbers"). Argon high to medium: close on Bug Hunt (see "Numbers"), and Google recommends medium for most work. Terra stays at max: at xhigh and below it fixes far fewer bugs (see "Numbers"). Hydrogen stays as it is: the table runs it at high only for long or dense video, and SKILL.md "Effort" keeps medium for speech in video. How the Claude and Gemini plans count usage against a limit: not checked. | Rows above |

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

- Debugging and Code review put Neon first. Bug Hunt ran Neon as a full agent in the Antigravity CLI, with commands. On the ask route (`/gemini:ask`), Neon runs no commands, cannot list folders, and reads only the files that the prompt names. On the exec route (`antigravity exec`), Neon runs commands in a sandbox and its commands read the whole disk outside `agy`'s own folders, except in a job with `--untrusted` or `--search` (SKILL.md "How to call each vendor"). No test measures Neon in either setup.
- Bug Hunt's test-2 doubts (see "Sources used") are open with the user since 2026-11-20, who asked to look for a second source for debugging.
- WeirdML and MathArena do not list Neon yet.
- Speed: AA measures each vendor's API. The time that `agy`, `codex exec` or a Claude Code teammate adds is not measured.
- Tool versions on 2026-11-20: `agy` 1.5.13 and Codex 0.171.0. On `agy` 1.5.13, `npm test`, `smoke-agy.mjs` and `smoke-review.mjs` passed, and so did the live tests of `--image-out`, `--resume`, a prompt in parts and media (gemini plugin README). On Codex 0.171.0, the reader job with `--search` and the permission profile passed. The compaction test in "Long context and media" ran on 2026-10-20. Most `codex exec` tests ran on 0.163.0 and 0.164.0.
