import { Breadcrumbs } from "@/components/catalog/breadcrumbs";
import { EffortExplorer } from "@/components/catalog/effort-explorer";
import { pageMetadata } from "@/journal/content";
import { effortSets } from "@/lib/effort-data";
import { queryParams, type SearchValues } from "@/lib/explorer-state";

export const metadata = pageMetadata(
  "Reasoning effort compared | Score and cost by setting",
  "Compare two tested reasoning settings for the same model on Argo-Bench, GameBench 2, Roboflow, or IronBee. See when a higher setting costs more and scores lower.",
  "/effort",
);

export default async function EffortPage({ searchParams }: { searchParams: Promise<SearchValues> }) {
  const params = queryParams(await searchParams);
  const selected = new URLSearchParams();
  for (const key of ["bench", "release", "step"]) {
    for (const value of params.getAll(key).slice(0,2)) selected.append(key, value.slice(0, 80));
  }
  return <article className="catalog-page effort-page">
    <Breadcrumbs trail={[{ name: "Reasoning effort", href: "/effort" }]} />
    <header className="page-head"><h1>What does more reasoning cost?</h1>
      <p>Compare two published settings for the same model on the same work. Each benchmark has its own scoring and cost unit.</p>
    </header>
    <EffortExplorer sets={effortSets} initial={selected.toString()} />
  </article>;
}
