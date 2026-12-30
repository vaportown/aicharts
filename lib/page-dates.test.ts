import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import ComparePage, { generateMetadata as compareMetadata } from "@/app/(catalog)/compare/[pair]/page";
import ModelPage, { generateMetadata as modelMetadata } from "@/app/(catalog)/models/[slug]/page";
import sitemap from "@/app/sitemap";
import { changeDates } from "../scripts/refresh-data";
import { catalog, isComparable } from "./catalog";
import { showsEditorTurn } from "./editor-turn";
import { leadGameBench } from "./measures";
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

test("new curve results date only the pages they change", async () => {
  const before = await renderPages();
  const originals = releases.map((r) => ({ ...r }));

  /** Edits every release, and compares the pages that change with the pages a refresh would date. */
  async function changedPages(edit: (r: ModelRelease) => Partial<ModelRelease>): Promise<string[]> {
    try {
      for (const r of releases) Object.assign(r, edit(r));
      const after = await renderPages();
      const changed = [...before.keys()].filter((path) => before.get(path) !== after.get(path));
      const moved = new Set(
        releases.filter((r, i) => changeDates(r, originals[i], later).pageModifiedOn === later).map((r) => r.slug),
      );
      const dated = [
        ...pairs.filter((p) => moved.has(p.first.slug) || moved.has(p.second.slug)).map((p) => `/compare/${p.slug}`),
        ...releases.filter((r) => moved.has(r.slug)).map((r) => `/models/${r.slug}`),
      ];
      expect(changed).toEqual(dated);
      return changed;
    } finally {
      releases.forEach((r, i) => Object.assign(r, originals[i]));
    }
  }

  // Every row but the best GameBench 2 result, which keeps its lead and changes only
  // in the digits that its page rounds off.
  const unseen = await changedPages(({ gameBench, cursorBench }) => {
    const best = Math.max(...(gameBench ?? []).map((row) => row.score));
    return {
      ...(gameBench && {
        gameBench: gameBench.map((row) => ({
          ...row,
          score: row.score === best ? Number(best.toFixed(1)) + 0.04 : row.score / 2,
        })),
      }),
      ...(cursorBench && {
        cursorBench: cursorBench.map((row) => ({ ...row, score: row.score / 2, costPerTaskUsd: row.costPerTaskUsd * 3 })),
      }),
    };
  });
  expect(unseen).toEqual([]);

  const rescored = await changedPages(({ gameBench }) => ({
    ...(gameBench && {
      gameBench: gameBench.map((row) => ({ ...row, score: row.score / 2, costPerProgramUsd: row.costPerProgramUsd * 3 })),
    }),
  }));
  expect(rescored).toEqual(releases.filter(leadGameBench).map((r) => `/models/${r.slug}`));
}, 60_000);

test("a page takes the latest date of what it shows", () => {
  const record = (r: ModelRelease): ModelRelease => ({ ...r, modifiedOn: later });
  const shown = (r: ModelRelease): ModelRelease => ({ ...record(r), pageModifiedOn: later });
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
