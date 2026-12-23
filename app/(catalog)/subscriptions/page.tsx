import { ProviderLogo } from "@/components/brand-icon";
import { Breadcrumbs } from "@/components/catalog/breadcrumbs";
import { Freshness } from "@/components/catalog/freshness";
import { SubscriptionMeter } from "@/components/catalog/subscription-meter";
import { pageMetadata } from "@/journal/content";
import { catalog } from "@/lib/catalog";
import {
  benchmarkForWindow,
  cappedWindows,
  dominantModelSummary,
  formatMultiple,
  formatPct,
  formatShare,
  fullMeters,
  harnessWindowsDataset,
  latestWeekly,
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
  const latest = latestWeekly(dataset);
  const full = fullMeters(dataset);
  const qualifying = qualifyingWindows(dataset);
  const capped = cappedWindows(dataset);
  const claudeMixed = weeklyProjection(subscriptionStudy.claude.mixed);
  const claudeFable = weeklyProjection(subscriptionStudy.claude.fable);
  const topFull = [...full].sort((a, b) => (b.floorUsd ?? 0) - (a.floorUsd ?? 0))[0] ?? null;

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
            {" "}Across {full.length} completed weekly meters (0% to 100%), the largest priced floor tied to a single harness was{" "}
            <strong className="mono">{usd(topFull.floorUsd)}</strong> ({topFull.harness} on {topFull.plan}, {windowSpan(topFull)}).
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
                  <dt>Live harnesses</dt>
                  <dd className="mono">
                    {harnessesTracked > 0 ? `${harnessesTracked} tracked · ${fullCount} full` : "Partial readings"}
                  </dd>
                </div>
                {topFullText && (
                  <div>
                    <dt>Top 0–100% floor</dt>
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
          <table className="board-table">
            <thead>
              <tr>
                <th scope="col">Plan</th>
                <th scope="col">Model</th>
                <th scope="col" className="align-right">Monthly fee</th>
                <th scope="col" className="align-right">Est. API value / mo</th>
                <th scope="col" className="align-right">Value ÷ fee</th>
              </tr>
            </thead>
            <tbody>
              {SEMIANALYSIS_BENCHMARKS.map((row) => {
                const modelSlug = row.model.replace(/\./g, "-");
                const hasPage = Boolean(catalog.find(modelSlug));
                return (
                  <tr key={`${row.plan}-${row.model}`}>
                    <th scope="row">
                      <span className="sub-inline-lab">
                        <ProviderLogo provider={row.provider} size={14} />
                        <span>{row.plan}</span>
                      </span>
                    </th>
                    <td>{hasPage ? <a href={`/models/${modelSlug}`}>{row.modelLabel}</a> : row.modelLabel}</td>
                    <td className="mono align-right">{usd(row.fee)}</td>
                    <td className="mono align-right"><strong>{usd(row.api)}</strong></td>
                    <td className="mono align-right">{formatMultiple(row.api, row.fee)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Live latest weekly window per harness */}
      <section aria-labelledby="live-windows-heading">
        <h2 id="live-windows-heading">Latest weekly window per harness</h2>
        <p className="sub-note">
          Live readings as of <time dateTime={checkedAt}>{longDate(checkedAt)}</time> (UTC). Each letter (e.g. Claude A, Codex B)
          represents one anonymous subscription profile tracked consistently across resets. <strong>Priced floor</strong> counts
          only API calls directly bound to that harness; unbound calls are excluded so every figure is a lower bound.
        </p>
        {latest.length > 0 ? (
          <div className="table-scroll">
            <table className="board-table">
              <thead>
                <tr>
                  <th scope="col">Harness</th>
                  <th scope="col">Plan</th>
                  <th scope="col">Dates</th>
                  <th scope="col" className="align-right">Meter used</th>
                  <th scope="col" className="align-right">Priced floor</th>
                  <th scope="col" className="align-right">Attributed</th>
                  <th scope="col">Primary model</th>
                </tr>
              </thead>
              <tbody>
                {latest.map((w) => (
                  <tr key={`${w.harness}-${w.resetsAt}`}>
                    <th scope="row">
                      <span className="sub-inline-lab">
                        <ProviderLogo provider={providerBrand(w.provider)} size={14} />
                        <span>{w.harness}</span>
                      </span>
                    </th>
                    <td>{w.plan}</td>
                    <td>
                      {windowSpan(w)}
                      {w.open && <span className="sub-badge">Open</span>}
                    </td>
                    <td className="mono align-right">
                      {formatPct(w.usedStart)} → {formatPct(w.usedEnd)}
                    </td>
                    <td className="mono align-right"><strong>{usd(w.floorUsd ?? 0)}</strong></td>
                    <td className="mono align-right">{formatShare(w.cleanShare)}</td>
                    <td>{dominantModelSummary(w)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="sub-note">No live weekly windows published yet.</p>
        )}
      </section>

      {/* Full-window estimates */}
      <section aria-labelledby="estimates-heading">
        <h2 id="estimates-heading">Qualifying full-window estimates</h2>
        <p className="sub-note">
          A window earns a full-meter extrapolation only when fully attributed spans cover at least{" "}
          <strong>{dataset.qualifyingMovementPp} percentage points</strong> of meter movement (bounding whole-point rounding error)
          and a group meter only saw calls from that model group.
        </p>
        {qualifying.length > 0 ? (
          <div className="table-scroll">
            <table className="board-table">
              <thead>
                <tr>
                  <th scope="col">Harness</th>
                  <th scope="col">Meter</th>
                  <th scope="col">Dates</th>
                  <th scope="col" className="align-right">Measured</th>
                  <th scope="col" className="align-right">Full week est.</th>
                  <th scope="col" className="align-right">30-day projection</th>
                  <th scope="col">vs. SemiAnalysis</th>
                </tr>
              </thead>
              <tbody>
                {qualifying.map((w) => {
                  const proj = windowMonthlyProjection(w);
                  const bench = benchmarkForWindow(w);
                  return (
                    <tr key={`${w.harness}-${w.meter}-${w.resetsAt}`}>
                      <th scope="row">
                        <span className="sub-inline-lab">
                          <ProviderLogo provider={providerBrand(w.provider)} size={14} />
                          <span>{w.harness}</span>
                        </span>
                        <span>{w.plan}</span>
                      </th>
                      <td>{meterLabel(w.meter)}</td>
                      <td>{windowSpan(w)}</td>
                      <td className="mono align-right">{w.cleanMovementPp} pp</td>
                      <td className="mono align-right"><strong>{usd(w.estimateUsd!)}</strong></td>
                      <td className="mono align-right">
                        {proj ? `${usd(proj.monthUsd)}${proj.multiple ? ` (${proj.multiple})` : ""}` : "—"}
                      </td>
                      <td>
                        {bench && proj
                          ? `${(proj.monthUsd / bench.api).toFixed(2)}× of ${usd(bench.api)} (${subscriptionModelLabel(bench.model)})`
                          : dominantModelSummary(w)}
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
          UTC Monday weeks across all overall weekly meters (model-group meters are excluded so calls are never double-counted).
        </p>
        <div className="table-scroll">
          <table className="board-table">
            <thead>
              <tr>
                <th scope="col">Week of</th>
                <th scope="col">Provider</th>
                <th scope="col" className="align-right">Harnesses</th>
                <th scope="col" className="align-right">Priced floor</th>
                <th scope="col" className="align-right">Attributed movement</th>
              </tr>
            </thead>
            <tbody>
              {[...dataset.weeks].reverse().map((w) => (
                <tr key={`${w.week}-${w.provider}`}>
                  <th scope="row" className="mono">{shortDay(w.week)}</th>
                  <td>
                    <span className="sub-inline-lab">
                      <ProviderLogo provider={providerBrand(w.provider)} size={14} />
                      <span>{w.provider}</span>
                    </span>
                  </td>
                  <td className="mono align-right">{w.harnesses}</td>
                  <td className="mono align-right"><strong>{usd(w.floorUsd)}</strong></td>
                  <td className="mono align-right">
                    {w.cleanMovementPp} / {w.movementPp} pp ({formatShare(w.cleanShare)})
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
          Across 1.90 million model calls indexed between November 5 and December 13, 2026:
        </p>
        <div className="table-scroll">
          <table className="board-table">
            <thead>
              <tr>
                <th scope="col">Subscription</th>
                <th scope="col">Workload &amp; dates</th>
                <th scope="col" className="align-right">Full week API</th>
                <th scope="col" className="align-right">30-day est.</th>
                <th scope="col" className="align-right">Cache read</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Claude Ultra ($200)</th>
                <td>Opus 5.5 + Fable 5.2 ({subscriptionStudy.claude.dates})</td>
                <td className="mono align-right"><strong>{usd(subscriptionStudy.claude.mixed.apiUsd)}</strong></td>
                <td className="mono align-right">{usd(claudeMixed.monthUsd)} ({formatMultiple(claudeMixed.monthUsd, 200)})</td>
                <td className="mono align-right">{subscriptionStudy.claude.mixed.cachePct}%</td>
              </tr>
              <tr>
                <th scope="row">Claude Ultra ($200)</th>
                <td>Fable 5.2 cap hit at 51% overall ({subscriptionStudy.claude.dates})</td>
                <td className="mono align-right"><strong>{usd(subscriptionStudy.claude.fable.apiUsd)}</strong></td>
                <td className="mono align-right">{usd(claudeFable.monthUsd)} ({formatMultiple(claudeFable.monthUsd, 200)})</td>
                <td className="mono align-right">{subscriptionStudy.claude.fable.cachePct}%</td>
              </tr>
              {subscriptionStudy.codex.windows.map((row) => {
                const lo = row.apiUsd[0]!;
                const hi = row.apiUsd[row.apiUsd.length - 1]!;
                return (
                  <tr key={`${row.plan}-${row.dates}`}>
                    <th scope="row">ChatGPT {row.plan} ({usd(row.feeUsd)})</th>
                    <td>{row.model} ({row.dates})</td>
                    <td className="mono align-right">
                      <strong>{lo === hi ? usd(lo) : `${usd(lo)}–${usd(hi)}`}</strong>
                    </td>
                    <td className="mono align-right">
                      {lo === hi
                        ? `${usd(thirtyDays(lo))} (${formatMultiple(thirtyDays(lo), row.feeUsd)})`
                        : `${usd(thirtyDays(lo))}–${usd(thirtyDays(hi))}`}
                    </td>
                    <td className="mono align-right">{row.cachePct != null ? `${row.cachePct}%` : "—"}</td>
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
          Every published file contains only anonymous harness letters, plan tiers, dates, meter readings, call counts, and API-equivalent
          dollars. No prompts, transcripts, account emails, or provider hashes leave the local machine. Download the complete dataset at{" "}
          <a href="/api/subscriptions">/api/subscriptions</a> or inspect how{" "}
          <a href="https://vapor.town/blog/measuring-ai-subscription-subsidies">Vapor Trail prices transcripts and prompt-cache tiers</a>.
        </p>
      </section>
    </article>
  );
}
