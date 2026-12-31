import { Breadcrumbs } from "./breadcrumbs";
import { ModelEvidence, OpenCodeSetup } from "./model-evidence";
import { turn } from "@/lib/editor-turn";
import { formatFullDate, formatPrice, formatScore } from "@/lib/format";
import type { Listing } from "@/lib/listings";
import { indexListing, modelPath } from "@/lib/model-index";

export function ListingPage({ row }: { row: Listing }) {
  const model = indexListing(row);
  const { terminalBench: run, sources } = model;
  const price = (row.inputPer1M * turn.fresh + row.outputPer1M * turn.output) / 1e6;
  return (
    <article className="catalog-page">
      <Breadcrumbs trail={[{ name: "Models", href: "/models" }, { name: row.name, href: modelPath(row.slug) }]} />
      <header className="page-head">
        <h1>{row.name}</h1>
        <p className="page-meta">
          <span>{row.lab}</span>
          <span>Released <time dateTime={row.releaseDate}>{formatFullDate(row.releaseDate)}</time></span>
          <span>Updated <time dateTime={model.modifiedOn}>{formatFullDate(model.modifiedOn)}</time></span>
          {row.openWeight && <span className="open-weight-badge">Open weights</span>}
        </p>
      </header>
      <p className="lead">{model.summary}</p>
      <dl className="stats">
        <div><dt>Input per 1M</dt><dd>{formatPrice(row.inputPer1M)}</dd></div>
        <div><dt>Output per 1M</dt><dd>{formatPrice(row.outputPer1M)}</dd></div>
        <div><dt>Context tokens</dt><dd>{row.contextTokens.toLocaleString("en-US")}</dd></div>
        <div><dt>Terminal-Bench</dt><dd>{run ? formatScore(run.accuracy, "%") : "No result"}
          {run && <span>{run.version} · {run.agent}</span>}</dd></div>
      </dl>
      <section aria-labelledby="cost">
        <h2 id="cost">How much would one request cost?</h2>
        <p>At these rates, {turn.fresh.toLocaleString("en-US")} fresh input tokens and {turn.output.toLocaleString("en-US")} output tokens
          cost <strong>{formatPrice(Number(price.toPrecision(10)))}</strong>. This estimate excludes cache charges, extra reasoning tokens, and retries.</p>
        <p>See <a href={sources.openRouter}>OpenRouter’s pricing for {row.openRouterId}</a> and{" "}
          <a href={sources.modelsDev}>the {row.lab} release on models.dev</a> for context and availability.
          Individual hosts can set different limits and prices.</p>
      </section>
      <section aria-labelledby="scores">
        <h2 id="scores">How does {row.name} score on coding tasks?</h2>
        {run ? <p>In {run.agent} with effort set to <code>{run.effort}</code>, {row.name} passed{" "}
          <a href={run.source}>{run.successes} of {run.trials} trials on Terminal-Bench {run.version}</a>{" "}
          ({formatScore(run.accuracy, "%")}). The score applies to that agent and setting. The board does not identify this OpenRouter route as the tested host.</p>
          : <p>aicharts has no reviewed Terminal-Bench run for {row.name}. Its context window and price alone cannot tell you how often it solves a task.</p>}
        <p><a href="/benchmarks/terminal-bench">See the Terminal-Bench setups</a> · <a href="/models#listings">Compare hosted prices</a></p>
      </section>
      <OpenCodeSetup route={model.openCode} localId={model.localBuilds[0]} />
      <ModelEvidence model={model} />
    </article>
  );
}
