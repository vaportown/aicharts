import { Breadcrumbs } from "@/components/catalog/breadcrumbs";
import { pageMetadata } from "@/journal/content";
import { studyPath } from "@/lib/scenario";

export const metadata = pageMetadata(
  "AI cost calculators | Attempts, reasoning effort, and editor turns",
  "Compare the price of trying a task twice, choosing a different effort, or paying for a month of coding-agent turns at your own cache rate.",
  "/calculator",
);

export default function CalculatorPage() {
  return <article className="catalog-page">
    <Breadcrumbs trail={[{ name: "Cost calculators", href: "/calculator" }]} />
    <header className="page-head"><h1>Which AI cost do you need?</h1></header>
    <section>
      <h2>One task with several attempts</h2>
      <p>Set a budget and a cost for checking each attempt. See the share of Terminal-Bench tasks with at least one passing attempt.</p>
      <a href={studyPath + "?mode=start#compare-attempts"}>Calculate the cost of trying again</a>
    </section>
    <section>
      <h2>A different reasoning setting</h2>
      <p>Find the score change and additional cost per task, sample, program, or pull request on four benchmarks.</p>
      <a href="/effort">Compare reasoning settings</a>
    </section>
    <section>
      <h2>A month of coding in your editor</h2>
      <p>Choose a supported model, turns per day, context size, and prompt cache hit rate. A turn and a benchmark attempt use different amounts of work.</p>
      <a referrerPolicy="origin" href="https://vapor.town/tools/agent-cost-calculator">Estimate monthly API costs on Vapor ↗</a>
    </section>
  </article>;
}
