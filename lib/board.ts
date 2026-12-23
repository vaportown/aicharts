import snapshot from "../data/terminal-bench-2026-12-20.json";
import { passAt, TRIALS, validateCounts } from "./attempts";
import type { ModelRelease, TerminalBenchRun } from "./types";

export type Entry = (typeof snapshot.entries)[number];
type Reading = (typeof snapshot.matches)[keyof typeof snapshot.matches];
export type Match = Readonly<{ [K in keyof Reading]: Reading[K] }>;
export type Board = Readonly<{
  version: string;
  date: string;
  sha: string;
  tasksDigest: string;
  entries: readonly Entry[];
  matches: Readonly<Record<string, Match>>;
}>;
export const board: Board = snapshot;
export const boardPath = `/api/terminal-bench/${board.date}`;
export const gradeUrl = (id: string) =>
  `https://hub.harborframework.com/orgs/terminal-bench/datasets/terminal-bench/5/leaderboards/4-1-0/entries/${id}`;
export const submissionUrl = (file: string) =>
  `https://github.com/harbor-framework/terminal-bench/blob/${board.sha}/leaderboard/submissions/${encodeURIComponent(file)}`;
export const entryById = new Map(board.entries.map((e) => [e.id, e]));

export function coverage(total: number | null, match: Pick<Match, "visibleCostUsd" | "pricedTrials">) {
  if (total === null) return "absent";
  // Prices are shown to the nearest cent. The total is rounded once as well.
  if (Math.abs(match.visibleCostUsd - total) > (TRIALS + 1) * 0.005 && match.pricedTrials === TRIALS) return "conflict";
  if (match.visibleCostUsd - total > (match.pricedTrials + 1) * 0.005) return "conflict";
  return match.pricedTrials === TRIALS ? "complete" : "partial";
}

function assert(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Error(`Terminal-Bench review required for ${reason}`);
}

export function validateBoard(doc: Board) {
  assert(doc.version === "4.1" && /^[0-9a-f]{40}$/.test(doc.sha) && /^[0-9a-f]{64}$/.test(doc.tasksDigest), "revision");
  const ids = new Map<string, Entry>();
  for (const entry of doc.entries) {
    const { id, successes, accuracy, totalUsd, ci95, passAt: rates } = entry;
    assert(/^[a-f0-9-]{36}$/.test(id) && !ids.has(id), `duplicate or invalid entry ${id}`);
    assert(Number.isInteger(successes) && successes >= 0 && successes <= TRIALS &&
      Math.abs(accuracy - 100 * successes / TRIALS) <= 0.00501, id);
    assert((totalUsd === null || (Number.isFinite(totalUsd) && totalUsd > 0)) && Number.isFinite(ci95) && ci95 >= 0, id);
    assert(rates.length === 4 && rates.every((p, i) => p >= (i ? rates[i - 1]! : successes / TRIALS - .000051) && p <= 1), id);
    ids.set(id, entry);
  }
  const seen = new Set<string>();
  const digests = new Set<string>();
  for (const [slug, match] of Object.entries(doc.matches)) {
    const { id, trialDigest, passes, errors, pricedTrials, visibleCostUsd, tableSuccesses } = match;
    const entry = ids.get(id);
    assert(entry && !seen.has(id) && !digests.has(trialDigest) && /^[a-f0-9]{64}$/.test(trialDigest), slug);
    seen.add(id);
    digests.add(trialDigest);
    assert(Number.isInteger(pricedTrials) && pricedTrials >= 0 && pricedTrials <= TRIALS &&
      Number.isFinite(visibleCostUsd) && visibleCostUsd >= 0, slug);
    if (!passes) {
      assert(tableSuccesses !== entry.successes && !errors, `undocumented exclusion on ${slug}`);
      continue;
    }
    const row = { passes, errors: errors ?? passes.map(() => 0) };
    validateCounts(row);
    assert(tableSuccesses === entry.successes && passes.reduce((a, b) => a + b, 0) === entry.successes, slug);
    entry.passAt.forEach((rate, i) => assert(Math.abs(passAt(row, i + 2) - rate) <= 0.000051, `${slug} pass@${i + 2}`));
  }
}

/**
 * Generate the catalog's derived fields from the reviewed study entry when one
 * exists; newer submissions on the current board version pass through directly
 * (with unverified cost status) so day-0 releases are never blocked behind a
 * manual board snapshot. Submissions from older grader versions are omitted so
 * published catalog runs always share one comparable grade.
 */
export function reviewedRun(release: ModelRelease): TerminalBenchRun | null {
  const run = release.terminalBench;
  if (!run) return null;
  const {
    gradeUrl: _g,
    reviewedOn: _r,
    originalVersion: origVer,
    originalSuccesses: origSucc,
    pricedTrials: priced,
    reportedCostUsd: reported = null,
    visibleCostUsd: visible,
    costStatus: _cs,
    tableSuccesses: _ts,
    ...base
  } = run;
  const match = board.matches[release.slug];
  if (!match) {
    if (run.version !== board.version) return null;
    return {
      ...base,
      costPerTaskUsd: reported !== null ? reported / run.trials : null,
      gradeUrl: null,
      reviewedOn: null,
      originalVersion: origVer ?? run.version,
      originalSuccesses: origSucc ?? run.successes,
      pricedTrials: priced ?? 0,
      reportedCostUsd: reported,
      visibleCostUsd: visible ?? 0,
      costStatus: reported !== null ? "unreviewed" : "absent",
      tableSuccesses: null,
    };
  }
  const entry = entryById.get(match.id);
  assert(entry && run.sourceUrl.split("/").at(-1) === match.file &&
    release.name === match.name && run.agentVersion === match.agentVersion &&
    run.agent.toLowerCase() === entry.agent.toLowerCase() && run.effort === entry.effort &&
    run.trials === TRIALS && run.tokensPerTask.output === Math.round(match.outputTokens / TRIALS) &&
    run.tokensPerTask.total === Math.round(match.totalTokens / TRIALS), release.slug);
  const costStatus = coverage(entry.totalUsd, match);
  return {
    ...base,
    version: board.version,
    accuracy: entry.accuracy,
    successes: entry.successes,
    ci95: entry.ci95,
    minutesPerTask: Math.round(match.seconds / 6) / 10,
    costPerTaskUsd: entry.totalUsd === null || costStatus === "conflict" ? null : entry.totalUsd / TRIALS,
    sourceUrl: submissionUrl(match.file),
    gradeUrl: gradeUrl(entry.id),
    reviewedOn: board.date,
    originalVersion: match.originalGrade,
    originalSuccesses: match.originalSuccesses,
    pricedTrials: match.pricedTrials,
    reportedCostUsd: entry.totalUsd,
    visibleCostUsd: match.visibleCostUsd,
    costStatus,
    tableSuccesses: match.tableSuccesses,
  };
}
