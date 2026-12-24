import { ProviderLogo } from "@/components/brand-icon";
import { catalog } from "@/lib/catalog";
import { formatCompactUsd, type SubscriptionAggregate } from "@/lib/subscriptions/aggregate";
import { usd } from "@/lib/subscriptions/weekly-meter";

interface Props {
  rows: readonly SubscriptionAggregate[];
  linkToProvider?: boolean;
}

function axisCeiling(rows: readonly SubscriptionAggregate[]): number {
  let max = 12_000;
  for (const r of rows) {
    if (r.highMonthlyUsd > max) max = r.highMonthlyUsd;
    if (r.semiAnalysisMonthlyUsd && r.semiAnalysisMonthlyUsd > max) max = r.semiAnalysisMonthlyUsd;
  }
  // Round up to a clean multiple of $10k (or $15k for smaller provider-only ranges)
  // so axis ticks are always evenly spaced and never collide.
  if (max <= 15_000) return Math.ceil(max / 5000) * 5000;
  return Math.ceil(max / 10_000) * 10_000;
}

function tickValues(maxUsd: number): number[] {
  const step = maxUsd <= 15_000 ? 5000 : 10_000;
  const ticks: number[] = [];
  for (let v = 0; v <= maxUsd; v += step) ticks.push(v);
  return ticks;
}

const BRAND_CSS_VAR: Record<SubscriptionAggregate["brandProvider"], string> = {
  anthropic: "var(--brand-anthropic)",
  openai: "var(--brand-openai)",
  google: "var(--brand-google)",
  deepseek: "var(--brand-deepseek)",
  moonshot: "var(--brand-moonshot)",
  zai: "var(--brand-zai)",
  qwen: "var(--brand-qwen)",
};

export function SubscriptionComparisonTable({ rows, linkToProvider = true }: Props) {
  const maxUsd = axisCeiling(rows);
  const ticks = tickValues(maxUsd);
  const padX = 7;
  const plotW = 192;
  const innerW = plotW - padX * 2;
  const xFor = (val: number) => padX + Math.max(0, Math.min(1, val / maxUsd)) * innerW;

  return (
    <div className="sub-comp">
      <div className="sub-plot-legend" aria-label="Chart legend">
        <span className="sub-plot-legend__item">
          <svg width="26" height="12" viewBox="0 0 26 12" aria-hidden="true">
            <line x1="2" y1="6" x2="24" y2="6" stroke="var(--fg-muted)" strokeWidth="2" />
            <line x1="2" y1="3" x2="2" y2="9" stroke="var(--fg-muted)" strokeWidth="1.5" />
            <line x1="24" y1="3" x2="24" y2="9" stroke="var(--fg-muted)" strokeWidth="1.5" />
            <circle cx="13" cy="6" r="3.8" fill="var(--fg)" />
          </svg>
          <span>Measured average ± error bar</span>
        </span>
        <span className="sub-plot-legend__item">
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <polygon points="7,2 12,7 7,12 2,7" fill="var(--surface)" stroke="var(--fg)" strokeWidth="1.7" />
          </svg>
          <span>SemiAnalysis monthly estimate</span>
        </span>
      </div>

      <div className="table-scroll">
        <table className="sub-table sub-table--comp">
          <thead>
            <tr>
              <th scope="col">Plan &amp; model</th>
              <th scope="col" className="num">Measured / mo</th>
              <th scope="col" className="sub-plot-col">
                <div className="sub-plot-axis" style={{ width: `${plotW}px` }} aria-hidden="true">
                  {ticks.map((t) => {
                    const leftPct = (xFor(t) / plotW) * 100;
                    return (
                      <span
                        key={t}
                        className="sub-plot-axis__tick"
                        style={{ left: `${leftPct}%` }}
                      >
                        {t === 0 ? "$0" : `$${t / 1000}k`}
                      </span>
                    );
                  })}
                </div>
                <span className="sr-only">Measured monthly API value vs SemiAnalysis (0 to {formatCompactUsd(maxUsd)})</span>
              </th>
              <th scope="col" className="num">vs. SemiAnalysis</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const color = BRAND_CSS_VAR[r.brandProvider];
              const xLow = xFor(r.lowMonthlyUsd);
              const xMean = xFor(r.monthlyUsd);
              const xHigh = xFor(r.highMonthlyUsd);
              const xSemi = r.semiAnalysisMonthlyUsd != null ? xFor(r.semiAnalysisMonthlyUsd) : null;
              const modelSlug = r.model.replace(/\./g, "-");
              const hasModelPage = Boolean(catalog.find(modelSlug));
              const ratioText = r.ratioToSemiAnalysis != null ? `${r.ratioToSemiAnalysis.toFixed(2)}×` : "—";
              const semiSub =
                r.semiAnalysisMonthlyUsd != null
                  ? r.semiAnalysisExact
                    ? `of ${formatCompactUsd(r.semiAnalysisMonthlyUsd)}`
                    : `of ${formatCompactUsd(r.semiAnalysisMonthlyUsd)} (${r.semiAnalysisModelLabel?.replace(/^(Claude|Gemini|GPT-)\s*/, "") ?? "prior"})`
                  : "No estimate";

              return (
                <tr key={r.id}>
                  <th scope="row">
                    <span className="sub-row-title">
                      <span className="sub-inline-lab">
                        <ProviderLogo provider={r.brandProvider} size={15} />
                        {linkToProvider ? (
                          <a href={`/subscriptions/${r.providerSlug}`} className="sub-plan-link">
                            {r.plan}
                          </a>
                        ) : (
                          <span>{r.plan}</span>
                        )}
                      </span>
                      {r.confidence === "early" && <span className="sub-pill sub-pill--warn">Early</span>}
                      {r.confidence === "partial" && <span className="sub-pill">Partial</span>}
                    </span>
                    <span className="sub-cell-sub">
                      {hasModelPage && r.modelLabel !== "Gemini 4 Neon & Carbon" ? (
                        <a href={`/models/${modelSlug}`} className="sub-sub-link">
                          {r.modelLabel}
                        </a>
                      ) : (
                        r.modelLabel
                      )}{" "}
                      · {usd(r.feeUsd)}/mo
                    </span>
                    <span className="sub-cell-meta">
                      {r.variantNote && r.variantNote !== "Early" ? `${r.variantNote} · ` : ""}
                      {r.sampleSummary}
                    </span>
                  </th>
                  <td className="mono num">
                    <span className="sub-cell-main">{usd(r.monthlyUsd)}</span>
                    <span className="sub-cell-sub">
                      {formatCompactUsd(r.lowMonthlyUsd)}–{formatCompactUsd(r.highMonthlyUsd)}
                    </span>
                    <span className="sub-cell-meta">{r.multiple.toFixed(0)}× plan fee</span>
                  </td>
                  <td className="sub-plot-col">
                    <svg
                      className="sub-plot-svg"
                      width={plotW}
                      height="30"
                      viewBox={`0 0 ${plotW} 30`}
                      role="img"
                      aria-label={`${r.plan} ${r.modelLabel}: measured ${usd(r.monthlyUsd)} per month (${usd(r.lowMonthlyUsd)} to ${usd(r.highMonthlyUsd)})${r.semiAnalysisMonthlyUsd ? `, SemiAnalysis ${usd(r.semiAnalysisMonthlyUsd)}` : ""}`}
                    >
                      <title>
                        {r.plan} ({r.modelLabel}): measured {usd(r.monthlyUsd)}/mo (range {usd(r.lowMonthlyUsd)}–{usd(r.highMonthlyUsd)}/mo)
                        {r.semiAnalysisMonthlyUsd ? ` vs SemiAnalysis ${usd(r.semiAnalysisMonthlyUsd)}/mo` : ""}
                      </title>
                      {/* Subtle reference gridlines */}
                      {ticks.map((t) => (
                        <line
                          key={t}
                          x1={xFor(t)}
                          y1="2"
                          x2={xFor(t)}
                          y2="28"
                          stroke="var(--border)"
                          strokeWidth="1"
                          strokeDasharray={t === 0 ? undefined : "2 2"}
                        />
                      ))}
                      {/* Baseline track */}
                      <line x1={padX} y1="15" x2={plotW - padX} y2="15" stroke="var(--border)" strokeWidth="1" />
                      {/* Error bar whisker + end caps */}
                      <line x1={xLow} y1="15" x2={xHigh} y2="15" stroke={color} strokeWidth="2.5" strokeLinecap="round" opacity="0.7" />
                      <line x1={xLow} y1="10.5" x2={xLow} y2="19.5" stroke={color} strokeWidth="1.6" strokeLinecap="round" opacity="0.85" />
                      <line x1={xHigh} y1="10.5" x2={xHigh} y2="19.5" stroke={color} strokeWidth="1.6" strokeLinecap="round" opacity="0.85" />
                      {/* SemiAnalysis diamond marker */}
                      {xSemi != null && (
                        <polygon
                          points={`${xSemi},9.5 ${xSemi + 5.5},15 ${xSemi},20.5 ${xSemi - 5.5},15`}
                          fill="var(--surface)"
                          stroke="var(--fg)"
                          strokeWidth="1.75"
                        />
                      )}
                      {/* Measured average dot */}
                      <circle cx={xMean} cy="15" r="4.5" fill={color} stroke="var(--surface)" strokeWidth="1.25" />
                    </svg>
                  </td>
                  <td className="mono num">
                    <span className={r.ratioToSemiAnalysis != null ? "sub-cell-main" : "sub-cell-muted"}>
                      {ratioText}
                    </span>
                    <span className="sub-cell-sub">{semiSub}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
