import { Breadcrumbs } from "@/components/catalog/breadcrumbs";
import { Freshness } from "@/components/catalog/freshness";
import { pageMetadata } from "@/journal/content";
import { board, coverage, gradeUrl, submissionUrl } from "@/lib/board";
import { catalog } from "@/lib/catalog";
import { formatTokens, formatUsd } from "@/lib/format";
import { studyPath } from "@/lib/scenario";
import { TERMINAL_BENCH } from "@/lib/types";
import { TRIALS } from "@/lib/attempts";

const path = "/benchmarks/terminal-bench";
const title = `Terminal-Bench ${board.version} leaderboard`;
export const metadata = pageMetadata(
  `${title} | Pass rates and cost per attempt`,
  `Compare ${board.entries.length} Terminal-Bench ${board.version} setups by model, agent, effort, pass rate, and reported cost per attempt. Inspect sources and regrades.`,
  path,
);

const rows = board.entries.map((entry) => {
  const matched = Object.entries(board.matches).find(([, m]) => m.id === entry.id);
  const record = matched?.[1];
  const model = matched && catalog.find(matched[0]);
  const costState = record ? coverage(entry.totalUsd, record) : "unchecked";
  return {
    entry, record, model, costState,
    name: model?.name ?? entry.model,
    cost: entry.totalUsd === null || costState === "conflict" ? null : entry.totalUsd / TRIALS,
  };
});

export default async function TerminalBenchPage({ searchParams }: {
  searchParams: Promise<{ scope?: string; order?: string }>;
}) {
  const { scope, order } = await searchParams;
  const all = scope === "all";
  const orderBy = order === "cost" || order === "name" || order === "score-asc" || order === "cost-desc" || order === "name-desc"
    ? order : "score";
  const listed = rows.filter(({ model }) => all || model);
  const direction = orderBy.endsWith("desc") ? -1 : 1;
  listed.sort((a, b) => {
    if (orderBy.startsWith("cost")) {
      if (a.cost === null || b.cost === null) return Number(a.cost === null) - Number(b.cost === null);
      return direction * (a.cost - b.cost);
    }
    if (orderBy.startsWith("name")) return direction * a.name.localeCompare(b.name);
    return (orderBy === "score-asc" ? 1 : -1) * (a.entry.successes - b.entry.successes) || a.name.localeCompare(b.name);
  });
  const leader = listed.reduce((a, b) => a.entry.successes > b.entry.successes ? a : b);
  const href = (showAll: boolean, sort: string) => {
    const params = new URLSearchParams();
    if (showAll) params.set("scope", "all");
    if (sort !== "score") params.set("order", sort);
    return path + (params.size ? "?" + params : "");
  };
  function heading(by: string, label: string) {
    const active = orderBy.startsWith(by);
    const asc = orderBy === "score-asc" || orderBy === "cost" || orderBy === "name";
    const next = active && orderBy === by ? by + (by === "score" ? "-asc" : "-desc") : by;
    return <th scope="col" aria-sort={active ? asc ? "ascending" : "descending" : "none"}>
      <a href={href(all, next)}>{label}{active ? asc ? " ↑" : " ↓" : ""}</a>
    </th>;
  }
  return <article className="catalog-page board-page">
    <Breadcrumbs trail={[{ name: title, href: path }]} />
    <header className="page-head">
      <h1>{title}</h1>
      <p className="page-meta"><Freshness checked={board.date} /> · 66 tasks · Five attempts per task</p>
    </header>
    <p className="lead">
      {all ? "Across all measured setups" : "Among catalog runs by Anthropic, Google, and OpenAI"}, <a href={gradeUrl(leader.entry.id)}>{leader.name}</a> in {leader.entry.agent} had the highest pass rate at <strong>{leader.entry.accuracy.toFixed(2)}%</strong> ({leader.entry.successes}/{TRIALS}).
      {leader.entry.router && " This entry is a router and can choose between models."}
    </p>
    <nav className="scope-tabs" aria-label="Leaderboard coverage">
      <a aria-current={!all ? "page" : undefined} href={href(false, orderBy)}>Catalog · {Object.keys(board.matches).length}</a>
      <a aria-current={all ? "page" : undefined} href={href(true, orderBy)}>All measured setups · {board.entries.length}</a>
    </nav>
    <section>
      <h2 className="sr-only">Terminal-Bench {board.version} results</h2>
      <p className="legend">{all ? "Includes alternative agents, model providers, effort settings, and routers." : "One reviewed run per model, including superseded releases."} Prices use the board total divided by attempts. Partial means some line items are missing. Other providers’ prices have not been audited here.</p>
      <table className="board-table">
        <thead><tr>{heading("name", "Model")}{heading("score", "Passed")}{heading("cost", "USD / attempt")}</tr></thead>
        <tbody>{listed.map(({ entry, model, name, cost, record, costState }) =>
          <tr key={entry.id} id={`entry-${entry.id}`}>
            <th scope="row">
              <a href={model ? `/models/${model.slug}` : gradeUrl(entry.id)}>{name}</a>
              {entry.router && " (router)"}
              <span>{entry.agent} · {entry.effort}</span>
              {all && <span>{entry.lab}</span>}
            </th>
            <td>
              <strong>{entry.accuracy.toFixed(2)}%</strong>
              <span>{entry.successes}/{TRIALS}</span>
              <details>
                <summary>Details</summary>
                <div>95% CI ±{entry.ci95} points. Board date {entry.date}.
                  {record && <> Agent {record.agentVersion}. {formatTokens(Math.round(record.outputTokens / TRIALS))} output tokens per attempt.
                    {record.originalGrade !== board.version && ` Regraded from ${record.originalGrade} (${record.originalSuccesses} passes).`}
                    {record.tableSuccesses !== entry.successes && ` Trial table shows ${record.tableSuccesses} passes. Task comparison withheld.`}
                    {" "}<a href={submissionUrl(record.file)} aria-label={`${name} submission`}>Submission</a>.</>}
                  {" "}<a href={gradeUrl(entry.id)}>Score and trials</a>.
                </div>
              </details>
            </td>
            <td>{cost === null ? "Withheld" : formatUsd(cost)}
              <span>{costState === "complete" ? "330/330" : costState === "partial" ? `Partial · ${record!.pricedTrials}/330` : costState === "conflict" ? "Totals differ" : "Board only"}</span>
            </td>
          </tr>)}
        </tbody>
      </table>
    </section>
    <section>
      <h2>What does Terminal-Bench measure?</h2>
      <p>Each row is a setup doing 66 tasks in a terminal. Changing the agent or effort can affect the score.
        The 4.1 board <a href={TERMINAL_BENCH.releaseNotesUrl}>regraded earlier attempts</a>. A regrade changes how a result is judged without adding new attempts.</p>
      <p><a href={TERMINAL_BENCH.url}>Official board</a> · <a href={studyPath}>Retry or switch?</a> · <a href="/agents">Compare agents</a> · <a href="/compare">Compare models</a></p>
    </section>
  </article>;
}
