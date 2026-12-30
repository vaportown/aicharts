import type { ReleasePair } from "./catalog";
import { showsEditorTurn } from "./editor-turn";
import { leadsWithGameBench } from "./measures";
import type { ModelRelease } from "./types";

/*
 * When a model or comparison page last changed, for the sitemap. A date moves
 * with what the page shows: a check with unchanged inputs does not move it, and
 * neither do results the page leaves out.
 */

// Change these when publishing edits to the page text or the comparison method.
export const comparisonEdit = "2026-12-20";
export const turnEdit = "2026-12-26";

export const latest = (...dates: string[]) => dates.sort().at(-1)!;

const recordDate = (r: ModelRelease) => r.modifiedOn ?? r.releaseDate;
const factsDate = (r: ModelRelease) => r.comparisonModifiedOn ?? recordDate(r);

export function modelPageDate(r: ModelRelease): string {
  return latest(
    showsEditorTurn(r.slug) ? turnEdit : comparisonEdit,
    leadsWithGameBench(r) ? recordDate(r) : factsDate(r),
  );
}

export function pairPageDate({ first, second }: Pick<ReleasePair, "first" | "second">): string {
  return latest(
    showsEditorTurn(first.slug, second.slug) ? turnEdit : comparisonEdit,
    factsDate(first),
    factsDate(second),
  );
}
