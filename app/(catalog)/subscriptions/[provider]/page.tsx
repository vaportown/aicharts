import { notFound } from "next/navigation";
import { ProviderLogo } from "@/components/brand-icon";
import { Breadcrumbs } from "@/components/catalog/breadcrumbs";
import { Freshness } from "@/components/catalog/freshness";
import { pageMetadata } from "@/journal/content";
import {
  dominantModelParts,
  formatCalls,
  formatMultiple,
  formatPct,
  formatPlanMeta,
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
  const hasMultipleMeters = new Set(allWindows.map((w) => w.meter)).size > 1;
  const qualifying = qualifyingWindows(dataset).filter((w) => w.provider === meta.harnessProvider);
  const benchmarks = SEMIANALYSIS_BENCHMARKS.filter((r) => r.provider === meta.brandProvider);
  const maxBenchApi = Math.max(...benchmarks.map((r) => r.api), 1);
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
          <table className="sub-table">
            <thead>
              <tr>
                <th scope="col">Plan</th>
                <th scope="col">Model</th>
                <th scope="col" className="num">Est. API value / mo</th>
                <th scope="col" className="num">Value ÷ fee</th>
              </tr>
            </thead>
            <tbody>
              {benchmarks.map((row) => {
                const pct = Math.max(12, Math.round((row.api / maxBenchApi) * 100));
                return (
                  <tr key={`${row.plan}-${row.model}`}>
                    <th scope="row" className="nowrap">
                      <span className="sub-cell-main">{row.plan}</span>
                      <span className="sub-cell-sub">{usd(row.fee)}/mo</span>
                    </th>
                    <td className="nowrap">{row.modelLabel}</td>
                    <td className="mono num">
                      <span className="sub-valbar">
                        <span className="sub-valbar__track" aria-hidden="true">
                          <span
                            className={`sub-valbar__fill sub-valbar__fill--${meta.brandProvider}`}
                            style={{ display: "block", width: `${pct}%` }}
                          />
                        </span>
                        <strong>{usd(row.api)}</strong>
                      </span>
                    </td>
                    <td className="num">
                      <span className="sub-pill sub-pill--mult">{formatMultiple(row.api, row.fee)}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="provider-live">
        <h2 id="provider-live">All recorded {meta.name} weekly windows</h2>
        {allWindows.length > 0 ? (
          <>
            <p className="sub-note">
              Data as of <time dateTime={checkedAt}>{longDate(checkedAt)}</time> (UTC). Tracking {latest.length}{" "}
              {latest.length === 1 ? "account" : "accounts"} across {allWindows.length} recorded cycles (including model-group
              caps and open cycles).
            </p>
            <div className="table-scroll">
              <table className="sub-table">
                <thead>
                  <tr>
                    <th scope="col">{hasMultipleMeters ? "Account & meter" : "Account & plan"}</th>
                    <th scope="col" className="num">API value (min)</th>
                    <th scope="col" className="num">Weekly meter</th>
                    <th scope="col">Cycle</th>
                    <th scope="col">Primary model</th>
                  </tr>
                </thead>
                <tbody>
                  {allWindows.map((w) => {
                    const model = dominantModelParts(w);
                    const meterPct = Math.max(0, Math.min(100, Math.round(w.usedEnd)));
                    const hasFloor = w.floorUsd != null && w.calls > 0;
                    return (
                      <tr key={`${w.harness}-${w.meter}-${w.resetsAt}`}>
                        <th scope="row">
                          <span className="sub-cell-main">
                            {hasMultipleMeters ? `${w.harness} · ${meterLabel(w.meter)}` : w.harness}
                          </span>
                          <span className="sub-cell-sub">{formatPlanMeta(w.plan, w.feeUsd)}</span>
                        </th>
                        <td className="mono num">
                          {hasFloor ? (
                            <>
                              <span className="sub-cell-main">{usd(w.floorUsd!)}</span>
                              <span className="sub-cell-sub">{formatCalls(w.calls)}</span>
                            </>
                          ) : (
                            <>
                              <span className="sub-cell-muted">—</span>
                              <span className="sub-cell-sub">
                                {w.meter !== "weekly"
                                  ? `${formatCalls(w.calls)} (group cap)`
                                  : "No calls captured"}
                              </span>
                            </>
                          )}
                        </td>
                        <td className="num">
                          <span className="sub-gauge">
                            <span className="sub-gauge__track" aria-hidden="true">
                              <span
                                className={`sub-gauge__fill sub-gauge__fill--${meta.brandProvider}`}
                                style={{ display: "block", width: `${meterPct}%` }}
                              />
                            </span>
                            <span className="sub-gauge__pct">{formatPct(w.usedEnd)}</span>
                          </span>
                          {w.usedStart > 0 && (
                            <span className="sub-cell-sub">from {formatPct(w.usedStart)}</span>
                          )}
                        </td>
                        <td className="nowrap">
                          <span className="sub-date-cell">
                            <span>{windowSpan(w)}</span>
                            {w.open && <span className="sub-pill sub-pill--open">Open</span>}
                          </span>
                        </td>
                        <td className="nowrap">
                          <span className={model.label === "—" ? "sub-cell-muted" : "sub-cell-main"}>{model.label}</span>
                          {model.sharePct != null && (
                            <span className="sub-cell-sub">{model.sharePct}% of calls</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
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
              <table className="sub-table">
                <thead>
                  <tr>
                    <th scope="col">Account &amp; meter</th>
                    <th scope="col">Cycle</th>
                    <th scope="col" className="num">Full week est.</th>
                    <th scope="col" className="num">30-day est.</th>
                  </tr>
                </thead>
                <tbody>
                  {qualifying.map((w) => {
                    const proj = windowMonthlyProjection(w);
                    return (
                      <tr key={`q-${w.harness}-${w.meter}-${w.resetsAt}`}>
                        <th scope="row">
                          <span className="sub-cell-main">{w.harness}</span>
                          <span className="sub-cell-sub">
                            {w.plan} · {meterLabel(w.meter)}
                          </span>
                        </th>
                        <td className="nowrap">{windowSpan(w)}</td>
                        <td className="mono num">
                          <span className="sub-cell-main">{usd(w.estimateUsd!)}</span>
                          <span className="sub-cell-sub">{w.cleanMovementPp} pp clean span</span>
                        </td>
                        <td className="mono num">
                          {proj ? (
                            <>
                              <span className="sub-cell-main">{usd(proj.monthUsd)}</span>
                              {proj.multiple && <span className="sub-cell-sub">{proj.multiple} plan fee</span>}
                            </>
                          ) : (
                            "—"
                          )}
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
            <table className="sub-table">
              <thead>
                <tr>
                  <th scope="col">Plan</th>
                  <th scope="col">Workload</th>
                  <th scope="col" className="num">Full week API</th>
                  <th scope="col" className="num">30-day est.</th>
                </tr>
              </thead>
              <tbody>
                {subscriptionStudy.codex.windows.map((row) => {
                  const lo = row.apiUsd[0]!;
                  const hi = row.apiUsd[row.apiUsd.length - 1]!;
                  return (
                    <tr key={`${row.plan}-${row.dates}`}>
                      <th scope="row">
                        <span className="sub-cell-main">ChatGPT {row.plan}</span>
                        <span className="sub-cell-sub">{usd(row.feeUsd)}/mo</span>
                      </th>
                      <td className="nowrap">
                        <span className="sub-cell-main">{row.model}</span>
                        <span className="sub-cell-sub">{row.dates}</span>
                      </td>
                      <td className="mono num"><strong>{lo === hi ? usd(lo) : `${usd(lo)}–${usd(hi)}`}</strong></td>
                      <td className="mono num">
                        {lo === hi ? (
                          <>
                            <span className="sub-cell-main">{usd(thirtyDays(lo))}</span>
                            <span className="sub-cell-sub">{formatMultiple(thirtyDays(lo), row.feeUsd)} fee</span>
                          </>
                        ) : (
                          <span className="sub-cell-main">
                            {usd(thirtyDays(lo))}–{usd(thirtyDays(hi))}
                          </span>
                        )}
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
