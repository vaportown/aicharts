import { afterMiss, passAt, type TaskCounts } from "./attempts";

export const studyPath = "/studies/2026-12-20/retry-or-switch";
export const studyUrl = "https://aicharts.io" + studyPath;
export const studyDate = "2026-12-20";

export type Setup = TaskCounts & Readonly<{
  slug: string;
  name: string;
  agent: string;
  effort: string;
  source: string;
  submission: string;
  ci: number;
  successes: number;
  mean: number | null;
  priced: number;
}>;

export type Scenario = Readonly<{
  first: string;
  other: string;
  mode: "miss" | "start";
  tries: number;
  verified: boolean;
}>;

export const example: Scenario = {
  first: "gpt-6-3-astra", other: "gemini-4-carbon", mode: "miss", tries: 2, verified: true,
};

// The study fixes its cohort to the priced, current runs in the Dec 15 catalog.
// Preserve this set across later releases, regardless of availability in Vapor.
export const studySlugs = [
  "gpt-6-3-astra", "gpt-6-2-sol", "gpt-6-1-terra", "gpt-6-luna",
  "claude-opus-5-5", "claude-fable-5-2", "claude-sonnet-5-5", "claude-haiku-5-5",
  "gemini-4-carbon", "gemini-4-neon", "gemini-4-hydrogen", "gemini-4-argon",
];

export function pilot(a: string, b: string): Scenario | null {
  const samples = [
    example,
    { ...example, first: "gpt-6-luna", other: "gemini-4-hydrogen", mode: "start", tries: 5 } as const,
    { ...example, first: "gemini-4-neon", other: "claude-sonnet-5-5" },
    { ...example, first: "gemini-4-hydrogen", other: "claude-opus-5-5" },
    { ...example, first: "gpt-6-2-sol", other: "gpt-6-3-astra", mode: "start" } as const,
  ];
  return samples.find((s) => (s.first === a && s.other === b) || (s.first === b && s.other === a)) ?? null;
}

export function scenarioParams(state: Scenario) {
  return new URLSearchParams({
    first: state.first, other: state.other, mode: state.mode, tries: String(state.tries),
    verified: state.verified ? "yes" : "no",
  });
}

export function scenarioFrom(params: URLSearchParams, fallback = example, slugs = studySlugs) {
  let invalid = false;
  function read(name: string, valid: readonly string[], backup: string) {
    const values = params.getAll(name);
    if (values.length === 0) return backup;
    if (values.length === 1 && valid.includes(values[0]!)) return values[0]!;
    invalid = true;
    return backup;
  }
  let first = read("first", slugs, fallback.first);
  let other = read("other", slugs, fallback.other);
  if (first === other) {
    invalid = true;
    if (params.has("other") && !slugs.includes(params.get("first") ?? "")) first = other === fallback.first ? fallback.other : fallback.first;
    else other = first === fallback.other ? fallback.first : fallback.other;
  }
  const state: Scenario = {
    first, other,
    mode: read("mode", ["miss", "start"], fallback.mode) === "miss" ? "miss" : "start",
    tries: Number(read("tries", ["1", "2", "3", "4", "5"], String(fallback.tries))),
    verified: read("verified", ["yes", "no"], fallback.verified ? "yes" : "no") === "yes",
  };
  return { state, invalid };
}

export function scenarioRates(a: Setup, b: Setup, state: Scenario) {
  const missed = afterMiss(a, b);
  if (state.verified && state.mode === "miss" && missed) {
    return {
      label: `After ${missed.misses} misses by ${a.name}`,
      left: missed.repeat, right: missed.change, k: 1, conditional: true,
      leftName: `Retry ${a.name}`, rightName: `Switch to ${b.name}`,
    };
  }
  const k = state.verified && state.mode === "start" ? state.tries : 1;
  return {
    label: k === 1 ? "Single-attempt pass rates" : "At least one pass with a reliable check",
    left: passAt(a, k), right: passAt(b, 1), k, conditional: false,
    leftName: `${a.name} × ${k}`, rightName: `${b.name} × 1`,
  };
}

export const percent = (n: number) => `${(100 * n).toFixed(2)}%`;

export function citation(a: Setup, b: Setup, state: Scenario) {
  const result = scenarioRates(a, b, state);
  return `aicharts, Terminal-Bench 4.1 (Dec 20, 2026). ${result.label}. ${result.leftName} (${a.agent}, ${a.effort}) ${percent(result.left)} and ${result.rightName} (${b.agent}, ${b.effort}) ${percent(result.right)}. Estimate from five recorded attempts per task on 66 tasks. No live recovery was tested. ${studyUrl}?${scenarioParams(state)}`;
}

export function countsCsv(setups: readonly Setup[]) {
  return [
    ["task_index", ...setups.flatMap((s) => [s.slug + "_passes", s.slug + "_errors_or_timeouts"])],
    ...Array.from({ length: setups[0]!.passes.length }, (_, i) =>
      [i + 1, ...setups.flatMap((s) => [s.passes[i], s.errors[i]])]),
  ].map((r) => r.join(",")).join("\r\n") + "\r\n";
}
