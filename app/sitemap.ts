import type { MetadataRoute } from "next";
import { reports } from "@/lib/device-reports";
import localBenchmarks from "@/data/local-benchmarks.json";
import { metrics, qualityPath, workloads } from "@/lib/local-quality";
import { entries, guide } from "@/journal/content";
import { agentPairs } from "@/lib/agents";
import { catalog, isComparable, SITE_URL } from "@/lib/catalog";
import { board } from "@/lib/board";
import { studyDate, studyPath } from "@/lib/scenario";
import type { ModelRelease } from "@/lib/types";

// Change these when publishing edits to the page text or the comparison method.
// A check with unchanged inputs does not move a URL's modification date.
const comparisonEdit = "2026-12-20";
const deviceEdit = "2026-12-20";
const latest = (...dates: string[]) => dates.sort().at(-1)!;
const modified = (r: ModelRelease) => latest(comparisonEdit, r.modifiedOn ?? r.releaseDate);

export default function sitemap(): MetadataRoute.Sitemap {
  const updated = latest(comparisonEdit, catalog.dataset.updatedAt.slice(0, 10));
  const data = (path: string, date = updated) => ({ url: SITE_URL + path, lastModified: date });
  const devices = latest(localBenchmarks.date, deviceEdit);
  return [
    data(""), data("/models"), data("/compare"), data("/agents"), data("/api"),
    data("/effort"), data("/calculator", comparisonEdit), data(studyPath, studyDate),
    data("/benchmarks/terminal-bench", latest(comparisonEdit, board.date)),
    data("/local", devices), data("/local/mobile", "2026-11-20"),
    data("/local/devices", localBenchmarks.date),
    ...reports.map(r => data("/local/devices/" + r.slug, devices)),
    ...workloads.flatMap(w => metrics(w).map(m => data(qualityPath(w, m), devices))),
    ...agentPairs().map(p => data(`/agents/${p.slug}`)),
    ...catalog.releases.map(r => data(`/models/${r.slug}`, modified(r))),
    ...catalog.pairs.filter(isComparable).map(p =>
      data(`/compare/${p.slug}`, latest(modified(p.first), modified(p.second)))),
    ...["/changelog", "/blog"].map(path => data(path, entries[0]!.date)),
    data(guide.href, latest(guide.published, comparisonEdit)),
  ];
}
