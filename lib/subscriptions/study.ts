import type { ProviderId } from "../types";

export interface SemiAnalysisRow {
  readonly plan: string;
  readonly provider: ProviderId;
  readonly model: string;
  readonly modelLabel: string;
  readonly fee: number;
  readonly api: number;
}

/**
 * SemiAnalysis published monthly API-equivalent value estimates (December 3, 2026),
 * assuming full utilization of each subscription's measured limits.
 */
export const SEMIANALYSIS_BENCHMARKS: readonly SemiAnalysisRow[] = [
  { plan: "Claude Ultra", provider: "anthropic", model: "claude-opus-5-5", modelLabel: "Claude Opus 5.5", fee: 200, api: 11726 },
  { plan: "Claude Ultra", provider: "anthropic", model: "claude-fable-5-2", modelLabel: "Claude Fable 5.2", fee: 200, api: 2460 },
  { plan: "Google AI Ultra 20x", provider: "google", model: "gemini-4-neon", modelLabel: "Gemini 4 Neon", fee: 200, api: 10436 },
  { plan: "Google AI Ultra 20x", provider: "google", model: "gemini-4-carbon", modelLabel: "Gemini 4 Carbon", fee: 200, api: 3477 },
  { plan: "ChatGPT Pro 200", provider: "openai", model: "gpt-6.2-sol", modelLabel: "GPT-6.2 Sol", fee: 200, api: 4484 },
  { plan: "ChatGPT Pro 200", provider: "openai", model: "gpt-6.2-astra", modelLabel: "GPT-6.2 Astra", fee: 200, api: 3538 },
];

export const MODEL_LABELS: Readonly<Record<string, string>> = {
  "claude-opus-5-6": "Claude Opus 5.6",
  "claude-sonnet-5-6": "Claude Sonnet 5.6",
  "claude-opus-5-5": "Claude Opus 5.5",
  "claude-sonnet-5-5": "Claude Sonnet 5.5",
  "claude-haiku-5-5": "Claude Haiku 5.5",
  "claude-fable-5-2": "Claude Fable 5.2",
  "gpt-6.3-astra": "GPT-6.3 Astra",
  "gpt-6.2-astra": "GPT-6.2 Astra",
  "gpt-6.2-sol": "GPT-6.2 Sol",
  "gemini-4-neon": "Gemini 4 Neon",
  "gemini-4-carbon": "Gemini 4 Carbon",
  "gemini-4-hydrogen": "Gemini 4 Hydrogen",
  "gemini-4-argon": "Gemini 4 Argon",
  "codex-auto-review": "codex-auto-review",
};

export function subscriptionModelLabel(model: string): string {
  return MODEL_LABELS[model] ?? model;
}

/**
 * December 2026 field study aggregates across nine repositories (Nov 5 to Dec 13, 2026),
 * kept alongside the live per-harness weekly windows refreshed from Vapor Trail.
 */
export const subscriptionStudy = {
  asOf: "2026-12-13",
  rates: "https://github.com/vaportown/vapor-trail/blob/ab87c8680d4747eb1aa5c0a8e2b70d15999bb105/data/rates.json",
  scope:
    "Published aggregates from nine repositories, November 5 to December 13, 2026. About 1.90 million calls in the wider index.",
  units:
    "USD at standard text rates. Fees are monthly. Meter readings give the percentage used. Cache shares are percentages of input tokens read from cache.",
  projection:
    "Divide the API amount by the fraction of the weekly meter used. Multiply by 30/7 for a 30-day projection at full use. Divide by the fee for the multiple. Assume a constant workload, one meter, and no reset in the sample.",
  claude: {
    dates: "December 7 to 10",
    mixed: {
      label: "Ultra, Opus 5.5 and Fable 5.2",
      meter: "Overall weekly",
      start: 0,
      end: 100,
      apiUsd: 2076,
      feeUsd: 200,
      cachePct: 96.7,
      approximateFableApiPct: 15,
    },
    fable: {
      label: "Ultra, Fable 5.2 alone",
      meter: "Weekly Fable",
      start: 0,
      end: 100,
      apiUsd: 514,
      feeUsd: 200,
      cachePct: 97.4,
      overallEnd: 51,
    },
    pool: {
      includes: "The mixed Ultra above, a second Ultra, and one Max 5x. Each used a full weekly allowance.",
      apiUsd: 5309,
      feeUsd: 500,
    },
  },
  codex: {
    dates: "November 19 to December 13",
    completedWindows: 16,
    excluded: "Six windows lacked an exact subscription count.",
    range:
      "API amounts per subscription for a full weekly meter. Each endpoint of a range is an observation or a group average.",
    unpriced: "codex-auto-review, 10% to 17% of calls",
    cachePctRange: [99.1, 99.4] as const,
    priceTier:
      "Surcharges for requests above 272,000 input tokens accounted for 0% to 2.7% of API dollars in the later individual Pro 200 windows.",
    windows: [
      {
        plan: "Pro 200",
        dates: "before Nov 26",
        model: "GPT-6.2 Astra",
        feeUsd: 200,
        solo: 2,
        shared: [] as readonly { readonly date: string; readonly subscriptions: number }[],
        apiUsd: [2253, 2882] as readonly number[],
        cachePct: null as number | null,
      },
      {
        plan: "Pro 200",
        dates: "after Nov 26",
        model: "GPT-6.2 Astra",
        feeUsd: 200,
        solo: 3,
        shared: [{ date: "Dec 10", subscriptions: 3 }] as readonly { readonly date: string; readonly subscriptions: number }[],
        apiUsd: [1742, 2073] as readonly number[],
        cachePct: 99.2 as number | null,
      },
      {
        plan: "Pro Lite",
        dates: "Dec 6 to 11",
        model: "GPT-6.2 Astra",
        feeUsd: 100,
        solo: 3,
        shared: [] as readonly { readonly date: string; readonly subscriptions: number }[],
        apiUsd: [1418, 1822] as readonly number[],
        cachePct: 99.4 as number | null,
      },
      {
        plan: "Pro Lite",
        dates: "Dec 12",
        model: "GPT-6.3 Astra",
        feeUsd: 100,
        solo: 1,
        shared: [] as readonly { readonly date: string; readonly subscriptions: number }[],
        apiUsd: [1118] as readonly number[],
        cachePct: 99.2 as number | null,
      },
    ],
  },
  google: {
    plan: "Google AI Ultra",
    intervalModels: "Gemini 4 Neon and Carbon",
    scope:
      "Calls, API dollars, and cache share cover all Antigravity activity in the sample. The three intervals cover part of it.",
    dates: "November 15 to December 13",
    calls: 26377,
    apiUsd: 2259,
    cachePct: 95.5,
    primary: [
      { label: "Dec 9 to 11", start: 84.64, end: 99.61, apiUsd: 299.59, feeUsd: 200 },
      { label: "Dec 12 to 13", start: 0.08, end: 4.28, apiUsd: 82.96, feeUsd: 200 },
    ],
    other: { label: "from Dec 11", start: 25.46, end: 100, apiUsd: 250.31, feeUsd: 200 },
  },
  benchmark: {
    asOf: "2026-12-03",
    source: "https://x.com/SemiAnalysis_/status/2128294227326926985",
    snapshot: "https://github.com/vaportown/vapor-trail/blob/v0.6.7/data/benchmarks.json",
    units: "SemiAnalysis estimates at full use. Each fee and API estimate covers one month in USD.",
    rows: SEMIANALYSIS_BENCHMARKS,
  },
} as const;
