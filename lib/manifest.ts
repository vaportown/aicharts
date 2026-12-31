import { BENCHMARK_SNAPSHOTS, BENCHMARK_SOURCES } from "./benchmark-snapshots";
import { CHART_BENCHMARKS } from "./benchmarks";
import { board, boardPath } from "./board";
import { dataset, SITE_URL } from "./catalog";
import { feedPath } from "./model-index";
import { localPath, vapor } from "./coding-models";
import { studyDate, studyPath } from "./scenario";
import { harnessWindowsDataset, subscriptionCheckedAt } from "./subscriptions/report";
import type { SnapshotBenchmarkId } from "./types";

/** Discovery metadata for explorer extracts whose raw rows stay with the publisher. */
export const manifest = {
  schemaVersion: 1,
  modelIndex: {
    url: SITE_URL + "/api/models", feed: SITE_URL + feedPath, local: SITE_URL + localPath,
    vaporVersion: vapor.version, reviewedOn: vapor.reviewedOn,
  },
  releaseCatalog: {
    url: SITE_URL + "/api/releases", checkedAt: dataset.checkedAt, updatedAt: dataset.updatedAt,
    sources: dataset.sources.map(({id, url, licenseUrl, covers}) => ({id, url, licenseUrl, covers})),
  },
  terminalBench: {
    version: board.version, reviewedOn: board.date, submissionsRevision: board.sha,
    setups: board.entries.length, matchedReleases: Object.keys(board.matches).length,
    url: SITE_URL + boardPath, unit: "attempt", priceBasis: "Board total divided by trials. Check costStatus and pricedTrials.",
    study: {
      date: studyDate, url: SITE_URL + studyPath,
      counts: SITE_URL + boardPath + "/counts.csv", pairs: SITE_URL + boardPath + "/pairs.csv",
    },
  },
  explorerSnapshots: (Object.keys(BENCHMARK_SOURCES) as SnapshotBenchmarkId[]).map(id => {
    const source = BENCHMARK_SOURCES[id];
    const rows = Object.values(BENCHMARK_SNAPSHOTS[id].runs);
    const info = CHART_BENCHMARKS[id];
    return {
      id, label: info.label, source: source.url, reference: source.referenceUrl, snapshotDate: source.date,
      models: rows.length, settings: rows.flat().length, score: info.scoreLabel,
      priceBasis: info.costLabel, unit: info.workload, method: info.description,
      settingsUrl: SITE_URL + "/effort?bench=" + id,
    };
  }),
  subscriptions: {
    url: SITE_URL + "/api/subscriptions",
    page: SITE_URL + "/subscriptions",
    schema: harnessWindowsDataset.schema,
    asOf: subscriptionCheckedAt(harnessWindowsDataset),
    windows: harnessWindowsDataset.windows.length,
    method: "Anonymous per-harness weekly usage meters paired with API-equivalent dollars from Vapor Trail, alongside SemiAnalysis monthly estimates.",
  },
};
