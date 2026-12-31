import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import ComparePage, { generateMetadata as compareMetadata } from "@/app/(catalog)/compare/[pair]/page";
import ModelPage, { generateMetadata as modelMetadata } from "@/app/(catalog)/models/[slug]/page";
import sitemap from "@/app/sitemap";
import { changeDates } from "../scripts/refresh-data";
import { catalog, isComparable } from "./catalog";
import { showsEditorTurn } from "./editor-turn";
import { comparisonEdit, modelPageDate, pairPageDate, turnEdit } from "./page-dates";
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

const later = "2099-01-01";

test("curve and cached price changes date only the pages they change", async () => {
  const before = await renderPages();
  const originals = releases.map((r) => ({ ...r }));

  /** Edits every release, and compares the pages that change with the pages a refresh would date. */
  async function changedPages(edit: (r: ModelRelease) => Partial<ModelRelease>): Promise<string[]> {
    try {
      for (const r of releases) Object.assign(r, edit(r));
      const after = await renderPages();
      const changed = [...before.keys()].filter((path) => before.get(path) !== after.get(path));
      const refreshed = new Map(releases.map((r, i) => {
        // A new common date supersedes separate dates from earlier refreshes.
        const { comparisonModifiedOn, editorTurnModifiedOn, ...current } = r;
        return [r.slug, { ...current, ...changeDates(r, originals[i], later) }];
      }));
      const dated = [
        ...pairs.filter(({ first, second }) => pairPageDate({
          first: refreshed.get(first.slug)!, second: refreshed.get(second.slug)!,
        }) === later).map((p) => `/compare/${p.slug}`),
        ...releases.filter((r) => modelPageDate(refreshed.get(r.slug)!) === later).map((r) => `/models/${r.slug}`),
      ];
      expect(changed).toEqual(dated);
      return changed;
    } finally {
      releases.forEach((r, i) => Object.assign(r, originals[i]));
    }
  }

  // Digits that the model's tables round off do not move the date.
  const unseen = await changedPages(({ gameBench, cursorBench }) => {
    return {
      ...(gameBench && {
        gameBench: gameBench.map((row) => ({
          ...row,
          score: Number(row.score.toFixed(1)) + 0.001,
        })),
      }),
      ...(cursorBench && {
        cursorBench: cursorBench.map((row) => ({ ...row, score: Number(row.score.toFixed(1)) + 0.001 })),
      }),
    };
  });
  expect(unseen).toEqual([]);

  const rescored = await changedPages(({ gameBench, cursorBench }) => ({
    ...(gameBench && { gameBench: gameBench.map((row) => ({ ...row, score: row.score + 1 })) }),
    ...(cursorBench && { cursorBench: cursorBench.map(row => ({ ...row, score: row.score / 2, costPerTaskUsd: row.costPerTaskUsd * 3 })) }),
  }));
  expect(rescored).toEqual(releases.filter(r => r.gameBench?.length || r.cursorBench?.length).map((r) => `/models/${r.slug}`));

  const cache = await changedPages(({ pricing }) => pricing
    ? { pricing: { ...pricing, cachedInputPer1M: (pricing.cachedInputPer1M ?? 0) + 0.1 } } : {});
  expect(cache.some((url) => url.startsWith("/compare/"))).toBe(true);
  expect(cache.filter((url) => url.startsWith("/compare/")).length).toBeLessThan(pairs.length);
}, 60_000);

test("a page takes the latest date of what it shows", () => {
  const record = (r: ModelRelease): ModelRelease => ({ ...r, modifiedOn: later });
  const shown = (r: ModelRelease): ModelRelease => ({
    ...record(r), pageModifiedOn: later, comparisonModifiedOn: undefined, editorTurnModifiedOn: undefined,
  });
  for (const pair of pairs) {
    const { first, second } = pair;
    expect(pairPageDate({ first: record(first), second: record(second) })).toBe(pairPageDate(pair));
    expect(pairPageDate({ first: shown(first), second })).toBe(later);
    expect(pairPageDate({ first, second: shown(second) })).toBe(later);
  }
  for (const r of releases) {
    expect(modelPageDate(record(r))).toBe(modelPageDate(r));
    expect(modelPageDate(shown(r))).toBe(later);
  }
});

test("no page is dated before an edit to its text or method", () => {
  const edits = (showsTurn: boolean) => (showsTurn ? [comparisonEdit, turnEdit] : [comparisonEdit]);
  for (const pair of pairs) {
    const date = pairPageDate(pair);
    expect(edits(showsEditorTurn(pair.first.slug, pair.second.slug)).filter((edit) => edit > date)).toEqual([]);
  }
  for (const r of releases) {
    const date = modelPageDate(r);
    expect(edits(showsEditorTurn(r.slug)).filter((edit) => edit > date)).toEqual([]);
  }
});

test("the sitemap carries those dates", () => {
  const dates = new Map(sitemap().map((entry) => [new URL(entry.url).pathname, entry.lastModified]));
  for (const pair of pairs) expect(dates.get(`/compare/${pair.slug}`)).toBe(pairPageDate(pair));
  for (const r of releases) expect(dates.get(`/models/${r.slug}`)).toBe(modelPageDate(r));
});
