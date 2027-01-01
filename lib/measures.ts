import { compatible } from "./evidence";
import { formatUsd } from "./format";
import {
  EPOCH_BENCHMARKS,
  type CurveEffort,
  type EffortSlug,
  type EpochBenchmarkId,
  type EpochScore,
  type ModelRelease,
} from "./types";

/*
 * Reading a release's measures. Nothing here imports the dataset, so client
 * components can use it.
 */

export const EFFORT_NAMES: Readonly<Record<EffortSlug, string>> = {
  none: "None",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "XHigh",
  max: "Max",
};

const EFFORT_LEVELS: readonly EffortSlug[] = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];

/** The setting's name; null is a run at the API's default setting. */
export function effortName(slug: CurveEffort | null): string {
  return slug && slug !== "default" ? EFFORT_NAMES[slug] : "Default";
}

/** Highest pass rate, breaking ties on the cost per task. */
export function bestCursor(release: ModelRelease) {
  return [...(release.cursorBench ?? [])].sort((a, b) => b.score - a.score || a.costPerTaskUsd - b.costPerTaskUsd)[0];
}

/** The best score a release has on an Epoch benchmark; ties go to the lower setting. */
export function bestEpoch(release: ModelRelease, benchmark: EpochBenchmarkId): EpochScore | null {
  let best: EpochScore | null = null;
  for (const score of release.epoch) {
    if (score.benchmark !== benchmark) continue;
    if (
      !best ||
      score.score > best.score ||
      (score.score === best.score && effortRank(score.effort) < effortRank(best.effort))
    ) {
      best = score;
    }
  }
  return best;
}

function effortRank(effort: EffortSlug | null): number {
  return effort === null ? -1 : EFFORT_LEVELS.indexOf(effort);
}

/** A release's Epoch scores on one benchmark, lowest setting first. */
export function epochScores(release: ModelRelease, benchmark: EpochBenchmarkId): EpochScore[] {
  return release.epoch
    .filter((s) => s.benchmark === benchmark)
    .sort((a, b) => effortRank(a.effort) - effortRank(b.effort));
}

/** The Epoch benchmarks a release has at least one score on, in the site's order. */
export function epochBenchmarksOf(release: ModelRelease): EpochBenchmarkId[] {
  return EPOCH_BENCHMARKS.map((b) => b.id).filter((id) => release.epoch.some((s) => s.benchmark === id));
}

/** True when a release has any benchmark result to show. */
export function hasResults(release: ModelRelease): boolean {
  return release.terminalBench !== null || release.epoch.length > 0;
}

/**
 * The GameBench 2 result a model page leads with when it has no others, as the
 * page words it. Model and comparison pages show no other GameBench 2 or
 * CursorBench results.
 */
export function leadGameBench(release: ModelRelease) {
  if (hasResults(release) || !release.gameBench?.length) return null;
  const top = [...release.gameBench].sort((a, b) => b.score - a.score || a.costPerProgramUsd - b.costPerProgramUsd)[0]!;
  return { score: top.score.toFixed(1), cost: formatUsd(top.costPerProgramUsd), effort: effortName(top.effort) };
}

/** These exact cells determine whether a model page has changed since the last refresh. */
export function codingSettings(r: ModelRelease) {
  return {
    cursor: (r.cursorBench ?? []).map(row => ({
      ...(row.sourceUrl && { sourceUrl: row.sourceUrl }),
      effort: effortName(row.effort), score: row.score.toFixed(1) + "%", cost: formatUsd(row.costPerTaskUsd),
      tokens: row.tokensPerTask.toLocaleString("en-US"), steps: row.stepsPerTask?.toLocaleString("en-US") ?? "—",
    })),
    game: (r.gameBench ?? []).map(row => ({
      effort: effortName(row.effort), score: row.score.toFixed(1), cost: formatUsd(row.costPerProgramUsd), basis: row.costBasis,
    })),
  };
}

/**
 * What two releases can be compared on: Terminal-Bench when both have a run,
 * and each Epoch benchmark both have a score on.
 */
export function sharedMeasures(a: ModelRelease, b: ModelRelease): string[] {
  const shared: string[] = [];
  if (a.terminalBench && b.terminalBench && compatible(a.terminalBench, b.terminalBench)) shared.push("terminal-bench");
  for (const id of epochBenchmarksOf(a)) {
    if (b.epoch.some((s) => s.benchmark === id)) shared.push(id);
  }
  return shared;
}
