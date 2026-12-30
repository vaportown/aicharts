import type { ReleasePair } from "./catalog";
import { showsEditorTurn } from "./editor-turn";
import type { ModelRelease } from "./types";

/*
 * When a model or comparison page last changed, for the sitemap. A check that
 * finds the same facts does not move a date, and neither do curve results that
 * both kinds of page leave out. A comparison takes the later date of its two
 * models, so a fact that only model pages show, such as a cached price, moves it.
 */

// Change these when publishing edits to the page text or the comparison method.
export const comparisonEdit = "2026-12-20";
export const turnEdit = "2026-12-26";

export const latest = (...dates: string[]) => dates.sort().at(-1)!;

const shownDate = (r: ModelRelease) => r.pageModifiedOn ?? r.modifiedOn ?? r.releaseDate;

export function modelPageDate(r: ModelRelease): string {
  return latest(showsEditorTurn(r.slug) ? turnEdit : comparisonEdit, shownDate(r));
}

export function pairPageDate({ first, second }: Pick<ReleasePair, "first" | "second">): string {
  return latest(
    showsEditorTurn(first.slug, second.slug) ? turnEdit : comparisonEdit,
    shownDate(first),
    shownDate(second),
  );
}
