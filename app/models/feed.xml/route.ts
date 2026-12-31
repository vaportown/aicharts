import { createHash } from "node:crypto";
import { changes, modelIndex } from "@/lib/model-index";
import { formatPrice } from "@/lib/format";
import { priceTerms } from "@/lib/pricing";

export const dynamic = "force-static";

const xml = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

export function GET() {
  const items = changes.map(model => {
    const { name, url, modifiedOn, summary, pricing, terminalBench: run } = model;
    const terms = model.kind === "release" && model.pricing && priceTerms(model.pricing);
    const price = model.kind === "release" && pricing
      ? ` ${formatPrice(pricing.inputPer1M)} input and ${formatPrice(pricing.outputPer1M)} output per million tokens${terms ? ` (${terms})` : ""}.` : "";
    const score = model.kind === "listing" && run
      ? ` ${run.successes}/${run.trials} on Terminal-Bench ${run.version} with ${run.agent}.` : "";
    // Readers can notice two changes on the same day. An unchanged check produces the same GUID.
    const revision = createHash("sha256").update(JSON.stringify(model)).digest("hex");
    return `<item>
<title>${xml(name)} · ${modifiedOn}</title>
<link>${xml(url)}</link>
<guid isPermaLink="false">${xml(url)}#${revision}</guid>
<dc:date>${modifiedOn}</dc:date>
<description>${xml(summary + price + score)}</description>
</item>`;
  });
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>aicharts model updates</title>
<link>${modelIndex.url}</link>
<atom:link href="${modelIndex.feed}" rel="self" type="application/rss+xml"/>
<description>Model releases, API prices, and benchmark results by last change.</description>
${items.join("\n")}
</channel></rss>`, { headers: { "Content-Type": "application/rss+xml; charset=utf-8" } });
}
