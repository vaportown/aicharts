import rawWindows from "@/data/harness-windows.json";
import type { ProviderId } from "../types";
import {
  DOMINANT_MODEL_SHARE,
  parseHarnessWindowsDataset,
  type HarnessWindow,
  type HarnessWindowsDataset,
} from "./harness-windows";
import { SEMIANALYSIS_BENCHMARKS, subscriptionModelLabel, subscriptionStudy, type SemiAnalysisRow } from "./study";
import { thirtyDays, usd } from "./weekly-meter";

export type SubscriptionProviderSlug = "claude" | "codex" | "antigravity";

export interface SubscriptionProviderMeta {
  readonly slug: SubscriptionProviderSlug;
  readonly harnessProvider: "Claude" | "Codex" | "Antigravity";
  readonly brandProvider: ProviderId;
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly planHeadline: string;
  readonly sources: readonly (readonly [label: string, href: string])[];
}

export const SUBSCRIPTION_PROVIDERS: readonly SubscriptionProviderMeta[] = [
  {
    slug: "claude",
    harnessProvider: "Claude",
    brandProvider: "anthropic",
    name: "Claude Code",
    title: "Claude Code usage limits: Max & Ultra",
    description:
      "Live weekly meter readings and API-equivalent value for Claude Max 5x ($100) and Claude Ultra ($200), compared against SemiAnalysis estimates.",
    planHeadline: "Claude Max 5x ($100) & Claude Ultra ($200)",
    sources: [
      ["Claude plans", "https://claude.com/pricing"],
      ["Fable models on your plan", "https://support.claude.com/en/articles/15424964-claude-fable-models-on-your-plan"],
      [
        "Claude Code with Pro, Max, or Ultra",
        "https://support.claude.com/en/articles/11145838-use-claude-code-with-your-pro-max-or-ultra-plan",
      ],
      ["SemiAnalysis estimates, Dec 3, 2026", subscriptionStudy.benchmark.source],
    ],
  },
  {
    slug: "codex",
    harnessProvider: "Codex",
    brandProvider: "openai",
    name: "Codex",
    title: "Codex usage limits: ChatGPT Pro 100 & 200",
    description:
      "Live weekly meter readings and API-equivalent value for ChatGPT Pro 100 ($100) and Pro 200 ($200) running GPT-6.2/6.3 Astra, compared against SemiAnalysis estimates.",
    planHeadline: "ChatGPT Pro 100 ($100) & Pro 200 ($200)",
    sources: [
      ["ChatGPT Pro tiers", "https://help.openai.com/en/articles/9793128-about-chatgpt-pro-tiers"],
      ["ChatGPT and Codex usage limits", "https://help.openai.com/en/articles/20001625-understanding-chatgpt-and-codex-usage-limits"],
      ["SemiAnalysis estimates, Dec 3, 2026", subscriptionStudy.benchmark.source],
    ],
  },
  {
    slug: "antigravity",
    harnessProvider: "Antigravity",
    brandProvider: "google",
    name: "Antigravity",
    title: "Antigravity quota: Google AI Ultra",
    description:
      "Weekly quota group readings and API-equivalent cost per percentage point for Antigravity on Google AI Ultra ($200), compared against SemiAnalysis estimates.",
    planHeadline: "Google AI Ultra ($200)",
    sources: [
      ["Antigravity /usage command", "https://antigravity.google/docs/cli/commands/usage/"],
      ["Antigravity plans and rate limits", "https://antigravity.google/docs/plans/"],
      ["Google AI Ultra", "https://support.google.com/googleone/answer/16286513?hl=en"],
      ["SemiAnalysis estimates, Dec 3, 2026", subscriptionStudy.benchmark.source],
    ],
  },
];

export const harnessWindowsDataset: HarnessWindowsDataset = parseHarnessWindowsDataset(rawWindows);

export function subscriptionCheckedAt(dataset: HarnessWindowsDataset = harnessWindowsDataset): string {
  return dataset.asOf && dataset.asOf > subscriptionStudy.asOf ? dataset.asOf : subscriptionStudy.asOf;
}

export function getSubscriptionProvider(slug: string): SubscriptionProviderMeta | undefined {
  return SUBSCRIPTION_PROVIDERS.find((p) => p.slug === slug);
}

const dateLabel = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
export const longDate = (date: string) => dateLabel.format(new Date(date + "T00:00:00Z"));
export const shortDay = (date: string) => shortDate.format(new Date(date + "T00:00:00Z"));

export function windowSpan(w: HarnessWindow): string {
  if (w.start === w.end) return shortDay(w.start);
  if (w.start.slice(0, 7) === w.end.slice(0, 7)) return `${shortDay(w.start)}–${Number(w.end.slice(8))}`;
  return `${shortDay(w.start)}–${shortDay(w.end)}`;
}

export const formatPct = (value: number) => `${Number.isInteger(value) ? value : value.toFixed(1)}%`;
export const formatShare = (value: number | null) => (value === null ? "—" : `${Math.round(value * 100)}%`);
export const formatMultiple = (apiUsd: number, feeUsd: number) => `${(apiUsd / feeUsd).toFixed(1)}×`;

export function meterLabel(meter: string): string {
  if (meter === "weekly") return "Weekly (all models)";
  const group = meter.slice(0, -" weekly".length);
  return `Weekly (${group[0]!.toUpperCase()}${group.slice(1)})`;
}

export function latestWeekly(dataset: HarnessWindowsDataset = harnessWindowsDataset): HarnessWindow[] {
  const latest = new Map<string, HarnessWindow>();
  for (const w of dataset.windows) {
    if (w.meter !== "weekly" || w.superseded) continue;
    const prior = latest.get(w.harness);
    if (!prior || w.resetsAt > prior.resetsAt) latest.set(w.harness, w);
  }
  return [...latest.values()].sort(
    (a, b) => a.provider.localeCompare(b.provider) || a.harness.length - b.harness.length || a.harness.localeCompare(b.harness),
  );
}

export function qualifyingWindows(dataset: HarnessWindowsDataset = harnessWindowsDataset): HarnessWindow[] {
  return dataset.windows.filter((w) => w.estimateUsd !== null);
}

export function fullMeters(dataset: HarnessWindowsDataset = harnessWindowsDataset): HarnessWindow[] {
  return dataset.windows.filter((w) => w.meter === "weekly" && !w.superseded && w.usedStart === 0 && w.usedEnd === 100);
}

export function cappedWindows(dataset: HarnessWindowsDataset = harnessWindowsDataset): HarnessWindow[] {
  return dataset.windows.filter((w) => w.estimate === "group-capped");
}

export function benchmarkForWindow(w: HarnessWindow, rows: readonly SemiAnalysisRow[] = SEMIANALYSIS_BENCHMARKS): SemiAnalysisRow | null {
  const top = w.models[0];
  if (!top || top.share < DOMINANT_MODEL_SHARE || w.feeUsd === null) return null;
  return rows.find((row) => row.model === top.model && row.fee === w.feeUsd) ?? null;
}

export function providerBrand(provider: string): ProviderId {
  if (provider === "Claude") return "anthropic";
  if (provider === "Codex") return "openai";
  return "google";
}

export function dominantModelSummary(w: HarnessWindow): string {
  if (!w.models.length) return "—";
  const top = w.models[0]!;
  if (top.share <= 0) return subscriptionModelLabel(top.model);
  return `${subscriptionModelLabel(top.model)} (${Math.round(top.share * 100)}%)`;
}

export function windowMonthlyProjection(w: HarnessWindow): { monthUsd: number; multiple: string | null } | null {
  if (w.estimateUsd === null) return null;
  const monthUsd = thirtyDays(w.estimateUsd);
  return { monthUsd, multiple: w.feeUsd ? formatMultiple(monthUsd, w.feeUsd) : null };
}

export function providerSummaryCards(dataset: HarnessWindowsDataset = harnessWindowsDataset) {
  const latest = latestWeekly(dataset);
  const full = fullMeters(dataset);
  const qualifying = qualifyingWindows(dataset);
  return SUBSCRIPTION_PROVIDERS.map((meta) => {
    const pLatest = latest.filter((w) => w.provider === meta.harnessProvider);
    const pFull = full.filter((w) => w.provider === meta.harnessProvider);
    const pQual = qualifying.filter((w) => w.provider === meta.harnessProvider);
    const topFull = [...pFull].sort((a, b) => (b.floorUsd ?? 0) - (a.floorUsd ?? 0))[0] ?? null;
    const benchmarks = SEMIANALYSIS_BENCHMARKS.filter((r) => r.provider === meta.brandProvider);
    const maxBenchmark = benchmarks.reduce((best, r) => (r.api > best.api ? r : best), benchmarks[0]!);
    return {
      meta,
      harnessesTracked: pLatest.length,
      fullCount: pFull.length,
      qualifyingCount: pQual.length,
      topFull,
      maxBenchmark,
      topFullText: topFull?.floorUsd ? `${usd(topFull.floorUsd)}/wk floor` : null,
    };
  });
}
