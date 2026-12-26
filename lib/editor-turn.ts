import { studySlugs } from "./scenario";
import type { ModelPricing } from "./types";

// Keep the example on the comparisons and model pages that offered the
// external rates or workload tools. Neither list determines study eligibility.
const workloadModels = new Set([
  "claude-opus-5-5", "claude-fable-5-2", "gpt-6-2-sol", "gpt-6-2-astra", "gemini-4-neon", "gemini-4-carbon",
]);

export function showsEditorTurn(first: string, other?: string) {
  if (other === undefined) return workloadModels.has(first);
  return first !== other && (
    (studySlugs.includes(first) && studySlugs.includes(other)) ||
    (workloadModels.has(first) && workloadModels.has(other))
  );
}

export const turn = { cached: 90_000, fresh: 10_000, output: 1_000 } as const;

export function editorTurnUsd(pricing: ModelPricing | null) {
  if (pricing?.cachedInputPer1M == null || pricing.maxInputTokens == null ||
      pricing.maxInputTokens < turn.cached + turn.fresh) return null;
  return (turn.cached * pricing.cachedInputPer1M + turn.fresh * pricing.inputPer1M +
    turn.output * pricing.outputPer1M) / 1_000_000;
}
