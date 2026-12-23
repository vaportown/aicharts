import { BENCHMARK_CHOICES, CHART_BENCHMARKS, type BenchmarkId, type ChartBenchmark } from "./benchmarks";
import { bestEpoch } from "./measures";
import { benchmarkEfforts } from "./pareto";
import { PROVIDER_IDS, type BudgetAxis, type ContextMode, type CurveEffort, type ModelRelease, type ProviderId, type ReleaseDataset } from "./types";

export type FeedView = "lineup" | "releases";
export const VIEW_CONTEXT: Readonly<Record<FeedView, ContextMode>> = { lineup: "live", releases: "release" };
export const DEFAULT_BENCHMARK = "cursor-bench";
export const isChartBenchmark = (id: BenchmarkId): id is ChartBenchmark => Object.hasOwn(CHART_BENCHMARKS, id);

export function benchmarkScore(release: ModelRelease, benchmark: BenchmarkId): number | null {
  if (benchmark === "terminal-bench") return release.terminalBench?.accuracy ?? null;
  if (isChartBenchmark(benchmark)) {
    const runs = benchmarkEfforts(release, benchmark);
    return runs.length ? Math.max(...runs.map((run) => run.score)) : null;
  }
  return bestEpoch(release, benchmark)?.score ?? null;
}

export function openingRelease(releases: readonly ModelRelease[], benchmark: BenchmarkId): ModelRelease {
  return releases.find((r) =>
    benchmark === "terminal-bench" ? r.terminalBench?.costPerTaskUsd != null : benchmarkScore(r, benchmark) !== null,
  ) ?? releases[0]!;
}

export type LabFilter = ProviderId | "open" | "all";

export function matchesLabFilter(release: ModelRelease, filter: LabFilter): boolean {
  if (filter === "all") return true;
  if (filter === "open") return release.openWeight === true;
  return release.provider === filter;
}

export type ExplorerState = Readonly<{
  benchmark: BenchmarkId;
  selectedSlug: string;
  axis: BudgetAxis;
  view: FeedView;
  contextMode: ContextMode;
  activeEffort: CurveEffort | null;
  providerFilter: LabFilter;
}>;

export function readExplorer(params: URLSearchParams, dataset: ReleaseDataset) {
  const warnings: string[] = [];
  const read = (key: string) => {
    if (params.getAll(key).length > 1) {
      warnings.push(`Duplicate ${key} ignored.`);
      return null;
    }
    return params.get(key);
  };
  const releases = dataset.releases;
  const lab = read("lab");
  const providerFilter: LabFilter =
    lab === "open"
      ? "open"
      : lab && (PROVIDER_IDS as readonly string[]).includes(lab)
        ? (lab as ProviderId)
        : "all";
  if (lab && lab !== providerFilter) warnings.push("Lab unavailable. Showing all labs.");
  const possible = releases.filter((r) => matchesLabFilter(r, providerFilter));
  const slug = read("release");
  const explicit = possible.find((r) => r.slug === slug);
  if (slug && !explicit) warnings.push("Requested release unavailable in this selection. Showing a matching release.");
  const axisParam = read("axis");
  const bench = read("bench");
  const legacy = read("metric") === "terminalBench4" || axisParam === "tokens";
  const known = BENCHMARK_CHOICES.find((o) => o.id === bench &&
    (o.id !== "game-bench" || dataset.sources.some((s) => s.id === "gamebench-2")) &&
    (o.id !== "cursor-bench" || dataset.releases.some((r) => r.cursorBench?.length)))?.id;
  const benchmark = known ?? (legacy ? "terminal-bench" : DEFAULT_BENCHMARK);
  if (bench && !known) warnings.push("Benchmark unavailable. Showing the selected chart instead.");
  const release = explicit ?? openingRelease(possible.length ? possible : releases, benchmark);
  const setting = read("effort");
  const activeEffort = isChartBenchmark(benchmark) && benchmark !== "terminal-bench"
    ? benchmarkEfforts(release, benchmark).find((r) => r.effort === setting)?.effort ?? null : null;
  if (setting && !activeEffort) warnings.push("Requested effort was not tested here. See the available settings.");
  const viewParam = read("view");
  const view = viewParam === "releases" ? "releases" : "lineup";
  const ctx = read("ctx");
  const contextMode = ctx === "release" || ctx === "live" ? ctx : VIEW_CONTEXT[view];
  const axis = axisParam === "tokens" && isChartBenchmark(benchmark) && CHART_BENCHMARKS[benchmark].tokens ? "tokens" : "cost";
  if ((viewParam && view !== viewParam) || (ctx && ctx !== contextMode) || (axisParam && axisParam !== axis)) {
    warnings.push("Unavailable chart controls were reset.");
  }
  const state: ExplorerState = { benchmark, selectedSlug: release.slug, axis, view, contextMode, activeEffort, providerFilter };
  return { state, warning: warnings.join(" ") };
}

export function explorerQuery(s: ExplorerState, opening: string) {
  const params = new URLSearchParams();
  if (s.selectedSlug !== opening || s.providerFilter !== "all" || s.activeEffort) params.set("release", s.selectedSlug);
  const tokens = isChartBenchmark(s.benchmark) && CHART_BENCHMARKS[s.benchmark].tokens && s.axis === "tokens";
  if (s.benchmark !== DEFAULT_BENCHMARK || tokens) params.set("bench", s.benchmark);
  if (tokens) params.set("axis", "tokens");
  if (s.activeEffort) params.set("effort", s.activeEffort);
  if (s.view !== "lineup") params.set("view", s.view);
  if (s.contextMode !== VIEW_CONTEXT[s.view]) params.set("ctx", s.contextMode);
  if (s.providerFilter !== "all") params.set("lab", s.providerFilter);
  return params.toString();
}

export type SearchValues = Record<string, string | string[] | undefined>;
export function queryParams(values: SearchValues) {
  const p = new URLSearchParams();
  for (const [key, v] of Object.entries(values)) {
    if (v !== undefined) for (const value of [v].flat()) p.append(key, value);
  }
  return p;
}
