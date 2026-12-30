import type { Metadata } from "next";
import { ProviderLogo } from "@/components/brand-icon";
import { Freshness } from "@/components/catalog/freshness";
import { studyPath } from "@/lib/scenario";
import { Breadcrumbs } from "@/components/catalog/breadcrumbs";
import { FrontierStar } from "@/components/frontier-stars";
import { pageMetadata } from "@/journal/content";
import { bestEpoch, catalog, effortName } from "@/lib/catalog";
import { formatFullDate, formatPrice, formatScore, formatUsd } from "@/lib/format";
import { priceTerms } from "@/lib/pricing";
import { PROVIDERS, type ModelRelease } from "@/lib/types";

export const metadata: Metadata = pageMetadata(
  "AI models | Terminal-Bench scores, cost per attempt, and API prices",
  `Every model release aicharts tracks from OpenAI, Anthropic, and Google, with Terminal-Bench scores, cost per attempt, Epoch AI scores and API prices. ${catalog.current.length} current, ${catalog.superseded.length} superseded.`,
  "/models",
);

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
  const byLab = Object.values(PROVIDERS).map((lab) => ({
    lab,
    count: catalog.current.filter((r) => r.provider === lab.id).length,
  }));
  return (
    <article className="catalog-page">
      <Breadcrumbs trail={[{ name: "Models", href: "/models" }]} />
      <header className="page-head">
        <h1>Models</h1>
        <p className="page-meta">
          <span>
            {catalog.current.length} current · {catalog.superseded.length} superseded
          </span>
          <Freshness checked={catalog.dataset.checkedAt ?? catalog.dataset.snapshotDate} changed={catalog.dataset.updatedAt} />
        </p>
      </header>
      <p className="lead">
        {byLab.map(({ lab, count }) => `${lab.name} (${count} current)`).join(", ")}.
        A star marks a setup on the cost frontier. No other current setup beats its score
        at the same or lower board mean. Some means include attempts without visible prices.
      </p>
      <p className="onward"><a href="/compare">Compare two models</a>{" · "}
        <a href="/effort">Compare effort settings</a>{" · "}
        <a href={studyPath}>Inspect failures across 12 coding setups</a>
      </p>
      <section aria-labelledby="current">
        <h2 id="current">Current models</h2>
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
    </article>
  );
}
