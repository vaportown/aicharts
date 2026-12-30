import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import ComparePage, { generateMetadata as compareMetadata } from "@/app/(catalog)/compare/[pair]/page";
import ModelPage, { generateMetadata as modelMetadata } from "@/app/(catalog)/models/[slug]/page";
import sitemap from "@/app/sitemap";
import { catalog, isComparable } from "./catalog";
import { leadsWithGameBench } from "./measures";
import { modelPageDate, pairPageDate } from "./page-dates";
import type { ModelRelease } from "./types";

const { releases } = catalog;
const pairs = catalog.pairs.filter(isComparable);

/** What a reader or a search result sees of every model and comparison page. */
async function renderPages(): Promise<Map<string, string>> {
  const pages = new Map<string, string>();
  for (const { slug } of pairs) {
    const params = Promise.resolve({ pair: slug });
    const page = await ComparePage({ params, searchParams: Promise.resolve({}) });
    pages.set(`/compare/${slug}`, renderToStaticMarkup(page) + JSON.stringify(await compareMetadata({ params })));
  }
  for (const { slug } of releases) {
    const params = Promise.resolve({ slug });
    pages.set(`/models/${slug}`, renderToStaticMarkup(await ModelPage({ params })) + JSON.stringify(await modelMetadata({ params })));
  }
  return pages;
}

test("new curve results change only the pages dated by them", async () => {
  const before = await renderPages();
  const rows = releases.map((r) => ({ gameBench: r.gameBench, cursorBench: r.cursorBench }));
  let after: Map<string, string>;
  try {
    for (const r of releases as ModelRelease[]) {
      Object.assign(r, {
        gameBench: r.gameBench?.map((x) => ({ ...x, score: x.score / 2, costPerProgramUsd: x.costPerProgramUsd * 3 })),
        cursorBench: r.cursorBench?.map((x) => ({ ...x, score: x.score / 2, costPerTaskUsd: x.costPerTaskUsd * 3 })),
      });
    }
    after = await renderPages();
  } finally {
    releases.forEach((r, i) => Object.assign(r, rows[i]));
  }
  const changed = [...before.keys()].filter((path) => before.get(path) !== after.get(path));
  // A comparison page listed here started showing curve results. Give it modifiedOn in page-dates.ts.
  expect(changed).toEqual(releases.filter(leadsWithGameBench).map((r) => `/models/${r.slug}`));
}, 60_000);

test("a page takes the date of the results it shows", () => {
  const later = "2099-01-01";
  const curves = (r: ModelRelease): ModelRelease => ({ ...r, modifiedOn: later });
  const facts = (r: ModelRelease): ModelRelease => ({ ...curves(r), comparisonModifiedOn: later });
  for (const pair of pairs) {
    const { first, second } = pair;
    expect(pairPageDate({ first: curves(first), second: curves(second) })).toBe(pairPageDate(pair));
    expect(pairPageDate({ first: facts(first), second })).toBe(later);
    expect(pairPageDate({ first, second: facts(second) })).toBe(later);
  }
  for (const r of releases) {
    expect(modelPageDate(curves(r))).toBe(leadsWithGameBench(r) ? later : modelPageDate(r));
    expect(modelPageDate(facts(r))).toBe(later);
  }
});

test("the sitemap carries those dates", () => {
  const dates = new Map(sitemap().map((entry) => [new URL(entry.url).pathname, entry.lastModified]));
  for (const pair of pairs) expect(dates.get(`/compare/${pair.slug}`)).toBe(pairPageDate(pair));
  for (const r of releases) expect(dates.get(`/models/${r.slug}`)).toBe(modelPageDate(r));
});
