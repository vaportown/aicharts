import type { Metadata } from "next";
import { ProviderLogo } from "@/components/brand-icon";
import { Freshness } from "@/components/catalog/freshness";
import { studyPath } from "@/lib/scenario";
import { Breadcrumbs } from "@/components/catalog/breadcrumbs";
import { JsonLd } from "@/components/catalog/json-ld";
import { FrontierStar } from "@/components/frontier-stars";
import { pageMetadata } from "@/journal/content";
import { bestEpoch, catalog, effortName } from "@/lib/catalog";
import { changes, feedPath, modelIndex, modelPath, models } from "@/lib/model-index";
import { localPath, stable, vapor } from "@/lib/coding-models";
import { formatFullDate, formatPrice, formatScore, formatShortDate, formatUsd } from "@/lib/format";
import { priceTerms } from "@/lib/pricing";
import type { ModelRelease } from "@/lib/types";
import "./models.css";

const listed = models.filter(m => m.kind === "listing");
const recent = models.filter(m => m.status !== "unconfirmed" && m.status !== "superseded").slice(0, 4);
const description = `Track releases and price changes for ${models.length} AI models. See Terminal-Bench scores, cost per attempt, and local coding models that fit your machine.`;
export const metadata: Metadata = {
  ...pageMetadata("New AI models, benchmark scores, and API prices | aicharts", description, "/models"),
  alternates: { canonical: "/models", types: { "application/rss+xml": feedPath } },
};

function Updates() {
  return <div className="model-updates">
    {([["Latest releases", recent, "releaseDate"], ["Other updates", changes.filter(m => !recent.includes(m)).slice(0, 4), "modifiedOn"]] as const)
      .map(([title, items, date]) => <section key={title}>
        <h2>{title}</h2>
        <ul>{items.map(m => <li key={m.slug}>
          <a href={modelPath(m.slug)}>{m.name}</a><time dateTime={m[date]}>{formatShortDate(m[date])}</time>
        </li>)}</ul>
      </section>)}
  </div>;
}

function HostedListings() {
  if (!listed.length) return null;
  return <section aria-labelledby="listings">
    <h2 id="listings">OpenRouter listings</h2>
    <p>These models have matching entries on models.dev. We can show a price before there’s a score.
      A dash means we haven’t matched a Terminal-Bench run. Each score belongs to the named agent.</p>
    <div className="table-scroll" role="region" aria-labelledby="hosted-prices" tabIndex={0}>
      <table className="data-table model-table">
        <caption id="hosted-prices">OpenRouter prices in US dollars per million tokens, newest release first.</caption>
        <thead><tr><th scope="col">Model</th><th scope="col">Released</th>
          <th scope="col">Input</th><th scope="col">Output</th><th scope="col">Price date</th><th scope="col">Terminal-Bench</th></tr></thead>
        <tbody>{listed.map(m => {
          const run = m.terminalBench;
          return <tr key={m.slug}>
            <th scope="row"><a className="model-link" href={modelPath(m.slug)}>{m.name}</a>
              <span className="cell-note">{m.lab}</span>
            </th>
            <td data-label="Released"><time dateTime={m.releaseDate}>{formatFullDate(m.releaseDate)}</time></td>
            <td data-label="Input per 1M">{formatPrice(m.pricing.inputPer1M)}</td>
            <td data-label="Output per 1M">{formatPrice(m.pricing.outputPer1M)}</td>
            <td data-label="Price date"><time dateTime={m.pricing.asOf}>{formatFullDate(m.pricing.asOf)}</time>
              {m.status === "unconfirmed" && <span className="cell-note">Unconfirmed</span>}</td>
            <td data-label="Terminal-Bench">{run ? <>{formatScore(run.accuracy, "%")}
              <span className="cell-note">{run.version} · {run.agent} · {run.effort}</span></> : "—"}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>
  </section>;
}

function ModelTable({
  id,
  caption,
  releases,
  superseded = false,
}: Readonly<{ id: string; caption: string; releases: readonly ModelRelease[]; superseded?: boolean }>) {
  return (
    <div className="table-scroll" role="region" aria-labelledby={id} tabIndex={0}>
      <table className="data-table model-table">
        <caption id={id}>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Model</th>
            <th scope="col">Released</th>
            <th scope="col">Terminal-Bench</th>
            <th scope="col">Cost per attempt</th>
            <th scope="col">MirrorCode</th>
            <th scope="col">In/out per 1M</th>
            <th scope="col">{superseded ? "Replaced by" : "Frontier"}</th>
          </tr>
        </thead>
        <tbody>
          {releases.map((release) => {
            const run = release.terminalBench;
            const mirror = bestEpoch(release, "mirrorCode");
            const next = catalog.successorOf(release);
            const terms = release.pricing && priceTerms(release.pricing);
            return (
              <tr key={release.slug}>
                <th scope="row">
                  <a className="model-link" href={`/models/${release.slug}`}>
                    <ProviderLogo provider={release.provider} size={14} />
                    {release.name}
                  </a>
                </th>
                <td data-label="Release">
                  <time dateTime={release.releaseDate}>{formatFullDate(release.releaseDate)}</time>
                </td>
                <td data-label="Terminal-Bench">
                  {run ? formatScore(run.accuracy, "%") : "—"}
                  {run && <span className="cell-note">{run.version} · {run.agent} · {effortName(run.effort)}</span>}
                </td>
                <td data-label="Per attempt">
                  {run?.costPerTaskUsd != null ? formatUsd(run.costPerTaskUsd) : "—"}
                  {run?.costStatus === "partial" && <span className="cell-note">Board mean · {run.pricedTrials}/{run.trials} priced</span>}
                  {run?.costStatus === "conflict" && <span className="cell-note">Conflicting totals</span>}
                </td>
                <td data-label="MirrorCode">
                  {mirror ? formatScore(mirror.score, "%") : "—"}
                  {mirror && <span className="cell-note">{effortName(mirror.effort)}</span>}
                </td>
                <td data-label="Input/output per 1M">
                  {release.pricing
                    ? `${formatPrice(release.pricing.inputPer1M)}/${formatPrice(release.pricing.outputPer1M)}`
                    : "—"}
                  {terms && <span className="cell-note cell-note--terms">{terms[0]!.toUpperCase() + terms.slice(1)}</span>}
                </td>
                <td data-label={superseded ? "Replaced by" : "Frontier"}>
                  {superseded ? (
                    next ? (
                      <a href={`/models/${next.slug}`}>{next.name}</a>
                    ) : (
                      "—"
                    )
                  ) : catalog.liveFrontier.has(release.slug) ? (
                    <FrontierStar size={9} />
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function ModelsPage() {
  const sameChannel = vapor.channel === "stable" && vapor.version === stable.version;
  const both = models.filter(m => m.openCode?.stable && m.openCode.prerelease);
  const older = models.filter(m => m.openCode?.stable && !m.openCode.prerelease);
  const newer = models.filter(m => m.openCode?.prerelease && !m.openCode.stable);
  return (
    <article className="catalog-page">
      <Breadcrumbs trail={[{ name: "Models", href: "/models" }]} />
      <header className="page-head">
        <h1>AI models</h1>
        <p className="page-meta">
          <span>{models.length} models · {new Set(models.map(m => m.lab)).size} labs</span>
          <a href={feedPath}>Follow updates by RSS</a>
          <a href="/api/models">Get the data</a>
        </p>
      </header>
      <p className="lead">
        Compare API prices and coding scores, or <a href={localPath}>find a local OpenCode model</a> by memory, free disk space, and tool access.
      </p>
      <Updates />
      <details className="opencode-models" id="opencode">
        <summary>Which paid models does Vapor suggest for OpenCode?</summary>
        <p>These suggestions come from{" "}
          {sameChannel
            ? <a href={vapor.source}>Vapor {vapor.version} stable</a>
            : <><a href={stable.source}>Vapor {stable.version} stable</a> and{" "}
                <a href={vapor.source}>{vapor.version} {vapor.channel}</a></>}
          . Run <code>vapor --version</code> to check your release
          and <code>vapor opencode status</code> to see its suggestions.{" "}
          <a href={vapor.setup}>Set up OpenCode</a></p>
        {(sameChannel
          ? [[`Vapor ${vapor.version} stable`, older]] as const
          : [["Both versions", both], [stable.version + " only", older], [vapor.version + " only", newer]] as const)
          .map(([label, rows]) => rows.length > 0 && <div key={label}>
            <h3>{label}</h3>
            <ul>{rows.map(r => <li key={r.slug}><a href={modelPath(r.slug)}>{r.name}</a></li>)}</ul>
          </div>)}
      </details>
      <p className="onward">{listed.length > 0 && <><a href="#listings">OpenRouter listings</a>{" · "}</>}
        <a href="#current">Benchmark catalog</a>{" · "}<a href="/compare">Compare two models</a>
      </p>
      <HostedListings />
      <section aria-labelledby="current">
        <h2 id="current">Benchmark catalog</h2>
        <p className="page-meta">
          <span>{catalog.current.length} current · {catalog.superseded.length} superseded</span>
          <Freshness checked={catalog.dataset.checkedAt ?? catalog.dataset.snapshotDate} changed={catalog.dataset.updatedAt} />
        </p>
        <p>A star marks a setup on the cost frontier. No other current setup beats its score
          at the same or lower board mean. Some means include attempts without visible prices.</p>
        <p><a href="/effort">Compare effort settings</a>{" · "}
          <a href={studyPath}>Inspect failures across 12 coding setups</a></p>
        <ModelTable
          id="current-caption"
          caption="Current releases, newest first. MirrorCode is Epoch AI's best score for the model alone."
          releases={catalog.current}
        />
      </section>
      {catalog.superseded.length > 0 && (
        <section aria-labelledby="superseded">
          <h2 id="superseded">Superseded models</h2>
          <ModelTable
            id="superseded-caption"
            caption="Releases their lab has replaced. Their pages stay up for comparison."
            releases={catalog.superseded}
            superseded
          />
        </section>
      )}
      <p className="page-action">
        <a href="/compare">Compare two models</a>
      </p>
      <JsonLd data={{
        "@context": "https://schema.org", "@type": "CollectionPage", name: "AI models", description,
        url: modelIndex.url, dateModified: changes[0]!.modifiedOn,
        mainEntity: { "@type": "ItemList", name: "Latest releases", itemListElement: recent.map((r, i) => ({
          "@type": "ListItem", position: i + 1, name: r.name, url: r.url,
        })) },
      }} />
    </article>
  );
}
