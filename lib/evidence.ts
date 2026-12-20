import type { TerminalBenchRun } from "./types";

export function compatible(a: TerminalBenchRun, b: TerminalBenchRun) {
  return a.version === b.version && a.trials === b.trials && a.trials === 330;
}

export function completeCost(run: TerminalBenchRun) {
  return run.costPerTaskUsd !== null && run.costStatus === "complete" && run.pricedTrials === run.trials;
}

export function priceNote(run: TerminalBenchRun) {
  switch (run.costStatus) {
    case "conflict": return `Cost withheld. Visible prices total $${run.visibleCostUsd!.toFixed(2)}. The board reports $${run.reportedCostUsd!.toFixed(2)}.`;
    case "absent": return "No total reported.";
    case "partial": return `Board mean only. ${run.pricedTrials}/${run.trials} trial prices visible.`;
    case "complete": return `${run.pricedTrials}/${run.trials} trial prices agree with the total within rounding.`;
    default: return "Individual prices unverified.";
  }
}

export function gradeNote(run: TerminalBenchRun) {
  const original = run.originalVersion;
  const label = original && original !== run.version
    ? `Regraded from ${original} (${run.originalSuccesses} passes) to ${run.version} on the same attempts.`
    : `Graded on ${run.version}.`;
  return run.tableSuccesses !== undefined && run.tableSuccesses !== run.successes
    ? `${label} The trial table shows ${run.tableSuccesses} passes and the board reports ${run.successes}. Task comparisons withheld.`
    : label;
}

export function gradeSource(run: TerminalBenchRun) {
  return run.gradeUrl ?? run.sourceUrl;
}

export function stale(date: string, at = Date.now()) {
  const day = Date.parse(date);
  return !Number.isFinite(day) || at - day >= 7 * 86400000;
}
