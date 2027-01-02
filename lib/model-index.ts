import { TRIALS } from "./attempts";
import { board, entryById, gradeUrl } from "./board";
import { catalog, SITE_URL } from "./catalog";
import { builds, comparisons, diskGiB, localPath, paidRoute, paidRouteDate, reviewed, stable, vapor } from "./coding-models";
import { modelCopy } from "./copy";
import { gradeSource } from "./evidence";
import { formatFullDate, formatPrice } from "./format";
import { listingLinks, listings, type Listing } from "./listings";
import { codingSettings } from "./measures";
import { latest, modelPageDate } from "./page-dates";
import { priceCitation } from "./pricing";
import { PROVIDERS, type ModelRelease } from "./types";

export const feedPath = "/models/feed.xml";
export const modelPath = (slug: string) => `/models/${slug}`;

// Link an exact pair of catalog identities to a public leaderboard entry.
// The entry names the agent tested. It supplies no evidence about a host or a local build.
const grades = new Map([
  ["meta/muse-ember-1.1-20261208 meta/muse-ember-1.1", "59900b4c-7011-4d43-850f-8f7ca4aaed8d"],
  ["xiaomi/mimo-v2.6-pro-20260921 xiaomi/mimo-v2.6-pro", "fa8518e4-9409-437e-a3e4-60daec5c6f9e"],
  ["minimax/minimax-m3-20260531 minimax/MiniMax-M3", "4e9f19d8-7a9e-4031-b58f-62e39abfae8f"],
  ["thinkingmachines/inkling-20260715 thinkingmachines/inkling", "8b4119f6-5db3-4380-ac0e-0402766bc4ec"],
]);

export function listingGrade(row: Listing) {
  const id = grades.get(`${row.canonical} ${row.modelsDevId}`);
  if (!id) return null;
  const run = entryById.get(id);
  if (!run) throw new Error(`Review the Terminal-Bench entry for ${row.slug}`);
  return {
    version: board.version, agent: run.agent, effort: run.effort, trials: TRIALS,
    successes: run.successes, accuracy: run.accuracy, source: gradeUrl(id),
  };
}

export function listingSummary(row: Listing) {
  const basis = row.status === "listed" ? "OpenRouter listed" : "Availability is unconfirmed. OpenRouter last listed";
  return `${basis} ${row.name} at ${formatPrice(row.inputPer1M)} per million input tokens and ${formatPrice(row.outputPer1M)} per million output tokens on ${formatFullDate(row.asOf)}, with a ${row.contextTokens.toLocaleString("en-US")}-token context window.`;
}

function base(r: Listing | ModelRelease) {
  return {
    slug: r.slug, name: r.name, url: SITE_URL + modelPath(r.slug), releaseDate: r.releaseDate,
    openWeight: r.openWeight ?? null, openCode: paidRoute(r),
  };
}

export function indexListing(row: Listing) {
  const links = listingLinks(row);
  const terminalBench = listingGrade(row);
  const localBuilds = builds.filter(b => b.model === row.modelsDevId).map(b => b.id);
  return {
    ...base(row), kind: "listing" as const, lab: row.lab, status: row.status, summary: listingSummary(row),
    modifiedOn: latest(row.modifiedOn, terminalBench ? board.date : "", paidRouteDate(row), localBuilds.length ? vapor.reviewedOn : ""),
    openRouterId: row.openRouterId, canonical: row.canonical, modelsDevId: row.modelsDevId,
    contextTokens: row.contextTokens, localBuilds, terminalBench, sources: links,
    pricing: {
      source: "openrouter", sourceUrl: links.openRouter, asOf: row.asOf,
      inputPer1M: row.inputPer1M, outputPer1M: row.outputPer1M,
    },
  };
}

export function indexRelease(r: ModelRelease) {
  const run = r.terminalBench;
  return {
    ...base(r), kind: "release" as const, lab: PROVIDERS[r.provider].name, status: r.deprecated ? "superseded" : "current",
    summary: modelCopy(r).description, modifiedOn: modelPageDate(r), supersededOn: r.supersededOn,
    // RSS and search notifications use these facts to distinguish two updates on one day.
    // Keep the detailed results even when an edit leaves the short description unchanged.
    settings: codingSettings(r), epoch: r.epoch,
    pricing: r.pricing && { ...r.pricing, sourceUrl: priceCitation(r, catalog.dataset.sources).url },
    terminalBench: run && {
      version: run.version, agent: run.agent, agentVersion: run.agentVersion, effort: run.effort,
      trials: run.trials, successes: run.successes, accuracy: run.accuracy, source: gradeSource(run),
      agentUrl: run.agentUrl, ci95: run.ci95, costPerTaskUsd: run.costPerTaskUsd, costStatus: run.costStatus,
      tokensPerTask: run.tokensPerTask, minutesPerTask: run.minutesPerTask,
    },
    sources: { releases: SITE_URL + "/api/releases", announcement: r.announcementUrl },
  };
}

export const models = [...catalog.releases.map(indexRelease), ...listings.map(indexListing)]
  .sort((a, b) => b.releaseDate.localeCompare(a.releaseDate) || a.slug.localeCompare(b.slug));
export const changes = [...models].sort((a, b) => b.modifiedOn.localeCompare(a.modifiedOn));
export const modelIndex = {
  schemaVersion: 1,
  url: SITE_URL + "/models", feed: SITE_URL + feedPath,
  sources: catalog.dataset.sources,
  models,
  vapor: {
    ...vapor, stable, local: SITE_URL + localPath,
    builds: builds.map(b => ({ ...b, requiredFreeGiB: diskGiB(b), editWithReview: reviewed(b) })),
    publisherComparisons: comparisons,
    localOpenCodeRuns: [],
  },
};
