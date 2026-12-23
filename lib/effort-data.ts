import { BENCHMARK_SOURCES, withBenchmarkSnapshots } from "./benchmark-snapshots";
import { dataset } from "./catalog";
import type { EffortSet } from "./effort";
import { benchmarkEfforts } from "./pareto";
import { CURSOR_BENCH, PROVIDERS } from "./types";

const catalog = withBenchmarkSnapshots(dataset);
const games = catalog.sources.find((s) => s.id === "gamebench-2");

export const effortSets: EffortSet[] = (["cursor-bench", "argo-bench", "game-bench", "roboflow", "ironbee"] as const)
  .flatMap((benchmark) => {
    const models = catalog.releases.flatMap((r) => {
      const runs = benchmarkEfforts(r, benchmark);
      return runs.length > 1 ? [{ slug: r.slug, name: r.name, lab: PROVIDERS[r.provider].name, runs }] : [];
    });
    const source =
      benchmark === "cursor-bench"
        ? CURSOR_BENCH.url
        : benchmark === "game-bench"
          ? games?.url
          : BENCHMARK_SOURCES[benchmark].url;
    const date =
      benchmark === "cursor-bench"
        ? catalog.snapshotDate
        : benchmark === "game-bench"
          ? source?.replace(/^.*gb2-(\d{4})(\d\d)(\d\d)-.*$/, "$1-$2-$3")
          : BENCHMARK_SOURCES[benchmark].date;
    return source && date && models.length > 0 ? [{ benchmark, models, source, date }] : [];
  });
