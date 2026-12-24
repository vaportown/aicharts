import { ProviderLogo } from "@/components/brand-icon";
import { Breadcrumbs } from "@/components/catalog/breadcrumbs";
import { Freshness } from "@/components/catalog/freshness";
import { SubscriptionMeter } from "@/components/catalog/subscription-meter";
import { pageMetadata } from "@/journal/content";
import { catalog } from "@/lib/catalog";
import {
  benchmarkForWindow,
  cappedWindows,
  dominantModelParts,
  formatCalls,
  formatMultiple,
  formatPct,
  formatPlanMeta,
  formatShare,
  fullMeters,
  harnessWindowsDataset,
  latestMeasuredWeekly,
  longDate,
  meterLabel,
  providerBrand,
  providerSummaryCards,
  qualifyingWindows,
  shortDay,
  subscriptionCheckedAt,
  windowMonthlyProjection,
  windowSpan,
} from "@/lib/subscriptions/report";
import { SEMIANALYSIS_BENCHMARKS, subscriptionModelLabel, subscriptionStudy } from "@/lib/subscriptions/study";
import { thirtyDays, usd, weeklyProjection } from "@/lib/subscriptions/weekly-meter";

const path = "/subscriptions";
const checkedAt = subscriptionCheckedAt(harnessWindowsDataset);

export const metadata = pageMetadata(
  "AI coding subscription benchmarks | Measured weekly allowances vs API cost",
  "Compare real measured API-equivalent value for Claude Max & Ultra, ChatGPT Pro (Codex), and Google AI Ultra (Antigravity) against SemiAnalysis estimates.",
  path,
);

export default function SubscriptionsPage() {
  const dataset = harnessWindowsDataset;
  const cards = providerSummaryCards(dataset);
  const { rows: measuredRows, fellBackCount } = latestMeasuredWeekly(dataset);
  const full = fullMeters(dataset);
  const qualifying = qualifyingWindows(dataset);
  const capped = cappedWindows(dataset);
  const claudeMixed = weeklyProjection(subscriptionStudy.claude.mixed);
  const claudeFable = weeklyProjection(subscriptionStudy.claude.fable);
  const topFull = [...full].sort((a, b) => (b.floorUsd ?? 0) - (a.floorUsd ?? 0))[0] ?? null;
  const maxSemiApi = Math.max(...SEMIANALYSIS_BENCHMARKS.map((r) => r.api));

  return (
    <article className="catalog-page sub-page">
      <Breadcrumbs trail={[{ name: "Subscriptions", href: path }]} />

      <header className="page-head">
        <h1>AI coding subscription benchmarks</h1>
        <p className="page-meta">
          <Freshness checked={checkedAt} /> · Claude Code, Codex, and Antigravity ·{" "}
          <a href="/api/subscriptions">JSON API</a>
        </p>
      </header>

      <p className="lead">
        How much API-priced coding work fits inside a flat-rate monthly subscription before the weekly usage meter resets?
        We pair real local usage meter readings from{" "}
        <a href="https://github.com/vaportown/vapor-trail">Vapor Trail</a> with API list rates and compare them against{" "}
        <a href={subscriptionStudy.benchmark.source}>SemiAnalysis monthly value estimates</a>.
        {topFull?.floorUsd != null && (
          <>
            {" "}Across {full.length} completed weekly meters (0% to 100%), the highest single-week API value directly tied to one
            account was <strong className="mono">{usd(topFull.floorUsd)}</strong> ({topFull.harness} on {topFull.plan},{" "}
            {windowSpan(topFull)}).
          </>
        )}
      </p>

      {/* Provider deep-dive cards */}
      <section aria-labelledby="providers-heading">
        <h2 id="providers-heading">Compare by provider</h2>
        <div className="sub-cards">
          {cards.map(({ meta, harnessesTracked, fullCount, topFullText, maxBenchmark }) => (
            <a key={meta.slug} href={`/subscriptions/${meta.slug}`} className="sub-card">
              <div className="sub-card__head">
                <ProviderLogo provider={meta.brandProvider} size={18} />
                <strong>{meta.name}</strong>
              </div>
              <p className="sub-card__plan">{meta.planHeadline}</p>
              <dl className="sub-card__stats">
                <div>
                  <dt>SemiAnalysis max</dt>
                  <dd className="mono">
                    {usd(maxBenchmark.api)}/mo ({formatMultiple(maxBenchmark.api, maxBenchmark.fee)})
                  </dd>
                </div>
                <div>
                  <dt>Live accounts</dt>
                  <dd className="mono">
                    {harnessesTracked > 0 ? `${harnessesTracked} tracked · ${fullCount} full` : "Partial readings"}
                  </dd>
                </div>
                {topFullText && (
                  <div>
                    <dt>Peak 1-week min</dt>
                    <dd className="mono">{topFullText}</dd>
                  </div>
                )}
              </dl>
              <span className="sub-card__cta">Inspect {meta.name} limits →</span>
            </a>
          ))}
        </div>
      </section>

      {/* SemiAnalysis reference benchmark table */}
      <section aria-labelledby="semianalysis-heading">
        <h2 id="semianalysis-heading">SemiAnalysis monthly value estimates</h2>
        <p className="sub-note">
          Published <time dateTime={subscriptionStudy.benchmark.asOf}>{longDate(subscriptionStudy.benchmark.asOf)}</time> assuming
          full utilization of each plan’s limits at standard API text rates.{" "}
          <a href={subscriptionStudy.benchmark.source}>Source post</a> ·{" "}
          <a href={subscriptionStudy.benchmark.snapshot}>Rate snapshot</a>.
        </p>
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
              {SEMIANALYSIS_BENCHMARKS.map((row) => {
                const modelSlug = row.model.replace(/\./g, "-");
                const hasPage = Boolean(catalog.find(modelSlug));
                const pct = Math.max(8, Math.round((row.api / maxSemiApi) * 100));
                return (
                  <tr key={`${row.plan}-${row.model}`}>
                    <th scope="row" className="nowrap">
                      <span className="sub-inline-lab">
                        <ProviderLogo provider={row.provider} size={15} />
                        <span>{row.plan}</span>
                      </span>
                      <span className="sub-cell-sub">{usd(row.fee)}/mo</span>
                    </th>
                    <td className="nowrap">
                      {hasPage ? <a href={`/models/${modelSlug}`}>{row.modelLabel}</a> : row.modelLabel}
                    </td>
                    <td className="mono num">
                      <span className="sub-valbar">
                        <span className="sub-valbar__track" aria-hidden="true">
                          <span
                            className={`sub-valbar__fill sub-valbar__fill--${row.provider}`}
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

      {/* Live measured weekly window per account */}
      <section aria-labelledby="live-windows-heading">
        <h2 id="live-windows-heading">Measured weekly windows (live)</h2>
        <p className="sub-note">
          Most recent measured weekly cycle per anonymous account as of{" "}
          <time dateTime={checkedAt}>{longDate(checkedAt)}</time> (UTC). <strong>API value (min)</strong> counts only API-priced
          calls directly tied to that account; unassigned calls are excluded, so actual subscription yield is at least this high.
        </p>
        {measuredRows.length > 0 ? (
          <>
            <div className="table-scroll">
              <table className="sub-table">
                <thead>
                  <tr>
                    <th scope="col">Account &amp; plan</th>
                    <th scope="col" className="num">API value (min)</th>
                    <th scope="col" className="num">Weekly meter</th>
                    <th scope="col">Cycle</th>
                    <th scope="col">Primary model</th>
                  </tr>
                </thead>
                <tbody>
                  {measuredRows.map((w) => {
                    const brand = providerBrand(w.provider);
                    const model = dominantModelParts(w);
                    const meterPct = Math.max(0, Math.min(100, Math.round(w.usedEnd)));
                    return (
                      <tr key={`${w.harness}-${w.resetsAt}`}>
                        <th scope="row">
                          <span className="sub-inline-lab">
                            <ProviderLogo provider={brand} size={15} />
                            <span>{w.harness}</span>
                          </span>
                          <span className="sub-cell-sub">{formatPlanMeta(w.plan, w.feeUsd)}</span>
                        </th>
                        <td className="mono num">
                          <span className="sub-cell-main">{usd(w.floorUsd ?? 0)}</span>
                          <span className="sub-cell-sub">{formatCalls(w.calls)}</span>
                        </td>
                        <td className="num">
                          <span className="sub-gauge">
                            <span className="sub-gauge__track" aria-hidden="true">
                              <span
                                className={`sub-gauge__fill sub-gauge__fill--${brand}`}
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
                          <span className="sub-cell-main">{model.label}</span>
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
            {fellBackCount > 0 && (
              <p className="sub-note">
                {fellBackCount} {fellBackCount === 1 ? "account has" : "accounts have"} a freshly opened cycle with no captured
                calls or meter movement yet, so their previous completed cycle is shown above. All {dataset.windows.length} raw
                windows are available in the provider pages and <a href="/api/subscriptions">JSON API</a>.
              </p>
            )}
          </>
        ) : (
          <p className="sub-note">No live weekly windows published yet.</p>
        )}
      </section>

      {/* Full-window estimates */}
      <section aria-labelledby="estimates-heading">
        <h2 id="estimates-heading">Qualifying full-window projections</h2>
        <p className="sub-note">
          We only project a partial meter to 100% when cleanly attributed spans cover at least{" "}
          <strong>{dataset.qualifyingMovementPp} percentage points</strong> of meter movement (bounding rounding error) and a
          model-group cap saw calls from that group alone.
        </p>
        {qualifying.length > 0 ? (
          <div className="table-scroll">
            <table className="sub-table">
              <thead>
                <tr>
                  <th scope="col">Account &amp; meter</th>
                  <th scope="col">Cycle</th>
                  <th scope="col" className="num">Full week est.</th>
                  <th scope="col" className="num">30-day est.</th>
                  <th scope="col">vs. SemiAnalysis</th>
                </tr>
              </thead>
              <tbody>
                {qualifying.map((w) => {
                  const brand = providerBrand(w.provider);
                  const proj = windowMonthlyProjection(w);
                  const bench = benchmarkForWindow(w);
                  const model = dominantModelParts(w);
                  return (
                    <tr key={`${w.harness}-${w.meter}-${w.resetsAt}`}>
                      <th scope="row">
                        <span className="sub-inline-lab">
                          <ProviderLogo provider={brand} size={15} />
                          <span>{w.harness}</span>
                        </span>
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
                      <td className="nowrap">
                        {bench && proj ? (
                          <>
                            <span className="sub-cell-main">{(proj.monthUsd / bench.api).toFixed(2)}× of SemiAnalysis</span>
                            <span className="sub-cell-sub">
                              vs {usd(bench.api)} ({subscriptionModelLabel(bench.model)})
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="sub-cell-main">{model.label}</span>
                            {model.sharePct != null && <span className="sub-cell-sub">{model.sharePct}% of calls</span>}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="sub-note">No live window has met the {dataset.qualifyingMovementPp} percentage-point attribution threshold yet.</p>
        )}
        {capped.length > 0 && (
          <p className="sub-note">
            Note: {capped.map((w) => `${w.harness} (${windowSpan(w)})`).join(", ")} spent almost the entire week on a model with its
            own separate group cap, so the overall weekly meter could not fill on that model alone; see its model-group meter instead.
          </p>
        )}
      </section>

      {/* Weekly totals by provider */}
      <section aria-labelledby="weekly-totals-heading">
        <h2 id="weekly-totals-heading">Weekly totals by provider</h2>
        <p className="sub-note">
          Combined API value across all tracked accounts per UTC week (overall weekly meters only, so calls are never double-counted).
        </p>
        <div className="table-scroll">
          <table className="sub-table">
            <thead>
              <tr>
                <th scope="col">Week of</th>
                <th scope="col">Provider</th>
                <th scope="col" className="num">Accounts</th>
                <th scope="col" className="num">API value (min)</th>
                <th scope="col" className="num">Clean-span share</th>
              </tr>
            </thead>
            <tbody>
              {[...dataset.weeks].reverse().map((w) => (
                <tr key={`${w.week}-${w.provider}`}>
                  <th scope="row" className="mono nowrap">{shortDay(w.week)}</th>
                  <td className="nowrap">
                    <span className="sub-inline-lab">
                      <ProviderLogo provider={providerBrand(w.provider)} size={15} />
                      <span>{w.provider}</span>
                    </span>
                  </td>
                  <td className="mono num">{w.harnesses}</td>
                  <td className="mono num"><strong>{usd(w.floorUsd)}</strong></td>
                  <td className="mono num">
                    <span className="sub-cell-main">{formatShare(w.cleanShare)}</span>
                    <span className="sub-cell-sub">
                      {w.cleanMovementPp} / {w.movementPp} pp
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Interactive calculator */}
      <SubscriptionMeter />

      {/* December 2026 baseline study */}
      <section aria-labelledby="december-study-heading">
        <h2 id="december-study-heading">December 2026 field study baseline</h2>
        <p className="sub-note">
          Measured across 1.90 million model calls indexed between November 5 and December 13, 2026:
        </p>
        <div className="table-scroll">
          <table className="sub-table">
            <thead>
              <tr>
                <th scope="col">Subscription</th>
                <th scope="col">Workload</th>
                <th scope="col" className="num">Full week API</th>
                <th scope="col" className="num">30-day est.</th>
                <th scope="col" className="num">Cache read</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">
                  <span className="sub-inline-lab">
                    <ProviderLogo provider="anthropic" size={15} />
                    <span>Claude Ultra</span>
                  </span>
                  <span className="sub-cell-sub">$200/mo</span>
                </th>
                <td className="nowrap">
                  <span className="sub-cell-main">Opus 5.5 + Fable 5.2</span>
                  <span className="sub-cell-sub">{subscriptionStudy.claude.dates}</span>
                </td>
                <td className="mono num"><strong>{usd(subscriptionStudy.claude.mixed.apiUsd)}</strong></td>
                <td className="mono num">
                  <span className="sub-cell-main">{usd(claudeMixed.monthUsd)}</span>
                  <span className="sub-cell-sub">{formatMultiple(claudeMixed.monthUsd, 200)} fee</span>
                </td>
                <td className="mono num">{subscriptionStudy.claude.mixed.cachePct}%</td>
              </tr>
              <tr>
                <th scope="row">
                  <span className="sub-inline-lab">
                    <ProviderLogo provider="anthropic" size={15} />
                    <span>Claude Ultra</span>
                  </span>
                  <span className="sub-cell-sub">$200/mo · Fable cap</span>
                </th>
                <td className="nowrap">
                  <span className="sub-cell-main">Fable 5.2 (hit cap at 51% overall)</span>
                  <span className="sub-cell-sub">{subscriptionStudy.claude.dates}</span>
                </td>
                <td className="mono num"><strong>{usd(subscriptionStudy.claude.fable.apiUsd)}</strong></td>
                <td className="mono num">
                  <span className="sub-cell-main">{usd(claudeFable.monthUsd)}</span>
                  <span className="sub-cell-sub">{formatMultiple(claudeFable.monthUsd, 200)} fee</span>
                </td>
                <td className="mono num">{subscriptionStudy.claude.fable.cachePct}%</td>
              </tr>
              {subscriptionStudy.codex.windows.map((row) => {
                const lo = row.apiUsd[0]!;
                const hi = row.apiUsd[row.apiUsd.length - 1]!;
                return (
                  <tr key={`${row.plan}-${row.dates}`}>
                    <th scope="row">
                      <span className="sub-inline-lab">
                        <ProviderLogo provider="openai" size={15} />
                        <span>ChatGPT {row.plan}</span>
                      </span>
                      <span className="sub-cell-sub">{usd(row.feeUsd)}/mo</span>
                    </th>
                    <td className="nowrap">
                      <span className="sub-cell-main">{row.model}</span>
                      <span className="sub-cell-sub">{row.dates}</span>
                    </td>
                    <td className="mono num">
                      <strong>{lo === hi ? usd(lo) : `${usd(lo)}–${usd(hi)}`}</strong>
                    </td>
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
                    <td className="mono num">{row.cachePct != null ? `${row.cachePct}%` : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="sub-note">
          Antigravity on Google AI Ultra ($200) had partial primary-meter readings of 14.97 pp ({usd(299.59)}) and 4.20 pp ({usd(82.96)}),
          averaging {usd(20.01, 2)} and {usd(19.75, 2)} per percentage point (95.5% cache read across 26,377 calls). Live Codex totals
          include subagent calls attributed to their parent harness, whereas the December Codex study excluded subagents.
        </p>
      </section>

      <section aria-labelledby="method-heading">
        <h2 id="method-heading">Method &amp; privacy</h2>
        <p className="sub-note">
          Every published file contains only anonymous account letters, plan tiers, dates, meter readings, call counts, and API-equivalent
          dollars. No prompts, transcripts, account emails, or provider hashes leave the local machine. Download the complete dataset at{" "}
          <a href="/api/subscriptions">/api/subscriptions</a> or inspect how{" "}
          <a href="https://vapor.town/blog/measuring-ai-subscription-subsidies">Vapor Trail prices transcripts and prompt-cache tiers</a>.
        </p>
      </section>
    </article>
  );
}
