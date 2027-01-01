// Whose price a page shows, on what terms, and where it came from.
import { formatFullDate } from "./format";
import { PROVIDERS, type DataSource, type ModelPricing, type ModelRelease } from "./types";

const lab = (r: ModelRelease) => PROVIDERS[r.provider].name;

/** What sets a price apart from the lab's current list price, such as "off-peak, as of Dec 14, 2026". */
export function priceTerms(p: ModelPricing): string {
  return [
    p.source === "openrouter" && "OpenRouter's price",
    p.peak && "off-peak",
    p.promotional && "promotional beta rate",
    p.asOf && `as of ${formatFullDate(p.asOf)}`,
  ]
    .filter(Boolean)
    .join(", ");
}

/** Whose price it is, in a sentence, unless it is the lab's current list price. */
export function priceBasis(r: ModelRelease): string {
  if (r.pricing?.promotional && r.slug === "grok-5-beta") {
    return "These beta rates apply to short prompts. Long prompts cost twice as much. Check the 256k input threshold before budgeting.";
  }
  if (r.pricing?.source === "openrouter") {
    return `No source has ${lab(r)}'s own price. This is the price of the host OpenRouter lists first.`;
  }
  return r.pricing?.asOf ? `${lab(r)}'s list price as of ${formatFullDate(r.pricing.asOf)}.` : "";
}

/** The source to cite beside a price, or beside "not listed" when a model has none. */
export function priceCitation(r: ModelRelease, sources: readonly DataSource[]) {
  if (r.pricing?.sourceUrl) return { name: `${lab(r)}: ${r.name} price`, url: r.pricing.sourceUrl };
  const list = sources.find((s) => s.id === (r.pricing?.source ?? "litellm"))!;
  return { name: `${list.name} (${list.license})`, url: list.url };
}

/** Where a page's prices come from, for its scope note. */
export function priceOrigins(...releases: readonly ModelRelease[]): string {
  const origins = releases.flatMap((r) => {
    switch (r.pricing?.source) {
      case undefined: return [];
      case "lab": return [`${lab(r)}'s own pages`];
      case "models-dev": return ["models.dev"];
      case "openrouter": return ["OpenRouter"];
      case "litellm": return ["LiteLLM's price list"];
    }
  });
  return [...new Set(origins)].join(" and ") || "LiteLLM's price list";
}
