// Slugs accepted by the destination, independent of benchmark inclusion.
const models = new Set([
  "gpt-6-3-astra", "gpt-6-2-sol", "gpt-6-1-terra", "gpt-6-luna",
  "claude-fable-5-2", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5",
  "gemini-4-neon", "gemini-4-carbon", "gemini-4-hydrogen", "gemini-4-argon",
]);
const calculator = new Set([
  "claude-opus-5-5", "claude-fable-5-2", "gpt-6-2-sol", "gpt-6-2-astra", "gemini-4-neon", "gemini-4-carbon",
]);

export type Placement = "pair" | "model" | "study";
export function vaporLinks(first: string, other: string | undefined, placement: Placement) {
  const tags = { from: "aicharts", placement };
  const rates = models.has(first) && other && other !== first && models.has(other)
    ? "https://vapor.town/models?" + new URLSearchParams({ model: first, vs: other, metric: "warmTurn", ...tags })
    : null;
  const price = calculator.has(first) && (other === undefined || (other !== first && calculator.has(other)))
    ? "https://vapor.town/tools/agent-cost-calculator?" + new URLSearchParams({ model: first, ...tags })
    : null;
  return { rates, price };
}

type Selection = { slug: string; name: string };

export function vaporActions(first: Selection, other: Selection | undefined, placement: Placement) {
  const links = vaporLinks(first.slug, other?.slug, placement);
  const actions = [];
  if (links.rates && other) actions.push({
    kind: "rates" as const, url: links.rates, first: first.slug, other: other.slug,
    label: "Compare both rates on Vapor ↗",
  });
  for (const [target, vs] of [[first, other], [other, first]] as const) {
    if (!target || !links.price) continue;
    const url = vaporLinks(target.slug, vs?.slug, placement).price;
    if (url) actions.push({
      kind: "calculator" as const, url, first: target.slug, other: vs?.slug,
      label: `Price ${target.name} with your workload ↗`,
    });
  }
  return actions;
}
