import { agentDescription, agentPairs, harnessGroups } from "@/lib/agents";
import { bestEpoch, catalog, isComparable, SITE_URL } from "@/lib/catalog";
import { board, boardPath } from "@/lib/board";
import { expanded } from "@/lib/study";
import { groups } from "@/lib/study-pairs";
import { studyPath } from "@/lib/scenario";
import { agentLabel } from "@/lib/copy";
import { formatScore, formatUsd } from "@/lib/format";

export const dynamic = "force-static";

export function GET() {
  const model = (slug: string) => `${SITE_URL}/models/${slug}`;
  const pct = (value: number) => formatScore(value, "%");
  const comparable = catalog.pairs.filter(isComparable);
  const { original: study, all } = groups;
  const lines = [
    "# aicharts",
    "",
    "> AI model benchmarks for OpenAI, Anthropic and Google. The explorer opens on Argo-Bench reasoning effort curves. Made by Vapor (https://vapor.town).",
    "",
    "Argo-Bench covers 210 enterprise tasks. The explorer includes 60 settings from 16 models and plots score out of 100 against mean model API cost or output tokens per task. Each dot is a tested setting and curves connect settings of the same model.",
    "",
    "The benchmark picker includes Roboflow Visual Reasoning with judged accuracy and estimated cost or output tokens per sample, and IronBee Code Review with F₂ score and estimated uncached cost or output tokens per pull request. It also includes GameBench 2, Terminal-Bench, MirrorCode, GPQA Diamond and FrontierMath Tiers 1–3.",
    "",
    "## Choosing a setup",
    "",
    `- [Retry or switch?](${SITE_URL}${studyPath}) On December 20, 2026, we compared 12 setups across 66 Terminal-Bench 4.1 tasks with five attempts each. In ${study.positive} of ${study.unequal} pairs with unequal scores, the lower scorer passed more often on the higher scorer’s misses than another attempt by the higher scorer. Across ${expanded.length} eligible setups, this held in ${all.positive} of ${all.unequal} pairs. These are pairings of prior trials. None received the failed attempt. Live recovery is unmeasured.`,
    `- [Task counts](${SITE_URL}${boardPath}/counts.csv), [pair counts](${SITE_URL}${boardPath}/pairs.csv), and [reviewed score records](${SITE_URL}${boardPath}). Prices are means per benchmark attempt. Check coverage before drawing cost conclusions.`,
    `- [Reasoning effort](${SITE_URL}/effort) compares adjacent measured settings within the same model and benchmark.`,
    `- [Calculators](${SITE_URL}/calculator) separates retries, reasoning effort, and monthly session costs.`,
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
    "- [Vapor coding model rates and subscriptions](https://vapor.town/models): API token prices, prompt-caching costs, and subscription tier comparisons for Claude Code, Codex, and Antigravity.",
    "- [AI agent cost calculator](https://vapor.town/tools/agent-cost-calculator): price coding-agent sessions across prompt-cache tiers and subscription plans.",
    ...agentPairs().map(
      (p) =>
        `- [${p.first.name} vs ${p.second.name}](${SITE_URL}/agents/${p.slug}): ${agentDescription(harnessGroups([p.first.id, p.second.id]))}`,
    ),
    "",
    "## Data",
    "",
    `- [Local AI benchmarks](${SITE_URL}/local): device speed and memory explorer, model quality by workload and evaluation.`,
    `- [Apple M4 Pro LLM benchmarks](${SITE_URL}/local/devices/apple-silicon-macs/apple-m4-pro): published prompt and generation speeds with model, runtime and hardware settings.`,
    `- [Mobile AI benchmarks](${SITE_URL}/local/mobile): studies of on-device transcription, summaries, translation, image generation and replies.`,
    `- [Local measurements (JSON)](${SITE_URL}/api/local): device measurements, models, metrics, scores and evaluation sources.`,
    `- [Benchmark manifest](${SITE_URL}/api/benchmarks) lists the source, snapshot date, units, and scope of explorer extracts.`,
    `- [Release dataset (JSON)](${SITE_URL}/api/releases) contains the schema v2 catalog with GameBench 2 settings, Terminal-Bench runs, Epoch AI scores and API prices, plus each source's license and attribution. Argo-Bench, Roboflow and IronBee are explorer snapshots outside the release API.`,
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
