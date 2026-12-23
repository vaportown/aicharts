import { notFound } from "next/navigation";
import { ProviderLogo } from "@/components/brand-icon";
import { Breadcrumbs } from "@/components/catalog/breadcrumbs";
import { Freshness } from "@/components/catalog/freshness";
import { pageMetadata } from "@/journal/content";
import {
  dominantModelSummary,
  formatMultiple,
  formatPct,
  formatShare,
  getSubscriptionProvider,
  harnessWindowsDataset,
  latestWeekly,
  longDate,
  meterLabel,
  qualifyingWindows,
  SUBSCRIPTION_PROVIDERS,
  subscriptionCheckedAt,
  windowMonthlyProjection,
  windowSpan,
} from "@/lib/subscriptions/report";
import { SEMIANALYSIS_BENCHMARKS, subscriptionStudy } from "@/lib/subscriptions/study";
import { thirtyDays, usd, weeklyProjection } from "@/lib/subscriptions/weekly-meter";

export function generateStaticParams() {
  return SUBSCRIPTION_PROVIDERS.map((p) => ({ provider: p.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const meta = getSubscriptionProvider(provider);
  if (!meta) return {};
  return pageMetadata(`${meta.title} | aicharts`, meta.description, `/subscriptions/${meta.slug}`);
}

export default async function SubscriptionProviderPage({ params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const meta = getSubscriptionProvider(provider);
  if (!meta) notFound();

  const dataset = harnessWindowsDataset;
  const checkedAt = subscriptionCheckedAt(dataset);
  const latest = latestWeekly(dataset).filter((w) => w.provider === meta.harnessProvider);
  const allWindows = dataset.windows
    .filter((w) => w.provider === meta.harnessProvider && !w.superseded)
    .sort((a, b) => b.end.localeCompare(a.end) || a.harness.localeCompare(b.harness));
  const qualifying = qualifyingWindows(dataset).filter((w) => w.provider === meta.harnessProvider);
  const benchmarks = SEMIANALYSIS_BENCHMARKS.filter((r) => r.provider === meta.brandProvider);
  const others = SUBSCRIPTION_PROVIDERS.filter((p) => p.slug !== meta.slug);

  const claudeMixed = weeklyProjection(subscriptionStudy.claude.mixed);
  const claudeFable = weeklyProjection(subscriptionStudy.claude.fable);
  const googleFirst = weeklyProjection(subscriptionStudy.google.primary[0]);
  const googleSecond = weeklyProjection(subscriptionStudy.google.primary[1]);

  return (
    <article className="catalog-page sub-page">
      <Breadcrumbs
        trail={[
          { name: "Subscriptions", href: "/subscriptions" },
          { name: meta.name, href: `/subscriptions/${meta.slug}` },
        ]}
      />

      <header className="page-head">
        <div className="sub-provider-head">
          <ProviderLogo provider={meta.brandProvider} size={28} />
          <h1>{meta.title}</h1>
        </div>
        <p className="page-meta">
          <Freshness checked={checkedAt} /> · {meta.planHeadline} ·{" "}
          <a href="/api/subscriptions">JSON API</a>
        </p>
      </header>

      <p className="lead">{meta.description}</p>

      <section aria-labelledby="provider-semianalysis">
        <h2 id="provider-semianalysis">SemiAnalysis reference estimates</h2>
        <div className="table-scroll">
          <table className="board-table">
            <thead>
              <tr>
                <th scope="col">Plan</th>
                <th scope="col">Model</th>
                <th scope="col" className="align-right">Fee / mo</th>
                <th scope="col" className="align-right">Est. API value / mo</th>
                <th scope="col" className="align-right">Value ÷ fee</th>
              </tr>
            </thead>
            <tbody>
              {benchmarks.map((row) => (
                <tr key={`${row.plan}-${row.model}`}>
                  <th scope="row">{row.plan}</th>
                  <td>{row.modelLabel}</td>
                  <td className="mono align-right">{usd(row.fee)}</td>
                  <td className="mono align-right"><strong>{usd(row.api)}</strong></td>
                  <td className="mono align-right">{formatMultiple(row.api, row.fee)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="provider-live">
        <h2 id="provider-live">Live {meta.name} weekly windows</h2>
        {allWindows.length > 0 ? (
          <>
            <p className="sub-note">
              Data as of <time dateTime={checkedAt}>{longDate(checkedAt)}</time> (UTC). Tracking {latest.length}{" "}
              {latest.length === 1 ? "harness" : "harnesses"} ({allWindows.length} recorded weekly windows).
            </p>
            <div className="table-scroll">
              <table className="board-table">
                <thead>
                  <tr>
                    <th scope="col">Harness</th>
                    <th scope="col">Meter</th>
                    <th scope="col">Plan</th>
                    <th scope="col">Dates</th>
                    <th scope="col" className="align-right">Used</th>
                    <th scope="col" className="align-right">Priced floor</th>
                    <th scope="col" className="align-right">Attributed</th>
                    <th scope="col">Primary model</th>
                  </tr>
                </thead>
                <tbody>
                  {allWindows.map((w) => (
                    <tr key={`${w.harness}-${w.meter}-${w.resetsAt}`}>
                      <th scope="row">{w.harness}</th>
                      <td>{meterLabel(w.meter)}</td>
                      <td>{w.plan}</td>
                      <td>
                        {windowSpan(w)}
                        {w.open && <span className="sub-badge">Open</span>}
                      </td>
                      <td className="mono align-right">
                        {formatPct(w.usedStart)} → {formatPct(w.usedEnd)}
                      </td>
                      <td className="mono align-right">
                        <strong>{w.floorUsd != null ? usd(w.floorUsd) : "—"}</strong>
                      </td>
                      <td className="mono align-right">{formatShare(w.cleanShare)}</td>
                      <td>{dominantModelSummary(w)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <p className="sub-note">
            No weekly {meta.name} windows are published in the live feed yet. See the December study readings below.
          </p>
        )}

        {qualifying.length > 0 && (
          <>
            <h3>Qualifying full-window projections</h3>
            <div className="table-scroll">
              <table className="board-table">
                <thead>
                  <tr>
                    <th scope="col">Harness</th>
                    <th scope="col">Meter</th>
                    <th scope="col">Dates</th>
                    <th scope="col" className="align-right">Measured</th>
                    <th scope="col" className="align-right">Full week est.</th>
                    <th scope="col" className="align-right">30-day est.</th>
                  </tr>
                </thead>
                <tbody>
                  {qualifying.map((w) => {
                    const proj = windowMonthlyProjection(w);
                    return (
                      <tr key={`q-${w.harness}-${w.meter}-${w.resetsAt}`}>
                        <th scope="row">{w.harness}</th>
                        <td>{meterLabel(w.meter)}</td>
                        <td>{windowSpan(w)}</td>
                        <td className="mono align-right">{w.cleanMovementPp} pp</td>
                        <td className="mono align-right"><strong>{usd(w.estimateUsd!)}</strong></td>
                        <td className="mono align-right">
                          {proj ? `${usd(proj.monthUsd)}${proj.multiple ? ` (${proj.multiple})` : ""}` : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <section aria-labelledby="provider-december">
        <h2 id="provider-december">December 2026 field study findings</h2>
        {meta.slug === "claude" && (
          <p className="sub-note">
            From {subscriptionStudy.claude.dates}, two $200 Claude Ultra subscriptions hit 100% on different meters: a mixed Opus 5.5 +
            Fable 5.2 workload reached <strong>{usd(subscriptionStudy.claude.mixed.apiUsd)}</strong> ({usd(claudeMixed.monthUsd)}/30d,{" "}
            {formatMultiple(claudeMixed.monthUsd, 200)}, {subscriptionStudy.claude.mixed.cachePct}% cache reads) on the overall weekly
            meter, while a Fable-only subscription hit the Fable weekly cap at <strong>{usd(subscriptionStudy.claude.fable.apiUsd)}</strong>{" "}
            ({usd(claudeFable.monthUsd)}/30d) with only {subscriptionStudy.claude.fable.overallEnd}% used overall.
          </p>
        )}
        {meta.slug === "codex" && (
          <div className="table-scroll">
            <table className="board-table">
              <thead>
                <tr>
                  <th scope="col">Plan</th>
                  <th scope="col">Dates</th>
                  <th scope="col">Model</th>
                  <th scope="col" className="align-right">Full week API</th>
                  <th scope="col" className="align-right">30-day est.</th>
                </tr>
              </thead>
              <tbody>
                {subscriptionStudy.codex.windows.map((row) => {
                  const lo = row.apiUsd[0]!;
                  const hi = row.apiUsd[row.apiUsd.length - 1]!;
                  return (
                    <tr key={`${row.plan}-${row.dates}`}>
                      <th scope="row">ChatGPT {row.plan} ({usd(row.feeUsd)})</th>
                      <td>{row.dates}</td>
                      <td>{row.model}</td>
                      <td className="mono align-right"><strong>{lo === hi ? usd(lo) : `${usd(lo)}–${usd(hi)}`}</strong></td>
                      <td className="mono align-right">
                        {lo === hi ? usd(thirtyDays(lo)) : `${usd(thirtyDays(lo))}–${usd(thirtyDays(hi))}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {meta.slug === "antigravity" && (
          <p className="sub-note">
            Antigravity reports separate weekly quota meters per model group via <code>/usage</code>. Across{" "}
            {subscriptionStudy.google.calls.toLocaleString("en-US")} calls ({subscriptionStudy.google.cachePct}% cache read), two partial
            primary-meter intervals measured <strong>{usd(googleFirst.perPoint, 2)}/pt</strong> (14.97 pp, Dec 9–11) and{" "}
            <strong>{usd(googleSecond.perPoint, 2)}/pt</strong> (4.20 pp, Dec 12–13) on Google AI Ultra ($200). Neither covered a full
            meter, so Antigravity is kept out of full-week rankings until a full window qualifies.
          </p>
        )}
      </section>

      <section aria-labelledby="provider-sources">
        <h2 id="provider-sources">Sources</h2>
        <ul className="source-list">
          {meta.sources.map(([label, href]) => (
            <li key={href}>
              <a href={href} target="_blank" rel="noopener noreferrer">{label}</a>
            </li>
          ))}
        </ul>
        <p className="sub-note">
          <a href="/subscriptions">← All subscription benchmarks</a> ·{" "}
          {others.map((other, idx) => (
            <span key={other.slug}>
              {idx > 0 && " · "}
              <a href={`/subscriptions/${other.slug}`}>{other.name}</a>
            </span>
          ))}
        </p>
      </section>
    </article>
  );
}
