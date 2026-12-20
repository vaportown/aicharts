import { scenarioFrom, scenarioRates, percent } from "@/lib/scenario";
import { study } from "@/lib/study";

function escape(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function GET(request: Request) {
  const { state, invalid } = scenarioFrom(new URL(request.url).searchParams);
  if (invalid) return new Response("Choose two different published setups.", { status: 400 });
  const a = study.find((r) => r.slug === state.first)!;
  const b = study.find((r) => r.slug === state.other)!;
  const rates = scenarioRates(a, b, state);
  const chart = [a, b].map((row, i) => {
    const rate = i ? rates.right : rates.left;
    const text = i ? rates.rightName : rates.leftName;
    return `<g transform="translate(32,${124 + i * 102})">
      <text font-size="21" font-weight="bold">${escape(text)}</text>
      <text x="776" text-anchor="end" font-size="23" font-weight="bold">${percent(rate)}</text>
      <rect width="776" y="14" height="12" rx="3" fill="#e7eaec"/>
      <rect width="${776 * rate}" y="14" height="12" rx="3" fill="${i ? "#087766" : "#365bc6"}"/>
      <text y="51" font-size="16" fill="#495260">${escape(row.agent)} · ${escape(row.effort)}</text>
    </g>`;
  });
  const note = rates.conditional ? "Other attempts on the same tasks. No setup saw the failed run." :
    rates.k === 1 ? "One attempt per setup." : "Any passing attempt counts. Requires a reliable check.";
  return new Response(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 840 370" width="840" height="370" font-family="system-ui,sans-serif" fill="#111827" role="img">
    <title>${escape(rates.label)}. ${escape(rates.leftName)} ${percent(rates.left)} vs ${escape(rates.rightName)} ${percent(rates.right)}.</title>
    <rect width="840" height="370" fill="white" />
    <text x="32" y="37" font-size="16" fill="#485267">aicharts.io · Terminal-Bench 4.1 · Dec 20, 2026</text>
    <text x="32" y="79" font-size="28" font-weight="bold">${escape(rates.label)}</text>
    ${chart.join("")}
    <text x="32" y="316" font-size="16">${note}</text>
    <text x="32" y="343" font-size="16">Estimate from 66 tasks, five attempts each. No live recovery test.</text>
  </svg>`, { headers: {
    "Content-Type": "image/svg+xml; charset=utf-8",
    "Cache-Control": "public, max-age=3600, s-maxage=86400",
    "Content-Security-Policy": "default-src 'none'",
    "X-Content-Type-Options": "nosniff",
  } });
}
