import { board } from "@/lib/board";
import { gradeNote, gradeSource, priceNote } from "@/lib/evidence";
import { formatTokens, formatUsd } from "@/lib/format";
import { effortName } from "@/lib/measures";
import type { ModelRelease, TerminalBenchRun } from "@/lib/types";

export function Provenance({ run }: { run: TerminalBenchRun }) {
  return <div className="provenance">
    <p>{gradeNote(run)} {priceNote(run)}</p>
    {run.gradeUrl && <><a href={run.gradeUrl}>Official score and trials ↗</a>{" · "}</>}
    <a href={run.sourceUrl}>Submission ↗</a>
  </div>;
}

// Match labels only for navigation. A label alone cannot establish comparable trials.
export function OtherSetups({ release }: { release: ModelRelease }) {
  const rows = board.entries.filter(entry => !entry.router && entry.model === release.name);
  const first = rows[0];
  if (!first) return null;
  return <a href={`/benchmarks/terminal-bench?scope=all#entry-${first.id}`}>
    See {rows.length} {release.name} {rows.length === 1 ? "setup" : "setups"} on the full board
  </a>;
}

export function RunDetails({ release }: { release: ModelRelease }) {
  const run = release.terminalBench;
  return <div className="run-card">
    <a href={`/models/${release.slug}`}>{release.name}</a>
    {run ? <>
      <div className="run-readout"><strong>{run.accuracy.toFixed(2)}%</strong>
        <span>{run.costPerTaskUsd !== null ? `${formatUsd(run.costPerTaskUsd)}/attempt` : "Cost withheld"}</span>
      </div>
      <p>{run.agent} · {effortName(run.effort)}</p>
      <p><a href={gradeSource(run)}>{run.successes}/{run.trials} passed</a>
        {run.originalVersion !== run.version && run.originalVersion && " · regraded"}</p>
      {run.costStatus !== "complete" && <small>{
        run.costStatus === "partial"
          ? `Board mean · ${run.pricedTrials}/${run.trials} prices visible`
          : (run.costStatus === undefined || run.costStatus === "unreviewed") && run.costPerTaskUsd !== null
            ? "Reported submission cost (unverified)"
            : "Price unavailable"
      }</small>}
      <details><summary>Run details</summary>
        <p>{run.agent} {run.agentVersion} · Terminal-Bench {run.version}
          {run.ci95 !== null && ` · 95% CI ±${run.ci95} points`}</p>
        <p>{formatTokens(run.tokensPerTask.output)} output tokens{run.minutesPerTask && ` · ${run.minutesPerTask} minutes`} per attempt.</p>
        <Provenance run={run} />
      </details>
    </> : <>
      <strong>No reviewed Terminal-Bench run</strong>
      <p>Retry comparison unavailable.</p>
      <OtherSetups release={release} />
    </>}
  </div>;
}
