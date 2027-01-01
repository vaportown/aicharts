export const PROVIDER_IDS = [
  "anthropic",
  "openai",
  "google",
  "deepseek",
  "moonshot",
  "zai",
  "qwen",
  "xai",
] as const;

export type ProviderId = (typeof PROVIDER_IDS)[number];

export const PROVIDER_ORDER: Readonly<Record<ProviderId, number>> = {
  google: 0,
  openai: 1,
  anthropic: 2,
  deepseek: 3,
  moonshot: 4,
  zai: 5,
  qwen: 6,
  xai: 7,
};

export type BudgetAxis = "cost" | "tokens";

export type ContextMode = "release" | "live";

export type EffortSlug = "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

export type SnapshotBenchmarkId = "argo-bench" | "roboflow" | "ironbee";
export type CurveEffort = EffortSlug | "default";

/** One published setting on a benchmark's fixed set of tasks. */
export type BenchmarkEffortRun = Readonly<{
  effort: CurveEffort;
  score: number;
  costUsd: number;
  outputTokens: number | null;
}>;

export type BenchmarkSnapshot = Readonly<{
  snapshotDate: string;
  sourceUrl: string;
  runs: Readonly<Partial<Record<string, readonly BenchmarkEffortRun[]>>>;
}>;

/** One costed reasoning setting on CursorBench. */
export type CursorBenchRun = Readonly<{
  /** Direct publication when the archive has not yet recorded this setting. */
  sourceUrl?: string;
  effort: EffortSlug;
  /** Pass rate, 0–100. */
  score: number;
  /** Mean API cost per task in US dollars. */
  costPerTaskUsd: number;
  /** Mean output tokens per task. */
  tokensPerTask: number;
  /** Mean agent steps per task. */
  stepsPerTask: number | null;
}>;

/** One costed reasoning setting on DuelLab's GameBench 2 leaderboard. */
export type GameBenchRun = Readonly<{
  effort: EffortSlug;
  /** Relative game-playing strength of generated programs, 0–100. */
  score: number;
  /** DuelLab's mean API cost to generate a player program for one game. */
  costPerProgramUsd: number;
  costBasis: string;
}>;

/**
 * One run on the official Terminal-Bench leaderboard: a coding agent driving
 * the model through every task, five trials (attempts) per task.
 */
export type TerminalBenchRun = Readonly<{
  /** Dataset version the trials were graded on, such as "4.1". 4.1 changed the checks on every task. */
  version: string;
  /** The agent as Terminal-Bench names it, such as "Claude Code" or "Codex". */
  agent: string;
  agentVersion: string | null;
  agentUrl: string | null;
  effort: EffortSlug | null;
  /** Percent of trials passed. */
  accuracy: number;
  /** Half width of the 95% confidence interval, in points. */
  ci95: number | null;
  trials: number;
  successes: number;
  /** Board mean per attempt. Null for missing or conflicting totals. */
  costPerTaskUsd: number | null;
  /** Tokens per trial: everything, and the output alone. */
  tokensPerTask: Readonly<{ total: number; output: number }>;
  /** Average wall-clock minutes per trial; null when unknown. */
  minutesPerTask: number | null;
  /** The submission file on GitHub. See gradeUrl for the published verdict. */
  sourceUrl: string;
  gradeUrl?: string | null;
  reviewedOn?: string | null;
  originalVersion?: string;
  originalSuccesses?: number;
  pricedTrials?: number;
  reportedCostUsd?: number | null;
  visibleCostUsd?: number;
  costStatus?: "complete" | "partial" | "conflict" | "absent" | "unreviewed";
  tableSuccesses?: number | null;
}>;

export type EpochBenchmarkId = "mirrorCode" | "gpqaDiamond" | "frontierMath";

/** One Epoch AI benchmark result for a model at one reasoning setting. */
export type EpochScore = Readonly<{
  benchmark: EpochBenchmarkId;
  /** Null when Epoch ran the model at its default setting or did not record one. */
  effort: EffortSlug | null;
  /** Percent, 0–100. */
  score: number;
  /** Standard error, in points. */
  stderr: number | null;
  /** The day Epoch started the run. */
  runOn: string | null;
}>;

/** US dollars per million tokens. */
export type TokenPrices = Readonly<{
  inputPer1M: number;
  outputPer1M: number;
  cachedInputPer1M: number | null;
}>;

/** One of the dataset's sources, or "lab" for a price read by hand on the lab's own page. */
export type PriceSource = "litellm" | "models-dev" | "openrouter" | "lab";

/**
 * The lab's own list price. Only `openrouter` marks another company's: the
 * price of the host OpenRouter lists first, for a model with no lab price.
 */
export type ModelPricing = TokenPrices &
  Readonly<{
    maxInputTokens: number | null;
    /** What the lab charges at its peak hours, which makes the prices above off-peak; null when it has one price. */
    peak: TokenPrices | null;
    /** A temporary rate during a model beta. */
    promotional?: boolean;
    source: PriceSource;
    /** The page a "lab" price was read from. The dataset's sources link the lists. */
    sourceUrl: string | null;
    /** The last recorded day the price was confirmed; null while every refresh confirms it. */
    asOf: string | null;
  }>;

export type ModelRelease = Readonly<{
  slug: string;
  name: string;
  provider: ProviderId;
  releaseDate: string;
  modifiedOn?: string;
  /** Last change to facts on the model page. */
  pageModifiedOn?: string;
  /** Earlier date for comparisons that omit coding curves and cached input rates. */
  comparisonModifiedOn?: string;
  /** When a newer cached rate also appears on a comparison with an editor turn. */
  editorTurnModifiedOn?: string;
  deprecated: boolean;
  supersededOn: string | null;
  /** True when the lab publishes downloadable weights. */
  openWeight?: boolean;
  /** The lab's launch post or model page; null when no source links one. */
  announcementUrl: string | null;
  /** List API prices; null when no source has one. */
  pricing: ModelPricing | null;
  /** The model's Terminal-Bench run; null when it has none on the leaderboard. */
  terminalBench: TerminalBenchRun | null;
  epoch: readonly EpochScore[];
  /** Published reasoning settings with scores and costs for all eight games. */
  gameBench?: readonly GameBenchRun[];
  /** Published CursorBench coding sessions with scores, costs, and output tokens. */
  cursorBench?: readonly CursorBenchRun[];
  /** Additional snapshots used by the home explorer. */
  benchmarkRuns?: Readonly<Partial<Record<SnapshotBenchmarkId, readonly BenchmarkEffortRun[]>>>;
}>;

export type DataSourceId =
  | "terminal-bench"
  | "epoch-ai"
  | "litellm"
  | "gamebench-2"
  | "openrouter"
  | "models-dev";

export type DataSource = Readonly<{
  id: DataSourceId;
  name: string;
  url: string;
  license: string;
  licenseUrl: string;
  attribution: string;
  covers: string;
}>;

export type ReleaseDataset = Readonly<{
  schemaVersion: 2;
  updatedAt: string;
  checkedAt?: string;
  snapshotDate: string;
  sources: readonly DataSource[];
  releases: readonly ModelRelease[];
}>;

export const CURSOR_BENCH = {
  label: "CursorBench",
  url: "https://cursor.com/cursorbench",
  epochUrl: "https://epoch.ai/benchmarks",
  description:
    "Cursor tests coding agents on real multi-file IDE sessions across reasoning settings, reporting pass rate, API cost, and output tokens per task.",
} as const;

export const GAME_BENCH = {
  label: "GameBench 2",
  tasks: 8,
  methodologyUrl: "https://benchmarks.duellab.org/methodology",
  releasesUrl: "https://benchmarks.duellab.org/releases/",
  description:
    "Models write programs for eight strategy games. DuelLab scores the programs on a 0–100 scale against a shared field of opponents.",
} as const;

export const TERMINAL_BENCH = {
  label: "Terminal-Bench",
  /** Tasks in the full dataset; 4.1 added and removed none. */
  tasks: 66,
  url: "https://www.tbench.ai/?version=4.1",
  repoUrl: "https://github.com/harbor-framework/terminal-bench",
  releaseNotesUrl: "https://www.tbench.ai/news/terminal-bench-4-1",
  description:
    "Hard, realistic tasks done in a terminal, from building software to science and data work. Each run is a coding agent driving the model, five attempts per task.",
} as const;

export type EpochBenchmarkMeta = Readonly<{
  id: EpochBenchmarkId;
  label: string;
  description: string;
  url: string;
}>;

export const EPOCH_BENCHMARKS: readonly EpochBenchmarkMeta[] = [
  {
    id: "mirrorCode",
    label: "MirrorCode",
    description:
      "A long-horizon coding benchmark. Models reimplement entire programs end-to-end, without access to the original source code.",
    url: "https://epoch.ai/benchmarks/mirrorcode",
  },
  {
    id: "gpqaDiamond",
    label: "GPQA Diamond",
    description:
      "A challenging multiple-choice question set in biology, chemistry, and physics, authored by PhD-level experts.",
    url: "https://epoch.ai/benchmarks/gpqa-diamond",
  },
  {
    id: "frontierMath",
    label: "FrontierMath Tiers 1–3",
    description:
      "Unpublished math problems written by expert mathematicians: Tiers 1 to 3 of FrontierMath, a set Epoch keeps private.",
    url: "https://epoch.ai/benchmarks/frontiermath-tiers-1-3-v2",
  },
];

export const EPOCH_BENCHMARKS_URL = "https://epoch.ai/benchmarks";

export const PROVIDERS: Readonly<
  Record<
    ProviderId,
    Readonly<{
      id: ProviderId;
      name: string;
      shortName: string;
      harness: string;
      url: string;
    }>
  >
> = {
  anthropic: {
    id: "anthropic",
    name: "Anthropic",
    shortName: "Anthropic",
    harness: "Claude Code",
    url: "https://www.anthropic.com",
  },
  openai: {
    id: "openai",
    name: "OpenAI",
    shortName: "OpenAI",
    harness: "Codex",
    url: "https://openai.com",
  },
  google: {
    id: "google",
    name: "Google",
    shortName: "Google",
    harness: "Antigravity CLI",
    url: "https://deepmind.google",
  },
  deepseek: {
    id: "deepseek",
    name: "DeepSeek",
    shortName: "DeepSeek",
    harness: "OpenCode",
    url: "https://www.deepseek.com",
  },
  moonshot: {
    id: "moonshot",
    name: "Moonshot AI",
    shortName: "Kimi",
    harness: "OpenCode",
    url: "https://www.moonshot.ai",
  },
  zai: {
    id: "zai",
    name: "Z.ai",
    shortName: "GLM",
    harness: "OpenCode",
    url: "https://z.ai",
  },
  xai: {
    id: "xai",
    name: "xAI",
    shortName: "Grok",
    harness: "Grok Build",
    url: "https://docs.grok.com/build",
  },
  qwen: {
    id: "qwen",
    name: "Qwen",
    shortName: "Qwen",
    harness: "OpenCode",
    url: "https://qwenlm.github.io",
  },
};
