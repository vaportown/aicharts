import type { ReleasePair } from "./catalog";
import { paidRoute, vapor } from "./coding-models";
import { showsEditorTurn, turn } from "./editor-turn";
import { compatible } from "./evidence";
import type { ModelRelease } from "./types";

/*
 * When a model or comparison page last changed, for the sitemap. A check that
 * finds the same facts does not move a date, and neither do curve results that
 * both kinds of page leave out. Only comparisons that can price an editor
 * turn show a model's cached input rate, including when a rate disappears.
 */

// Change these when publishing edits to the page text or the comparison method.
// The first covers every page. The second covers those that price an editor turn.
export const comparisonEdit = "2026-12-20";
export const turnEdit = "2026-12-26";
const codingEdit = "2026-12-31";

export const latest = (...dates: string[]) => dates.sort().at(-1)!;

const editDate = (...slugs: Parameters<typeof showsEditorTurn>) =>
  showsEditorTurn(...slugs) ? latest(comparisonEdit, turnEdit) : comparisonEdit;
const shownDate = (r: ModelRelease) => r.pageModifiedOn ?? r.modifiedOn ?? r.releaseDate;

export function modelPageDate(r: ModelRelease): string {
  return latest(editDate(r.slug), shownDate(r), paidRoute(r) ? vapor.reviewedOn : "",
    r.gameBench?.length || r.cursorBench?.length ? codingEdit : "");
}

export function pairPageDate({ first, second }: Pick<ReleasePair, "first" | "second">): string {
  const hasTurn = showsEditorTurn(first.slug, second.slug) && first.terminalBench && second.terminalBench &&
    compatible(first.terminalBench, second.terminalBench);
  const date = (r: ModelRelease) => hasTurn && (r.pricing?.maxInputTokens ?? 0) >= turn.cached + turn.fresh
    ? r.editorTurnModifiedOn ?? r.comparisonModifiedOn ?? shownDate(r) : r.comparisonModifiedOn ?? shownDate(r);
  return latest(editDate(first.slug, second.slug), date(first), date(second));
}
