# aicharts

Compare coding setups on [aicharts](https://aicharts.io). If one fails, [check which tasks another setup passed](https://aicharts.io/studies/2026-12-20/retry-or-switch) using counts from the same Terminal-Bench grade.

```text
Terminal-Bench 4.1 · GPT-6.3 Astra missed 105 attempts
Repeat Astra     50 / 420 paired attempts passed
Switch to Carbon 211 / 525 paired attempts passed
```

These pairs reuse published trials. Neither agent saw the failure. Without a way to verify a pass, compare one attempt each.

The explorer opens on CursorBench. Use the benchmark picker to compare performance across tasks, or [find a local coding model](https://aicharts.io/models/local) for the work you want to do in OpenCode.

## How it works

```
  DuelLab GameBench 2 ────────┐ score and cost per setting
  Terminal-Bench leaderboard ─┤ one agent run per model
  Epoch AI benchmarks ────────┼─▶ refresh-data.ts ─▶ data/releases.json ─▶ aicharts.io
  LiteLLM and models.dev ─────┘ scores and prices    reviewed snapshot      charts and pages
  Argo-Bench, Roboflow and IronBee ────────▶ static snapshots ────────────▶ explorer
  OpenRouter and models.dev ───────────────▶ data/listings.json ──────────▶ model pages
  Vapor's OpenCode suggestions ────────────▶ data/opencode-models.json ───▶ setup choices
```

The [schema v2 release API](https://aicharts.io/api/releases) includes the release catalog, GameBench 2 settings, Terminal-Bench runs, Epoch AI scores and API prices. The explorer loads its Argo-Bench, Roboflow and IronBee snapshots outside this API. The abridged example below shows one model from the release API.

```json
{
  "slug": "claude-opus-5-5",
  "terminalBench": {
    "version": "4.1", "agent": "Claude Code", "effort": "max",
    "originalVersion": "4.0", "originalSuccesses": 214, "successes": 217,
    "costStatus": "complete", "pricedTrials": 330,
    "accuracy": 65.76, "trials": 330, "costPerTaskUsd": 14.2989,
    "tokensPerTask": { "total": 24345704, "output": 269135 }, "minutesPerTask": 79.8
  },
  "epoch": [{ "benchmark": "mirrorCode", "effort": "max", "score": 95.6, "stderr": 2.6 }],
  "pricing": { "inputPer1M": 4, "outputPer1M": 20, "cachedInputPer1M": 0.2, "maxInputTokens": 1000000, "source": "litellm" }
}
```

## Quick start

```bash
bun install --frozen-lockfile
bun run dev
```

## What you can read

- [`/effort`](https://aicharts.io/effort) shows what changed between adjacent tested settings of the same model. [`/calculator`](https://aicharts.io/calculator) separates benchmark attempts from cached editor turns.
- [`/benchmarks/terminal-bench`](https://aicharts.io/benchmarks/terminal-bench) includes the three-lab catalog and an all-setups view. See alternative providers, agents, and routers, including setups outside the release API.
- [`/`](https://aicharts.io): the explorer. Compare a model with today's lineup or the models available on its release day. Pick the benchmark above the chart.
- [`/models`](https://aicharts.io/models) lists releases and updates. Each model keeps its address when benchmark results arrive. Follow [changes by RSS](https://aicharts.io/models/feed.xml) or read the [model index](https://aicharts.io/api/models).
- [`/models/local`](https://aicharts.io/models/local) filters Ollama builds by memory, free space, and whether you need tools to edit files. Publisher scores describe their own test setups.
- [`/compare`](https://aicharts.io/compare) and `/compare/<newer>-vs-<older>`: a head-to-head page for every two releases that were current at the same time, plus each release against the one it replaced. The reverse order redirects to the canonical page. Pairs with no result in common stay out of search results.
- [`/agents`](https://aicharts.io/agents) and `/agents/<a>-vs-<b>`: Codex, Claude Code and Antigravity CLI compared through the current models' runs inside each.
- [`/api`](https://aicharts.io/api): the free JSON API, [`/api/releases`](https://aicharts.io/api/releases), field by field, with examples, caching and each source's license. It needs no key and any website may call it.
- [`/llms.txt`](https://aicharts.io/llms.txt) and [`/sitemap.xml`](https://aicharts.io/sitemap.xml): entry points for agents and crawlers.

### The chart

| Benchmark | What it measures | Explorer view |
| --- | --- | --- |
| **CursorBench** *(default)* | Coding agents work across multiple files in an editor. | Pass rate against mean API cost or output tokens per task, by reasoning effort. |
| **Argo-Bench** | Data agents work on 210 tasks across finance, accounting, operations and growth. | 0–100 score against mean model API cost or output tokens per task, with a point for each tested setting. |
| **Roboflow Visual Reasoning** | Models answer image-based reasoning questions, graded against ground truth by a model judge. | Judged accuracy against estimated API cost or output tokens per sample. |
| **IronBee Code Review** | Models review 50 real pull requests, with three runs per setting. | F₂ score against estimated uncached API cost or output tokens per pull request. F₂ gives recall more weight than precision. |
| **GameBench 2** | Code generation across eight strategy games. Generated players compete against a shared reference field. | 0–100 score against cost per generated program, with a point for each tested setting. |
| **Terminal-Bench** | Coding agents completing terminal tasks. | Percent of passed trials against cost or output tokens per attempt. |
| **MirrorCode** | Reimplementing complete software packages against tests. | Best published score and measured effort levels. |
| **GPQA Diamond** | Graduate-level science questions with verifiable answers. | Best published score and measured effort levels. |
| **FrontierMath Tiers 1–3** | Private problems written by expert mathematicians. | Best published score and measured effort levels. |

- **Lineup** *(default)*: current and superseded models, grouped by tier so each lab's models at the same level sit together: Claude Fable, GPT Astra and Gemini Carbon; then Claude Opus, GPT Sol and Gemini Neon; and so on down to each lab's smallest models. Opens in **Live**. The tiers are listed in `lib/lineup.ts`; a new model line takes the tier of the current model nearest to it in output price until it is listed there.
- **Releases**: every model by release date. Opens in **At release**.
- **At release** compares a release with the models out on its launch day; **Live** compares it with current releases that have measurements in the selected snapshot.
- **Frontier star** marks a setting where no other point scores higher at the same budget or less and the setting reaches at least 75% of the top frontier score. Explorer stars follow the benchmark, model cohort and lab filter. Model and agent pages show Terminal-Bench stars.
- Each budget chart draws on a fixed scale for its benchmark and budget metric. Switching the model, order, cohort or lab filter keeps the axes in place.

## Where the data comes from

| Source | License | What aicharts takes |
| --- | --- | --- |
| [DuelLab GameBench 2](https://huggingface.co/datasets/DuelLab/gamebench-2-results) | CC BY 4.0 | Ranked effort settings with complete scores and costs across all eight games |
| [Terminal-Bench leaderboard](https://github.com/harbor-framework/terminal-bench/tree/main/leaderboard) | Apache-2.0 | Submitted runs, trials passed, 95% interval, cost, tokens, and minutes per trial, agent, and setting |
| [Epoch AI, Capabilities & benchmarking](https://epoch.ai/benchmarks) | CC BY 4.0 | MirrorCode, GPQA Diamond and FrontierMath Tiers 1–3 scores with standard errors, and release dates |
| [LiteLLM model prices](https://github.com/BerriAI/litellm/blob/main/model_prices_and_context_window.json) | MIT | The labs' list API prices per million tokens and the longest input |
| [models.dev](https://models.dev) | MIT | List API prices LiteLLM lacks, from the labs' own sections, plus release dates and open-weight flags |
| [OpenRouter](https://openrouter.ai/models) | Public API | Release dates and open-weight flags, and a labeled host price when no source has the lab's own |

The [benchmark manifest](https://aicharts.io/api/benchmarks) lists the dates, sources, units, and coverage of three static explorer snapshots matched to catalog models. See [third-party notices](./THIRD_PARTY_NOTICES.md) for source credits and license text.

- **Argo-Bench.** Gabriel Tomitsuka et al. (2026). Mean task score, model API spend and output tokens per task from TextQL's November 19 snapshot of the v1.4.2 leaderboard. [Leaderboard](https://argo-bench.com/#leaderboard), [paper](https://arxiv.org/abs/2610.02122).
- **Roboflow Visual Reasoning.** Judged accuracy and average output tokens from Roboflow's visual reasoning results. Roboflow estimates cost from measured token use and its published API prices. [Leaderboard](https://playground.roboflow.com/evals/visual-reasoning), [pinned summary](https://github.com/roboflow/vlm-exam/blob/7955957ea07ff79616203badd53d851d119f72d9/web/benchmark_summary.json).
- **IronBee Code Review.** F₂ and output tokens from the full three-repeat report on Martian's Code Review Bench. Costs use uncached API rates. [Benchmark report](https://ironbee.ai/blog/the-honest-raw-llm-code-review-benchmark), [pinned results](https://github.com/ironbee-ai/code-review-benchmarks/blob/d7300e86b568dad527f501f50510ab5bdbff3bb5/reports/full-r123/configs.csv).

- **GameBench 2.** The public release supplies the score and cost for each setting. aicharts matches models and normalizes effort labels. The cost includes repair attempts. Each setting must have complete costs and scored results for all eight games. The API cites the exact DuelLab release used.
- **Terminal-Bench.** The release catalog selects a submission by benchmark version, lab agent, and submission date. The [4.1 board](https://www.tbench.ai/?version=4.1) can [regrade](https://www.tbench.ai/news/terminal-bench-4-1) earlier attempts. Match the agent, version, effort, model, and workload before applying that grade. Preserve the submission and duration. Each reviewed setup has five attempts on each of 66 tasks. Errors count as misses. When visible trials disagree with the board score, retain the official score and withhold the task grid. The board total divided by 330 gives the mean per attempt (the API keeps the field name `costPerTaskUsd`). Check `costStatus` and `pricedTrials` before using this mean. Conflicting bills produce a null cost.
- **Epoch AI scores.** The export provides scores and standard errors. Fallback reruns and Pro modes are left out.
- **Prices.** Each price is the lab's own list price, off-peak where the lab charges more at peak hours, and for short inputs where long ones cost more. When neither LiteLLM nor models.dev has the lab's price, it is read by hand from the lab's page. A build the lab has retired keeps its last published price. OpenRouter's price belongs to the host it lists first, so it fills in only when no lab price is known. A price that no list confirms any more stays, with the last recorded day it was confirmed. The pages and the API's `source`, `sourceUrl` and `asOf` say which case applies.
- **Open weights.** A model is marked open when OpenRouter or models.dev says so. The lab's own page decides where neither list has it right. Once neither list says either way, the flag stays.
- **Attribution.** Epoch AI, ‘Capabilities & benchmarking’. Published online at epoch.ai. Retrieved from ‘https://epoch.ai/benchmarks’ [online resource]. Terminal-Bench leaderboard submissions, harbor-framework/terminal-bench. LiteLLM model_prices_and_context_window.json, Copyright (c) 2023 Berri AI. models.dev open model database. OpenRouter public model catalog API. Every copy of `/api/releases` carries these in its `sources` list with each license; keep them when you reuse the data.

## Review a data update

With [Vapor](https://github.com/vaportown/vapor) and [Vapor UI](https://github.com/vaportown/vapor-ui) checked out beside aicharts, run `bun run models:sync`. This compares the reviewed Git objects with the OpenCode recommendations, mark, license, and status colors in this checkout. Use `--vapor DIR` and `--ui DIR` for other checkout paths. The website builds offline from the copies in this repository.

To update a pin, compare the released suggestions against `fixtures/opencode-models.json` in Vapor. Verify the release tag and channel. Review any new route, tag, digest, and setup requirement. Update the Git object IDs and SHA-256 values in `scripts/sync-vapor.ts`, run `bun run models:sync --write`, and check the mappings in `lib/coding-models.ts`. The setup list tracks the reviewed release channel, while `models:audit` checks both stable and prerelease releases.

```sh
bun run models:audit
bun scripts/refresh-data.ts --audit
```

The first command compares the stable and prerelease versions of [Vapor](https://github.com/vaportown/vapor/releases), OpenRouter routes, and Ollama manifests with reviewed revisions. It reads public metadata only. An older release can lack an export. The command exits with 1 for a change to review and 2 for incomplete observations. The models.dev counts describe candidates with text, tool calls, at least 16,384 context tokens, and a link to weights. Only reviewed builds appear in the chooser. Check the installed build in Vapor before starting a session.

The second command checks coverage without writing. A new listing needs a recognized lab, a dated OpenRouter release, a matching models.dev route and model, agreement on context and open weights, and positive input and output prices. The listing window starts December 1, 2026, with older reviewed OpenCode suggestions included. A missing listing keeps its last price and becomes unconfirmed. A conflicting identity requires review. A model can join the benchmark catalog at the same URL when the lab, name, and release date match.

Only the benchmark catalog creates comparison pages. The model index, RSS feed, sitemap, and `llms.txt` all use the same page identifiers. The additional Terminal-Bench links in `lib/model-index.ts` use reviewed pairs of dated routes and models.dev identifiers. Check the agent, effort, grade, and trial count before adding a link. A null result means there is no match. A score of zero means no trials passed.

A scheduled refresh checks the sources five times a day. When the data changed, it runs the same checks as CI before it merges. It then asks CI to test the merge commit, even if `main` has already moved on. The API reports the last recorded source check, the last change, and the Terminal-Bench review date separately. An unchanged check leaves release dates intact. Use `--record-check` to record a completed source check.

The refresh tries a download again after a rate limit, a server error or a dropped connection, up to five times and for two minutes in all. If a source stays down, the refresh fails and writes nothing.

`bun scripts/refresh-data.ts --audit` lists `uncheckedPrices`, the prices that no list confirms. Read each one again on the page it names, or on the lab's pricing page, then put the price and the day in `LAB_PRICES`. When a lab retires a build, move its last price to `RETIRED_PRICES`. It is final there: no list overrides it, and the audit leaves it out.

For a saved source export, first prepare a draft outside the checkout. The directory contains `tb/*.json` from the pinned submissions, `epoch/benchmark_data.zip`, `litellm/prices.json`, `models-dev/api.json`, `openrouter/models.json`, and `gamebench/reasoning-variants.json`. Include `models-dev/catalog.json` for listings. Replaying an older export without this file preserves the published listings. The following example uses the December 20 export.

```bash
bun run --silent data:refresh --from-raw "$EXPORT" --candidate > "$EXPORT/candidate.json"
python3 scripts/review-board.py "$EXPORT" "$EXPORT/candidate.json" 2026-12-20 > "$EXPORT/review.json"
```

The second command expects these public inputs alongside the submissions.

- `tb-current` holds the 40-character Git revision. `tb41.json` contains the displayed 4.1 entries with metadata, trial counts, and metrics.
- `boardmarks.json` stores the rendered leaderboard's task rows as `[label, x, y, taskUrl]` and marks as `[x, y, trialId, fillClass]` in `rows` and `marks`. The trial IDs connect regrades to the original task names. A changed layout or unknown mark requires review.
- `trial/tab-<release-slug>.json` contains the 330 public trial table rows for that setup. Retain `id`, `trial`, `model`, `reward`, and `cost` as displayed. No prompts, solutions, or transcripts are needed.

Inspect the candidate before adopting a new dated snapshot. Verify board totals, mark meanings, source terms, exclusions, and pass@1 through pass@5. Keep the December 20 study and its API pinned to their original snapshot. The publication check rejects an unreviewed setup or a changed submission. It validates the whole file before replacing the prior dataset.

## Reference

- `bun run data:refresh`: fetch the sources and write `data/releases.json` when a release, score or price changed. `--from-raw <dir>` reads saved copies instead, and `--force` writes regardless.
- `bun run data:check`: validate `data/releases.json`: schema, ordering, supersession and source records.
- `bun run check`: `data:check`, the TypeScript typecheck, the unit tests and a production build.
- `bun run check:journal:browser`: serve the production build and check the guide, changelog filters, model, comparison, agent and API pages, the API's CORS header, redirects and the site footer in Chromium at phone and desktop widths and with JavaScript off.

The release pages use `data/releases.json` at build time. The additional explorer snapshots are checked into `data/`. Pairs and successors come from `lib/catalog.ts`, and page copy comes from `lib/copy.ts`. Old effort paths lead to the setting comparison (`next.config.ts`).

## Related tools

- [Cached editor turn example](https://aicharts.io/compare/gemini-4-hydrogen-vs-gpt-6-luna#editor-turn) shows how much the same cached prompt and response would cost at two models’ API rates.
- [Vapor Trail](https://github.com/vaportown/vapor-trail): local SQLite token and cache-tier cost ledger for Claude Code, Codex, and Antigravity sessions.
- [Subscription benchmarks](https://aicharts.io/subscriptions) compare measured usage allowances for Claude Code, Codex, and Antigravity.

## License

The code uses the [MIT license](./LICENSE). Data follows the source terms and [third-party notices](./THIRD_PARTY_NOTICES.md).

Read [Introducing aicharts](https://aicharts.io/blog/introducing-aicharts) to read the chart with a worked example. The [changelog](https://aicharts.io/changelog) covers updates to the explorer, website and API.
