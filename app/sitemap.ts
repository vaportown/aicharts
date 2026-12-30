import type { MetadataRoute } from "next";
import { entries, guide } from "@/journal/content";
import { agentPairs } from "@/lib/agents";
import { catalog, isComparable, SITE_URL } from "@/lib/catalog";
import { board } from "@/lib/board";
import { comparisonEdit, latest, modelPageDate, pairPageDate, turnEdit } from "@/lib/page-dates";
import { studyDate, studyPath } from "@/lib/scenario";
import { SUBSCRIPTION_PROVIDERS, subscriptionCheckedAt } from "@/lib/subscriptions/report";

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
    ...catalog.releases.map(r => data(`/models/${r.slug}`, modelPageDate(r))),
    ...catalog.pairs.filter(isComparable).map(p => data(`/compare/${p.slug}`, pairPageDate(p))),
    ...["/changelog", "/blog"].map(path => data(path, entries[0]!.date)),
    data(guide.href, latest(guide.published, comparisonEdit)),
  ];
}
