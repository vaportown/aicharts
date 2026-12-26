import { Breadcrumbs } from "@/components/catalog/breadcrumbs";
import { pageMetadata } from "@/journal/content";
import { studyPath } from "@/lib/scenario";

export const metadata = pageMetadata(
  "AI cost calculators | Attempts, reasoning effort, and editor turns",
  "Compare the price of trying a task twice, choosing a different effort, or estimating a cached follow-up turn in your editor.",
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
      <h2>One cached turn in your editor</h2>
      <p>Compare the same 90,000 cached input tokens, 10,000 fresh input tokens and 1,000 output tokens at two models’ API rates. Multiply by the number of similar turns you expect in a month.</p>
      <a href="/compare/gemini-4-hydrogen-vs-gpt-6-luna#editor-turn">See the calculation for Gemini 4 Hydrogen and GPT-6 Luna</a>
    </section>
  </article>;
}
