import type { Metadata } from "next";
import { ProviderMarks } from "@/components/provider-marks";
import { Freshness } from "@/components/catalog/freshness";
import { studyPath } from "@/lib/scenario";
import { Breadcrumbs } from "@/components/catalog/breadcrumbs";
import { ChooseModelPair } from "@/components/catalog/choose-model-pair";
import { PairList } from "@/components/catalog/pair-list";
import { pageMetadata } from "@/journal/content";
import { catalog, isComparable, type ReleasePair } from "@/lib/catalog";
import { indexPairs } from "@/lib/pair-index";
import { PROVIDERS } from "@/lib/types";

// Only pairs with a result in common get listed; the rest have little to compare.
const pairs = catalog.pairs.filter(isComparable);

export const metadata: Metadata = pageMetadata(
  "AI Model Comparison | Compare Benchmark Scores and Cost",
  `${pairs.length} head-to-head comparisons of OpenAI, Anthropic, and Google models with Terminal-Bench scores, cost per attempt, Epoch AI scores and API prices side by side.`,
  "/compare",
);

export default function ComparePage() {
  const current = pairs.filter((p) => p.current && p.relation !== "upgrade");
  const upgrades = pairs.filter((p) => p.relation === "upgrade");
  const earlier = pairs.filter((p) => !p.current && p.relation !== "upgrade");
  const eligible = new Set(current.flatMap(pair => [pair.first.slug, pair.second.slug]));
  const options = catalog.current.filter(model => eligible.has(model.slug)).map(({ slug, name, provider }) => ({ slug, name, group: PROVIDERS[provider].name }));
  const groups = new Map<string, ReleasePair[]>();
  for (const pair of current) {
    const list = groups.get(pair.first.slug) ?? [];
    list.push(pair);
    groups.set(pair.first.slug, list);
  }
  return (
    <article className="catalog-page">
      <Breadcrumbs trail={[{ name: "Compare", href: "/compare" }]} />
      <header className="page-head">
        <h1>AI model comparison</h1>
        <p className="page-meta">
          <span>{pairs.length} comparisons</span>
          <Freshness checked={catalog.dataset.checkedAt ?? catalog.dataset.snapshotDate} changed={catalog.dataset.updatedAt} />
        </p>
      </header>
      <p className="lead">
        Choose two releases to see what each setup passed, the cost of an attempt, and which tests they share.
        For matched tasks, see when a different setup passed after the first one missed.
      </p>
      <ChooseModelPair models={options} pairs={indexPairs(options, current)} />
      <p className="onward">
        <a href={studyPath}>Should I retry or switch after a failed run?</a>{" · "}
        <a href="/effort">What did extra effort buy?</a>{" · "}
        <a href="/benchmarks/terminal-bench">See all Terminal-Bench setups</a>
      </p>
      <ProviderMarks providers={catalog.releases.map((r) => r.provider)} />
      <section aria-labelledby="current-pairs">
        <h2 id="current-pairs">Current models</h2>
        <div className="pair-columns">
          {[...groups.values()].map((pairs) => (
            <PairList key={pairs[0]!.first.slug} title={pairs[0]!.first.name} pairs={pairs} from={pairs[0]!.first} sharedMarks />
          ))}
        </div>
      </section>
      {upgrades.length > 0 && (
        <section aria-labelledby="upgrades">
          <h2 id="upgrades">Upgrades</h2>
          <p>Each model against the release that replaced it.</p>
          <PairList title="New against old" pairs={upgrades} sharedMarks />
        </section>
      )}
      {earlier.length > 0 && (
        <section aria-labelledby="earlier">
          <h2 id="earlier">Earlier matchups</h2>
          <p>Models that were current together before one was superseded.</p>
          <PairList title="Superseded on one side" pairs={earlier} sharedMarks />
        </section>
      )}
    </article>
  );
}
