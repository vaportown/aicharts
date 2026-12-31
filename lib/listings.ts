import snapshot from "../data/listings.json";

/** A priced text model listed by two catalogs, before aicharts has a benchmark result. */
export type Listing = Readonly<{
  slug: string;
  name: string;
  lab: string;
  releaseDate: string;
  /** When this set of prices and context was observed. A delisting keeps that date. */
  asOf: string;
  modifiedOn: string;
  openWeight: boolean;
  openRouterId: string;
  /** OpenRouter's dated release, distinct from its route ID. */
  canonical: string;
  modelsDevId: string;
  contextTokens: number;
  /** OpenRouter's advertised rates in US dollars, per million tokens. */
  inputPer1M: number;
  outputPer1M: number;
  status: "listed" | "unconfirmed";
}>;

export type ListingDataset = Readonly<{ schemaVersion: 1; listings: readonly Listing[] }>;
export const listingDataset = snapshot as ListingDataset;
export const listings = listingDataset.listings;

/** Only two path segments, never a URL, query, alias, or traversal. */
export function isListingId(id: unknown): id is string {
  return typeof id === "string" && id.length <= 128 && /^[a-z0-9]+(?:-[a-z0-9]+)*\/[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*$/.test(id);
}

export function listingLinks(row: Listing) {
  if (!isListingId(row.openRouterId) || !isListingId(row.modelsDevId)) throw new Error("Invalid listing ID");
  return {
    openRouter: `https://openrouter.ai/${row.openRouterId}`,
    modelsDev: `https://models.dev/models/${row.modelsDevId}/`,
  };
}
