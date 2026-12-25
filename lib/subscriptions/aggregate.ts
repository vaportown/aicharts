import type { ProviderId } from "../types";
import type { HarnessWindow, HarnessWindowsDataset } from "./harness-windows";
import { SEMIANALYSIS_BENCHMARKS, subscriptionModelLabel, subscriptionStudy } from "./study";
import { thirtyDays } from "./weekly-meter";

export type AggregateConfidence = "solid" | "partial" | "early";

export interface SubscriptionAggregate {
  readonly id: string;
  readonly provider: "Claude" | "Codex" | "Antigravity";
  readonly brandProvider: ProviderId;
  readonly providerSlug: "claude" | "codex" | "antigravity";
  readonly plan: string;
  readonly feeUsd: number;
  readonly model: string;
  readonly modelLabel: string;
  readonly variantNote: string | null;
  readonly weeklyUsd: number;
  readonly monthlyUsd: number;
  readonly lowMonthlyUsd: number;
  readonly highMonthlyUsd: number;
  readonly multiple: number;
  readonly semiAnalysisMonthlyUsd: number | null;
  readonly semiAnalysisModelLabel: string | null;
  readonly semiAnalysisExact: boolean;
  readonly ratioToSemiAnalysis: number | null;
  readonly observedFloorMonthlyUsd: number | null;
  readonly cycles: number;
  readonly measuredPp: number;
  readonly confidence: AggregateConfidence;
  readonly sampleSummary: string;
  readonly detailNote: string;
}

interface Observation {
  readonly pp: number;
  readonly usd: number;
  readonly fullMeter: boolean;
}

const SINGLE_WINDOW_REL_UNCERTAINTY = 0.1;

/**
 * Pool non-overlapping observations via the ratio estimator:
 *   R = sum(usd_i) / sum(pp_i)   (dollars per weekly percentage point)
 *   monthly = R * 100 * (30 / 7)
 *
 * Uncertainty combines two real physical error sources in quadrature:
 *   1. Integer meter quantization: +/- sqrt(k) pp across k independent spans
 *   2. Inter-window workload variation: 1.96 * SE across k >= 2 window estimates,
 *      or a conservative +/-10% baseline when k = 1 or all spans are short partials.
 */
function poolObservations(obs: readonly Observation[]): {
  weeklyUsd: number;
  monthlyUsd: number;
  lowMonthlyUsd: number;
  highMonthlyUsd: number;
  totalPp: number;
} {
  const k = obs.length;
  const totalPp = obs.reduce((s, o) => s + o.pp, 0);
  const totalUsd = obs.reduce((s, o) => s + o.usd, 0);
  const rate = totalUsd / totalPp;
  const weeklyUsd = rate * 100;
  const monthlyUsd = thirtyDays(weeklyUsd);

  // Quantization error from integer percentage-point readings
  const qErrMo = monthlyUsd * (Math.sqrt(k) / totalPp);

  // Inter-window empirical uncertainty (unweighted across cycles so one 100-pp
  // week cannot mask real week-to-week variance in other observed weeks).
  let empErrMo = SINGLE_WINDOW_REL_UNCERTAINTY * monthlyUsd;
  const hasFullMeter = obs.some((o) => o.fullMeter);
  if (k >= 2) {
    const windowMos = obs.map((o) => thirtyDays((o.usd / o.pp) * 100));
    const avg = windowMos.reduce((s, v) => s + v, 0) / k;
    const variance = windowMos.reduce((s, v) => s + (v - avg) ** 2, 0) / (k - 1);
    const se = Math.sqrt(variance / k);
    const empirical = 1.96 * se;
    // Partial-only meters keep at least the 10% extrapolation floor.
    empErrMo = hasFullMeter ? empirical : Math.max(empirical, SINGLE_WINDOW_REL_UNCERTAINTY * monthlyUsd);
  }

  const half = Math.hypot(empErrMo, qErrMo);
  return {
    weeklyUsd: Math.round(weeklyUsd),
    monthlyUsd: Math.round(monthlyUsd),
    lowMonthlyUsd: Math.max(0, Math.round(monthlyUsd - half)),
    highMonthlyUsd: Math.round(monthlyUsd + half),
    totalPp: Math.round(totalPp * 10) / 10,
  };
}

function semiAnalysisMatch(plan: string, model: string): {
  api: number | null;
  label: string | null;
  exact: boolean;
} {
  const exact = SEMIANALYSIS_BENCHMARKS.find((r) => r.plan === plan && r.model === model);
  if (exact) return { api: exact.api, label: exact.modelLabel, exact: true };
  // Reference prior-generation SemiAnalysis benchmark for the same plan when applicable
  if (plan === "Claude Ultra" && model === "claude-opus-5-6") {
    const prior = SEMIANALYSIS_BENCHMARKS.find((r) => r.plan === "Claude Ultra" && r.model === "claude-opus-5-5");
    if (prior) return { api: prior.api, label: prior.modelLabel, exact: false };
  }
  if (plan === "ChatGPT Pro 200" && model === "gpt-6.3-astra") {
    const prior = SEMIANALYSIS_BENCHMARKS.find((r) => r.plan === "ChatGPT Pro 200" && r.model === "gpt-6.2-astra");
    if (prior) return { api: prior.api, label: prior.modelLabel, exact: false };
  }
  if (plan === "Google AI Ultra 20x" && model === "gemini-4-neon") {
    const neon = SEMIANALYSIS_BENCHMARKS.find((r) => r.plan === "Google AI Ultra 20x" && r.model === "gemini-4-neon");
    if (neon) return { api: neon.api, label: neon.modelLabel, exact: true };
  }
  return { api: null, label: null, exact: false };
}

function maxFullFloorMonthly(windows: readonly HarnessWindow[]): number | null {
  let maxWk = 0;
  for (const w of windows) {
    if (!w.superseded && w.usedStart === 0 && w.usedEnd === 100 && w.floorUsd != null && w.floorUsd > maxWk) {
      maxWk = w.floorUsd;
    }
  }
  return maxWk > 0 ? Math.round(thirtyDays(maxWk)) : null;
}

export function formatCompactUsd(amount: number): string {
  if (amount >= 10_000) return `$${(amount / 1000).toFixed(1)}k`;
  if (amount >= 1000) return `$${(amount / 1000).toFixed(1)}k`;
  return `$${Math.round(amount)}`;
}

/**
 * Aggregates all non-overlapping local Trail quota-window measurements and
 * completed December 2026 field-study cycles into one clean monthly API value
 * estimate + error bar per (plan, model), directly comparable to SemiAnalysis.
 */
export function computeSubscriptionAggregates(dataset: HarnessWindowsDataset): SubscriptionAggregate[] {
  const studyCutoff = subscriptionStudy.asOf; // 2026-12-13
  const rows: SubscriptionAggregate[] = [];

  // 1. Claude Ultra ($200) — Claude Opus 5.6 (live post-Dec-21)
  const opus56Windows = dataset.windows.filter(
    (w) => !w.superseded && w.plan === "Claude Ultra" && w.meter === "weekly" && w.models[0]?.model === "claude-opus-5-6",
  );
  const opus56Clean = opus56Windows
    .filter((w) => w.cleanMovementPp > 0 && w.cleanUsd != null && w.cleanUsd > 0)
    .map((w): Observation => ({ pp: w.cleanMovementPp, usd: w.cleanUsd!, fullMeter: false }));
  if (opus56Clean.length > 0) {
    const stats = poolObservations(opus56Clean);
    const semi = semiAnalysisMatch("Claude Ultra", "claude-opus-5-6");
    rows.push({
      id: "claude-ultra-opus-5-6",
      provider: "Claude",
      brandProvider: "anthropic",
      providerSlug: "claude",
      plan: "Claude Ultra",
      feeUsd: 200,
      model: "claude-opus-5-6",
      modelLabel: subscriptionModelLabel("claude-opus-5-6"),
      variantNote: "Early",
      weeklyUsd: stats.weeklyUsd,
      monthlyUsd: stats.monthlyUsd,
      lowMonthlyUsd: stats.lowMonthlyUsd,
      highMonthlyUsd: stats.highMonthlyUsd,
      multiple: stats.monthlyUsd / 200,
      semiAnalysisMonthlyUsd: semi.api,
      semiAnalysisModelLabel: semi.label,
      semiAnalysisExact: semi.exact,
      ratioToSemiAnalysis: semi.api ? stats.monthlyUsd / semi.api : null,
      observedFloorMonthlyUsd: maxFullFloorMonthly(opus56Windows),
      cycles: opus56Clean.length,
      measuredPp: stats.totalPp,
      confidence: stats.totalPp >= 20 ? "solid" : "early",
      sampleSummary: `${stats.totalPp} clean pp`,
      detailNote:
        "Early sample from cleanly attributed spans since Opus 5.6 launched on Dec 21; error bar reflects integer meter rounding on a small span.",
    });
  }

  // 2. Claude Ultra ($200) — Claude Opus 5.5 (completed Dec 7-10 full week + post-study live clean spans, zero overlap)
  const opus55PostStudy = dataset.windows.filter(
    (w) =>
      !w.superseded &&
      w.plan === "Claude Ultra" &&
      w.meter === "weekly" &&
      w.models[0]?.model === "claude-opus-5-5" &&
      w.end > studyCutoff &&
      w.cleanMovementPp > 0 &&
      w.cleanUsd != null &&
      w.cleanUsd > 0,
  );
  const opus55Obs: Observation[] = [
    { pp: 100, usd: subscriptionStudy.claude.mixed.apiUsd, fullMeter: true },
    ...opus55PostStudy.map((w): Observation => ({ pp: w.cleanMovementPp, usd: w.cleanUsd!, fullMeter: false })),
  ];
  {
    const stats = poolObservations(opus55Obs);
    const semi = semiAnalysisMatch("Claude Ultra", "claude-opus-5-5");
    rows.push({
      id: "claude-ultra-opus-5-5",
      provider: "Claude",
      brandProvider: "anthropic",
      providerSlug: "claude",
      plan: "Claude Ultra",
      feeUsd: 200,
      model: "claude-opus-5-5",
      modelLabel: subscriptionModelLabel("claude-opus-5-5"),
      variantNote: null,
      weeklyUsd: stats.weeklyUsd,
      monthlyUsd: stats.monthlyUsd,
      lowMonthlyUsd: stats.lowMonthlyUsd,
      highMonthlyUsd: stats.highMonthlyUsd,
      multiple: stats.monthlyUsd / 200,
      semiAnalysisMonthlyUsd: semi.api,
      semiAnalysisModelLabel: semi.label,
      semiAnalysisExact: semi.exact,
      ratioToSemiAnalysis: semi.api ? stats.monthlyUsd / semi.api : null,
      observedFloorMonthlyUsd: Math.round(thirtyDays(subscriptionStudy.claude.mixed.apiUsd)),
      cycles: opus55Obs.length,
      measuredPp: stats.totalPp,
      confidence: "solid",
      sampleSummary: `${opus55Obs.length} cycles`,
      detailNote:
        "Combines the completed Dec 7–10 full-week cycle (96.7% cache read, ~85% Opus 5.5 / 15% Fable 5.2) with non-overlapping Dec 15–21 clean spans.",
    });
  }

  // 3. Claude Ultra ($200) — Claude Fable 5.2 (Fable weekly cap; deduped to Dec 7-10 full week + any post-study clean spans)
  const fablePostStudy = dataset.windows.filter(
    (w) =>
      !w.superseded &&
      w.plan === "Claude Ultra" &&
      w.meter === "fable weekly" &&
      w.models[0]?.model === "claude-fable-5-2" &&
      w.end > studyCutoff &&
      w.cleanMovementPp > 0 &&
      w.cleanUsd != null &&
      w.cleanUsd > 0,
  );
  const fableObs: Observation[] = [
    { pp: 100, usd: subscriptionStudy.claude.fable.apiUsd, fullMeter: true },
    ...fablePostStudy.map((w): Observation => ({ pp: w.cleanMovementPp, usd: w.cleanUsd!, fullMeter: false })),
  ];
  {
    const stats = poolObservations(fableObs);
    const semi = semiAnalysisMatch("Claude Ultra", "claude-fable-5-2");
    rows.push({
      id: "claude-ultra-fable-5-2",
      provider: "Claude",
      brandProvider: "anthropic",
      providerSlug: "claude",
      plan: "Claude Ultra",
      feeUsd: 200,
      model: "claude-fable-5-2",
      modelLabel: subscriptionModelLabel("claude-fable-5-2"),
      variantNote: "Fable cap",
      weeklyUsd: stats.weeklyUsd,
      monthlyUsd: stats.monthlyUsd,
      lowMonthlyUsd: stats.lowMonthlyUsd,
      highMonthlyUsd: stats.highMonthlyUsd,
      multiple: stats.monthlyUsd / 200,
      semiAnalysisMonthlyUsd: semi.api,
      semiAnalysisModelLabel: semi.label,
      semiAnalysisExact: semi.exact,
      ratioToSemiAnalysis: semi.api ? stats.monthlyUsd / semi.api : null,
      observedFloorMonthlyUsd: Math.round(thirtyDays(subscriptionStudy.claude.fable.apiUsd)),
      cycles: fableObs.length,
      measuredPp: stats.totalPp,
      confidence: "solid",
      sampleSummary: fablePostStudy.length ? `${fableObs.length} cycles · ${stats.totalPp} pp` : "Full cap",
      detailNote:
        "Fable hits its separate model-group cap at ~51% of the overall Claude Ultra meter (97.4% cache read), closely matching SemiAnalysis.",
    });
  }

  // 4. ChatGPT Pro 200 ($200) — GPT-6.3 Astra (live, incl. subagents)
  const codex63Windows = dataset.windows.filter(
    (w) => !w.superseded && w.plan === "ChatGPT Pro 200" && w.meter === "weekly" && w.models[0]?.model === "gpt-6.3-astra",
  );
  const codex63Clean = codex63Windows
    .filter((w) => w.cleanMovementPp > 0 && w.cleanUsd != null && w.cleanUsd > 0)
    .map((w): Observation => ({ pp: w.cleanMovementPp, usd: w.cleanUsd!, fullMeter: false }));
  if (codex63Clean.length > 0) {
    const stats = poolObservations(codex63Clean);
    const semi = semiAnalysisMatch("ChatGPT Pro 200", "gpt-6.3-astra");
    const floorMo = maxFullFloorMonthly(codex63Windows);
    rows.push({
      id: "chatgpt-pro-200-gpt-6-3-astra",
      provider: "Codex",
      brandProvider: "openai",
      providerSlug: "codex",
      plan: "ChatGPT Pro 200",
      feeUsd: 200,
      model: "gpt-6.3-astra",
      modelLabel: subscriptionModelLabel("gpt-6.3-astra"),
      variantNote: "incl. subagents",
      weeklyUsd: stats.weeklyUsd,
      monthlyUsd: stats.monthlyUsd,
      lowMonthlyUsd: stats.lowMonthlyUsd,
      highMonthlyUsd: stats.highMonthlyUsd,
      multiple: stats.monthlyUsd / 200,
      semiAnalysisMonthlyUsd: semi.api,
      semiAnalysisModelLabel: semi.label,
      semiAnalysisExact: semi.exact,
      ratioToSemiAnalysis: semi.api ? stats.monthlyUsd / semi.api : null,
      observedFloorMonthlyUsd: floorMo,
      cycles: codex63Clean.length,
      measuredPp: stats.totalPp,
      confidence: "solid",
      sampleSummary: `${codex63Clean.length} cycles · ${stats.totalPp} pp`,
      detailNote:
        "We count parallel subagent calls toward the parent account." +
        (floorMo === null ? "" : ` At the highest observed full-week usage, the monthly equivalent is at least ${formatCompactUsd(floorMo)}.`),
    });
  }

  // 5. ChatGPT Pro 200 ($200) — GPT-6.2 Astra (post-Nov 26 completed study cycles, excl. subagents)
  const codex62Post = subscriptionStudy.codex.windows.find(
    (w) => w.plan === "Pro 200" && w.dates === "after Nov 26" && w.model === "GPT-6.2 Astra",
  );
  if (codex62Post) {
    const loWk = codex62Post.apiUsd[0]!;
    const hiWk = codex62Post.apiUsd[codex62Post.apiUsd.length - 1]!;
    const midWk = (loWk + hiWk) / 2;
    const midMo = Math.round(thirtyDays(midWk));
    const loMo = Math.round(thirtyDays(loWk));
    const hiMo = Math.round(thirtyDays(hiWk));
    const semi = semiAnalysisMatch("ChatGPT Pro 200", "gpt-6.2-astra");
    const cycles = codex62Post.solo + codex62Post.shared.reduce((s, g) => s + g.subscriptions, 0);
    rows.push({
      id: "chatgpt-pro-200-gpt-6-2-astra",
      provider: "Codex",
      brandProvider: "openai",
      providerSlug: "codex",
      plan: "ChatGPT Pro 200",
      feeUsd: 200,
      model: "gpt-6.2-astra",
      modelLabel: subscriptionModelLabel("gpt-6.2-astra"),
      variantNote: "excl. subagents",
      weeklyUsd: Math.round(midWk),
      monthlyUsd: midMo,
      lowMonthlyUsd: loMo,
      highMonthlyUsd: hiMo,
      multiple: midMo / 200,
      semiAnalysisMonthlyUsd: semi.api,
      semiAnalysisModelLabel: semi.label,
      semiAnalysisExact: semi.exact,
      ratioToSemiAnalysis: semi.api ? midMo / semi.api : null,
      observedFloorMonthlyUsd: loMo,
      cycles,
      measuredPp: cycles * 100,
      confidence: "solid",
      sampleSummary: `${cycles} full cycles`,
      detailNote:
        "Completed 0–100% weekly meters after Nov 26 (3 solo + 1 shared group of 3, excluding subagents). High prompt-cache reuse lifts list-price value above SemiAnalysis.",
    });
  }

  // 6. ChatGPT Pro 100 ($100) — GPT-6.2 Astra (Dec 6-11 completed study cycles)
  const codexPro100 = subscriptionStudy.codex.windows.find(
    (w) => w.plan === "Pro Lite" && w.model === "GPT-6.2 Astra",
  );
  if (codexPro100) {
    const loWk = codexPro100.apiUsd[0]!;
    const hiWk = codexPro100.apiUsd[codexPro100.apiUsd.length - 1]!;
    const midWk = (loWk + hiWk) / 2;
    const midMo = Math.round(thirtyDays(midWk));
    const loMo = Math.round(thirtyDays(loWk));
    const hiMo = Math.round(thirtyDays(hiWk));
    const cycles = codexPro100.solo + codexPro100.shared.reduce((s, g) => s + g.subscriptions, 0);
    rows.push({
      id: "chatgpt-pro-100-gpt-6-2-astra",
      provider: "Codex",
      brandProvider: "openai",
      providerSlug: "codex",
      plan: "ChatGPT Pro 100",
      feeUsd: 100,
      model: "gpt-6.2-astra",
      modelLabel: subscriptionModelLabel("gpt-6.2-astra"),
      variantNote: null,
      weeklyUsd: Math.round(midWk),
      monthlyUsd: midMo,
      lowMonthlyUsd: loMo,
      highMonthlyUsd: hiMo,
      multiple: midMo / 100,
      semiAnalysisMonthlyUsd: null,
      semiAnalysisModelLabel: null,
      semiAnalysisExact: false,
      ratioToSemiAnalysis: null,
      observedFloorMonthlyUsd: loMo,
      cycles,
      measuredPp: cycles * 100,
      confidence: "solid",
      sampleSummary: `${cycles} full cycles`,
      detailNote:
        "Completed 0–100% weekly meters on ChatGPT Pro 100 ($100/mo); a subsequent Dec 12 GPT-6.3 Astra cycle measured $4.8k/mo.",
    });
  }

  // 7. Google AI Ultra ($200) — Antigravity (Gemini 4 Neon & Carbon, 2 partial primary intervals)
  const googleObs: Observation[] = subscriptionStudy.google.primary.map((interval) => ({
    pp: interval.end - interval.start,
    usd: interval.apiUsd,
    fullMeter: false,
  }));
  {
    const stats = poolObservations(googleObs);
    const semi = semiAnalysisMatch("Google AI Ultra 20x", "gemini-4-neon");
    rows.push({
      id: "google-ai-ultra-gemini-4",
      provider: "Antigravity",
      brandProvider: "google",
      providerSlug: "antigravity",
      plan: "Google AI Ultra 20x",
      feeUsd: 200,
      model: "gemini-4-neon",
      modelLabel: "Gemini 4 Neon & Carbon",
      variantNote: null,
      weeklyUsd: stats.weeklyUsd,
      monthlyUsd: stats.monthlyUsd,
      lowMonthlyUsd: stats.lowMonthlyUsd,
      highMonthlyUsd: stats.highMonthlyUsd,
      multiple: stats.monthlyUsd / 200,
      semiAnalysisMonthlyUsd: semi.api,
      semiAnalysisModelLabel: semi.label,
      semiAnalysisExact: false,
      ratioToSemiAnalysis: semi.api ? stats.monthlyUsd / semi.api : null,
      observedFloorMonthlyUsd: null,
      cycles: googleObs.length,
      measuredPp: stats.totalPp,
      confidence: "partial",
      sampleSummary: `${stats.totalPp} pp partial`,
      detailNote:
        "Two partial primary-meter intervals (14.97 pp and 4.20 pp across 26,377 calls) averaged $19.75–$20.01/pp; awaits a completed 0–100% window.",
    });
  }

  return rows;
}
