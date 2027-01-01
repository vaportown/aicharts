import { agentDescription, agentPairs, harnessGroups } from "@/lib/agents";
import { bestEpoch, catalog, isComparable, SITE_URL } from "@/lib/catalog";
import { board, boardPath } from "@/lib/board";
import { expanded } from "@/lib/study";
import { groups } from "@/lib/study-pairs";
import { studyPath } from "@/lib/scenario";
import { bestCursor, effortName } from "@/lib/measures";
import { agentLabel } from "@/lib/copy";
import { formatScore, formatUsd } from "@/lib/format";
import { builds, diskGiB, localPath, reviewed, vapor } from "@/lib/coding-models";
import { modelIndex, models } from "@/lib/model-index";

export const dynamic = "force-static";

export function GET() {
  const model = (slug: string) => `${SITE_URL}/models/${slug}`;
  const pct = (value: number) => formatScore(value, "%");
  const comparable = catalog.pairs.filter(isComparable);
  const { original: study, all } = groups;
  const lines = [
    "# aicharts",
    "",
    "> AI model benchmarks for Anthropic, OpenAI, Google, DeepSeek, Moonshot (Kimi), Z.ai (GLM), Qwen, and xAI. The explorer opens on CursorBench reasoning effort curves. Made by Vapor (https://vapor.town).",
    "",
    "CursorBench tests coding agents on real multi-file IDE sessions across reasoning settings, plotting pass rate against mean API cost or output tokens per task. Settings come from Cursor and the Epoch AI archive.",
    "",
    "The benchmark picker also includes Argo-Bench, GameBench 2, Terminal-Bench, Roboflow Visual Reasoning, IronBee Code Review, MirrorCode, GPQA Diamond and FrontierMath Tiers 1–3.",
    "",
    "## Choosing a setup",
    "",
    `- [Retry or switch?](${SITE_URL}${studyPath}) On December 20, 2026, we compared 12 setups across 66 Terminal-Bench 4.1 tasks with five attempts each. In ${study.positive} of ${study.unequal} pairs with unequal scores, the lower scorer passed more often on the higher scorer’s misses than another attempt by the higher scorer. Across ${expanded.length} eligible setups, this held in ${all.positive} of ${all.unequal} pairs. These are pairings of prior trials. None received the failed attempt. Live recovery is unmeasured.`,
    `- [Task counts](${SITE_URL}${boardPath}/counts.csv), [pair counts](${SITE_URL}${boardPath}/pairs.csv), and [reviewed score records](${SITE_URL}${boardPath}). Prices are means per benchmark attempt. Check coverage before drawing cost conclusions.`,
    `- [Reasoning effort](${SITE_URL}/effort) compares adjacent measured settings within the same model and benchmark.`,
    `- [Calculators](${SITE_URL}/calculator) separates retries, reasoning effort, and the cost of a cached editor turn.`,
    "",
    "## Local coding models",
    "",
    `- [Compare local OpenCode setups](${SITE_URL}${localPath}) in Vapor ${vapor.version} ${vapor.channel}. Estimates assume an empty cache. Publisher scores measure separate setups.${modelIndex.vapor.localOpenCodeRuns.length === 0 ? " No local OpenCode scores recorded." : ""}`,
    ...builds.map(b => `- [${b.title}](${b.registry}) · ${b.ramLabel}, ${diskGiB(b)} GiB free, ${reviewed(b) ? "edits with review on recognized builds" : "read and search"}.`),
    "",
    "## Model releases and updates",
    "",
    `- [Release pages](${modelIndex.url}), [RSS updates](${modelIndex.feed}), and [model index (JSON)](${SITE_URL}/api/models) include hosted prices before benchmark results arrive. A missing result has no score.`,
    ...models.filter(m => m.kind === "listing" && m.status === "listed").map(m => {
      const run = m.terminalBench;
      return `- [${m.name}](${m.url}) ${m.summary} ${run ? `${run.successes}/${run.trials} on [Terminal-Bench ${run.version}](${run.source}) with ${run.agent}.` : "No reviewed Terminal-Bench result."}`;
    }),
    "",
    "## Models",
    "",
    ...catalog.current.map((r) => {
      const run = r.terminalBench;
      const mirror = bestEpoch(r, "mirrorCode");
      const parts: string[] = [];
      if (run) {
        parts.push(
          `${pct(run.accuracy)} (${run.successes}/${run.trials}) on Terminal-Bench ${run.version} in ${agentLabel(run)}${run.costPerTaskUsd !== null ? ` at ${formatUsd(run.costPerTaskUsd)} per attempt (board mean, ${run.pricedTrials}/${run.trials} prices visible)` : ", no verified cost"}`,
        );
      }
      const cursor = bestCursor(r);
      if (!run && cursor) parts.push(`${pct(cursor.score)} on CursorBench at ${formatUsd(cursor.costPerTaskUsd)} per task (${effortName(cursor.effort)})`);
      const gpqa = bestEpoch(r, "gpqaDiamond");
      if (!run && gpqa) parts.push(`${pct(gpqa.score)} on GPQA Diamond (Epoch AI)`);
      if (mirror) parts.push(`${pct(mirror.score)} on MirrorCode (Epoch AI)`);
      return `- [${r.name}](${model(r.slug)}): ${parts.length > 0 ? parts.join("; ") : "no reviewed Terminal-Bench, MirrorCode, or GPQA result here"}.`;
    }),
    "",
    "## Comparisons",
    "",
    `- [All comparisons](${SITE_URL}/compare): ${comparable.length} head-to-head pages.`,
    ...comparable
      .filter((p) => p.current)
      .map((p) => `- [${p.first.name} vs ${p.second.name}](${SITE_URL}/compare/${p.slug})`),
    "",
    "## Coding agents",
    "",
    `- [Terminal-Bench leaderboard](${SITE_URL}/benchmarks/terminal-bench) covers ${board.entries.length} setups under grade ${board.version} including the all-setups view. Each row links to its official entry.`,
    "",
    `- [Best AI coding agent](${SITE_URL}/agents): ${agentDescription(harnessGroups())}`,
    ...agentPairs().map(
      (p) =>
        `- [${p.first.name} vs ${p.second.name}](${SITE_URL}/agents/${p.slug}): ${agentDescription(harnessGroups([p.first.id, p.second.id]))}`,
    ),
    "",
    "## Data",
    "",
    `- [AI coding subscription benchmarks](${SITE_URL}/subscriptions): live weekly allowance measurements for Claude Code (Max/Ultra), Codex (ChatGPT Pro), and Antigravity (Google AI Ultra) compared against SemiAnalysis estimates, with [Claude](${SITE_URL}/subscriptions/claude), [Codex](${SITE_URL}/subscriptions/codex), and [Antigravity](${SITE_URL}/subscriptions/antigravity) deep dives.`,
    `- [Subscription benchmarks (JSON)](${SITE_URL}/api/subscriptions): anonymous per-harness weekly windows, weekly provider totals, SemiAnalysis benchmarks, and December 2026 field study aggregates.`,
    `- [Benchmark manifest](${SITE_URL}/api/benchmarks) lists the source, snapshot date, units, and scope of explorer extracts.`,
    `- [Release dataset (JSON)](${SITE_URL}/api/releases) contains the schema v2 catalog with CursorBench and GameBench 2 settings, Terminal-Bench runs, Epoch AI scores and API prices. The sources list gives dataset licenses and credits. A CursorBench setting with sourceUrl links to Cursor directly, outside the Epoch AI archive. Argo-Bench, Roboflow and IronBee are explorer snapshots outside the release API.`,
    `- [API documentation](${SITE_URL}/api): the dataset's fields, examples in the shell and JavaScript, caching and licenses. Free, no key, callable from any website.`,
    "",
    "## Optional",
    "",
    `- [Superseded models](${SITE_URL}/models#superseded)`,
    `- [Blog](${SITE_URL}/blog)`,
    `- [Changelog](${SITE_URL}/changelog)`,
    "",
  ];
  return new Response(lines.join("\n"), {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
