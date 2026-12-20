import type { CurveBenchmarkId } from "./benchmarks";
import type { BenchmarkEffortRun, CurveEffort } from "./types";

export type EffortModel = Readonly<{ slug: string; name: string; lab: string; runs: readonly BenchmarkEffortRun[] }>;
export type EffortSet = Readonly<{
  benchmark: CurveBenchmarkId;
  source: string;
  date: string;
  models: readonly EffortModel[];
}>;

export function steps(model: EffortModel) {
  return model.runs.slice(1).map((to, i) => {
    const from = model.runs[i]!;
    return {
      from, to,
      points: to.score - from.score,
      dollars: to.costUsd - from.costUsd,
      id: `${from.effort}-${to.effort}`,
    };
  });
}

export type Step = ReturnType<typeof steps>[number];
export function requestedStep(sets: readonly EffortSet[], params: URLSearchParams) {
  const selected = sets.find((s) => s.benchmark === params.get("bench"));
  const set = selected ?? sets[0]!;
  const requested = set.models.find((r) => r.slug === params.get("release"));
  const model = requested ?? set.models[0]!;
  const options = steps(model);
  const exact = options.find((o) => o.id === params.get("step"));
  const step = exact ?? options.find((o) => o.id === "medium-high") ?? options[0]!;
  const invalid = (params.has("bench") && !selected) || (params.has("release") && !requested)
    || (params.has("step") && !exact) || ["bench","release","step"].some((k) => params.getAll(k).length > 1);
  return { set, model, step, invalid };
}

export function effortUrl(bench: CurveBenchmarkId, release?: string, step?: string) {
  const params = new URLSearchParams({ bench });
  if (release) params.set("release", release);
  if (step) params.set("step", step);
  return "/effort?" + params.toString();
}

export function explorerUrl(bench: CurveBenchmarkId, release: string, effort: CurveEffort) {
  return "/?" + new URLSearchParams({ bench, release, effort });
}

export function stepPrice(amount: number) {
  const value = Math.abs(amount);
  return `$${value.toFixed(value < .1 && value > 0 ? 4 : 2)}`;
}
