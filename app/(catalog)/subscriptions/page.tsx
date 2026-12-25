import { ProviderLogo } from "@/components/brand-icon";
import { Breadcrumbs } from "@/components/catalog/breadcrumbs";
import { Freshness } from "@/components/catalog/freshness";
import { SubscriptionComparisonTable } from "@/components/catalog/subscription-comparison-table";
import { SubscriptionMeter } from "@/components/catalog/subscription-meter";
import { pageMetadata } from "@/journal/content";
import { catalog } from "@/lib/catalog";
import { computeSubscriptionAggregates, formatCompactUsd } from "@/lib/subscriptions/aggregate";
import {
  formatCalls,
  formatMultiple,
  harnessWindowsDataset,
  longDate,
  providerSummaryCards,
  subscriptionCheckedAt,
} from "@/lib/subscriptions/report";
import { SEMIANALYSIS_BENCHMARKS, subscriptionStudy } from "@/lib/subscriptions/study";
import { usd } from "@/lib/subscriptions/weekly-meter";

const path = "/subscriptions";
const checkedAt = subscriptionCheckedAt(harnessWindowsDataset);

export const metadata = pageMetadata(
  "AI coding subscription benchmarks | Measured monthly API value vs SemiAnalysis",
  "Aggregated monthly API-equivalent value with uncertainty bars for Claude Ultra, ChatGPT Pro (Codex), and Google AI Ultra (Antigravity) compared directly against SemiAnalysis estimates.",
  path,
);

export default function SubscriptionsPage() {
  const dataset = harnessWindowsDataset;
  const aggregates = computeSubscriptionAggregates(dataset);
  const cards = providerSummaryCards(dataset);
  const maxSemiApi = Math.max(...SEMIANALYSIS_BENCHMARKS.map((r) => r.api));

  const topYield = [...aggregates].sort((a, b) => b.monthlyUsd - a.monthlyUsd)[0]!;
  const exactMatches = aggregates.filter((a) => a.semiAnalysisExact && a.ratioToSemiAnalysis != null);
  const closestToSemi = [...exactMatches].sort(
    (a, b) => Math.abs((a.ratioToSemiAnalysis ?? 1) - 1) - Math.abs((b.ratioToSemiAnalysis ?? 1) - 1),
  )[0];
  const liveCodex = aggregates.find((a) => a.id === "chatgpt-pro-200-gpt-6-3-astra");
  const fable = aggregates.find((a) => a.id === "claude-ultra-fable-5-2");
  // Model-specific caps can report the same calls as the overall weekly meter.
  const totalLiveCalls = dataset.windows
    .filter((w) => w.meter === "weekly" && !w.superseded)
    .reduce((sum, w) => sum + w.calls, 0);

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
        How much monthly API value do flat-rate coding subscriptions actually deliver under real agentic traffic? We pool every
        verified weekly cycle from{" "}
        <a href="https://github.com/vaportown/vapor-trail">Vapor Trail</a> into a single average monthly API estimate with
        uncertainty bars and compare each plan directly against{" "}
        <a href={subscriptionStudy.benchmark.source}>SemiAnalysis estimates</a>.
      </p>

      {/* Top-line KPI strip */}
      <div className="sub-kpis" role="region" aria-label="Headline figures">
        <div className="sub-kpi">
          <span className="sub-kpi__label">Highest measured yield</span>
          <span className="sub-kpi__value mono">{formatCompactUsd(topYield.monthlyUsd)}/mo</span>
          <span className="sub-kpi__sub">
            {topYield.plan} · {topYield.modelLabel} ({topYield.multiple.toFixed(0)}× fee)
          </span>
        </div>
        {closestToSemi && (
          <div className="sub-kpi">
            <span className="sub-kpi__label">Closest to SemiAnalysis</span>
            <span className="sub-kpi__value mono">{closestToSemi.ratioToSemiAnalysis!.toFixed(2)}×</span>
            <span className="sub-kpi__sub">
              {closestToSemi.plan} · {closestToSemi.modelLabel} ({formatCompactUsd(closestToSemi.monthlyUsd)} vs{" "}
              {formatCompactUsd(closestToSemi.semiAnalysisMonthlyUsd!)})
            </span>
          </div>
        )}
        <div className="sub-kpi">
          <span className="sub-kpi__label">Live traffic</span>
          <span className="sub-kpi__value mono">{formatCalls(totalLiveCalls)}</span>
          <span className="sub-kpi__sub">
            Across weekly meters through {longDate(checkedAt)}
          </span>
        </div>
      </div>

      {/* Hero comparison table with inline error-bar range plot */}
      <section aria-labelledby="comparison-heading">
        <h2 id="comparison-heading">Measured monthly API value vs. SemiAnalysis</h2>
        <p className="sub-note">
          Each point is the ratio-pooled monthly API equivalent (<code>30/7 × weekly</code>) at standard API text rates across
          non-overlapping completed weeks and cleanly attributed meter spans. Error bars combine integer meter rounding (
          <code>±√k pp</code>) and cycle-to-cycle spread.
        </p>
        <SubscriptionComparisonTable rows={aggregates} />
      </section>

      {/* Why measured values differ from SemiAnalysis */}
      <section aria-labelledby="insights-heading">
        <h2 id="insights-heading">Why real-world values differ from SemiAnalysis</h2>
        <div className="sub-insights">
          <div className="sub-insight">
            <h3>95%–99.4% prompt cache reads</h3>
            <p>
              Long coding-agent loops repeatedly re-read repository context from prompt cache. Pricing actual token mixes at API
              list rates lifts Codex Pro 200 (GPT-6.2 Astra) to <strong>2.31×</strong> SemiAnalysis even without subagents.
            </p>
          </div>
          {liveCodex && (
            <div className="sub-insight">
              <h3>Subagents on live Codex runs</h3>
              <p>
                {liveCodex.modelLabel} averages <strong>{formatCompactUsd(liveCodex.monthlyUsd)}/mo</strong> in API value.{" "}
                {liveCodex.detailNote}
              </p>
            </div>
          )}
          {fable?.ratioToSemiAnalysis != null && (
            <div className="sub-insight">
              <h3>Model-group caps split Claude Ultra</h3>
              <p>
                {fable.modelLabel} has a separate weekly cap worth an estimated <strong>{formatCompactUsd(fable.monthlyUsd)}/mo</strong>{" "}
                (<strong>{fable.ratioToSemiAnalysis.toFixed(2)}×</strong> SemiAnalysis). In the field study, it ran out at{" "}
                {subscriptionStudy.claude.fable.overallEnd}% of the overall weekly allowance.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Provider deep-dive cards */}
      <section aria-labelledby="providers-heading">
        <h2 id="providers-heading">Inspect by provider</h2>
        <div className="sub-cards">
          {cards.map(({ meta, harnessesTracked, fullCount, maxBenchmark }) => {
            const pAggs = aggregates.filter((a) => a.providerSlug === meta.slug);
            const bestAgg = [...pAggs].sort((a, b) => b.monthlyUsd - a.monthlyUsd)[0];
            return (
              <a key={meta.slug} href={`/subscriptions/${meta.slug}`} className="sub-card">
                <div className="sub-card__head">
                  <ProviderLogo provider={meta.brandProvider} size={18} />
                  <strong>{meta.name}</strong>
                </div>
                <p className="sub-card__plan">{meta.planHeadline}</p>
                <dl className="sub-card__stats">
                  {bestAgg && (
                    <div>
                      <dt>Top measured est.</dt>
                      <dd className="mono">
                        {formatCompactUsd(bestAgg.monthlyUsd)}/mo ({bestAgg.multiple.toFixed(0)}×)
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt>SemiAnalysis max</dt>
                    <dd className="mono">
                      {formatCompactUsd(maxBenchmark.api)}/mo ({formatMultiple(maxBenchmark.api, maxBenchmark.fee)})
                    </dd>
                  </div>
                  <div>
                    <dt>Raw audit log</dt>
                    <dd className="mono">
                      {harnessesTracked > 0 ? `${harnessesTracked} accounts · ${fullCount} full wks` : "2 partial spans"}
                    </dd>
                  </div>
                </dl>
                <span className="sub-card__cta">View {meta.name} breakdown →</span>
              </a>
            );
          })}
        </div>
      </section>

      {/* Full SemiAnalysis reference baseline */}
      <section aria-labelledby="semianalysis-heading">
        <h2 id="semianalysis-heading">SemiAnalysis reference baseline</h2>
        <p className="sub-note">
          All six published{" "}
          <a href={subscriptionStudy.benchmark.source}>SemiAnalysis estimates</a> (
          <time dateTime={subscriptionStudy.benchmark.asOf}>{longDate(subscriptionStudy.benchmark.asOf)}</time>,{" "}
          <a href={subscriptionStudy.benchmark.snapshot}>rate snapshot</a>) assuming full monthly utilization at standard API
          text rates.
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

      {/* Interactive self-service calculator */}
      <SubscriptionMeter />

      {/* Method & privacy */}
      <section aria-labelledby="method-heading">
        <h2 id="method-heading">Method, error bars &amp; privacy</h2>
        <p className="sub-note">
          Live windows come from local <code>vapor trail quota-windows</code> readings paired with API list prices. To avoid
          under-counting when multiple accounts run concurrently, live estimates use only <em>clean spans</em> (intervals between
          meter readings with zero unattributed calls for that provider), pooled as{" "}
          <code>Σ(USD) ÷ Σ(percentage points) × 100 × 30/7</code> and deduplicated against completed December study cycles. Error
          bars combine integer meter quantization (<code>±√k pp</code>) in quadrature with cycle-to-cycle standard error (or a
          conservative ±10% workload floor on single/partial cycles). No prompts, transcripts, account emails, or provider hashes
          ever leave the local machine; inspect the full anonymized dataset at <a href="/api/subscriptions">/api/subscriptions</a>{" "}
          or read how{" "}
          <a href="https://vapor.town/blog/measuring-ai-subscription-subsidies">Vapor Trail prices transcripts and prompt caches</a>.
        </p>
      </section>
    </article>
  );
}
