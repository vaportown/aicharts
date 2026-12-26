import type { MetadataRoute } from "next";
import { entries, guide } from "@/journal/content";
import { agentPairs } from "@/lib/agents";
import { catalog, isComparable, SITE_URL } from "@/lib/catalog";
import { showsEditorTurn } from "@/lib/editor-turn";
import { board } from "@/lib/board";
import { studyDate, studyPath } from "@/lib/scenario";
import { SUBSCRIPTION_PROVIDERS, subscriptionCheckedAt } from "@/lib/subscriptions/report";
import type { ModelRelease } from "@/lib/types";

// Change these when publishing edits to the page text or the comparison method.
// A check with unchanged inputs does not move a URL's modification date.
const comparisonEdit = "2026-12-20";
const turnEdit = "2026-12-26";
const latest = (...dates: string[]) => dates.sort().at(-1)!;
const modified = (r: ModelRelease) => latest(comparisonEdit, r.modifiedOn ?? r.releaseDate);

export default function sitemap(): MetadataRoute.Sitemap {
  const updated = latest(comparisonEdit, catalog.dataset.updatedAt.slice(0, 10));
  const subDate = latest(comparisonEdit, subscriptionCheckedAt());
  const data = (path: string, date = updated) => ({ url: SITE_URL + path, lastModified: date });
  return [
    data(""), data("/models"), data("/compare"), data("/agents"), data("/api"),
    data("/effort"), data("/subscriptions", subDate),
    ...SUBSCRIPTION_PROVIDERS.map(p => data(`/subscriptions/${p.slug}`, subDate)),
    data("/calculator", turnEdit), data(studyPath, latest(studyDate, turnEdit)),
    data("/benchmarks/terminal-bench", latest(comparisonEdit, board.date)),
    ...agentPairs().map(p => data(`/agents/${p.slug}`)),
    ...catalog.releases.map(r => data(`/models/${r.slug}`, latest(modified(r), showsEditorTurn(r.slug) ? turnEdit : comparisonEdit))),
    ...catalog.pairs.filter(isComparable).map(p =>
      data(`/compare/${p.slug}`, latest(modified(p.first), modified(p.second),
        showsEditorTurn(p.first.slug, p.second.slug) ? turnEdit : comparisonEdit))),
    ...["/changelog", "/blog"].map(path => data(path, entries[0]!.date)),
    data(guide.href, latest(guide.published, comparisonEdit)),
  ];
}
