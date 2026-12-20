import { Breadcrumbs } from "@/components/catalog/breadcrumbs";
import { JsonLd } from "@/components/catalog/json-ld";
import { Retry } from "@/components/catalog/retry";
import { pageMetadata } from "@/journal/content";
import { afterMiss, overlap, passAt, TASKS, TRIALS } from "@/lib/attempts";
import { board, boardPath } from "@/lib/board";
import { catalog, pairSlug, SITE_URL } from "@/lib/catalog";
import { queryParams, type SearchValues } from "@/lib/explorer-state";
import { example, percent, scenarioFrom, scenarioParams, scenarioRates, studyDate, studyPath, studyUrl } from "@/lib/scenario";
import { study, studyResults } from "@/lib/study";
import { TERMINAL_BENCH } from "@/lib/types";

const title = "When a coding agent fails, should you retry or switch?";
const find = (slug: string) => study.find((s) => s.slug === slug)!;
const astra = find(example.first);
const carbon = find(example.other);
const hydrogen = find("gemini-4-hydrogen");
const luna = find("gpt-6-luna");
const sol = find("gpt-6-2-sol");
const sample = afterMiss(astra, carbon)!;
const contrast = afterMiss(hydrogen, luna)!;
const counts = overlap(astra, carbon);
const stats = studyResults();
const headline = `${carbon.name} passed ${counts.otherOnly} tasks ${astra.name} missed in all five attempts.`;
const description = `${headline} Compare retries and switches on ${TASKS} shared Terminal-Bench 4.1 tasks, with data and calculations.`;

type StudyProps = { searchParams: Promise<SearchValues> };

export async function generateMetadata({ searchParams }: StudyProps) {
  const { state } = scenarioFrom(queryParams(await searchParams));
  const selection = scenarioParams(state);
  const custom = selection.toString() !== scenarioParams(example).toString();
  const rates = scenarioRates(find(state.first), find(state.other), state);
  const alt = `${rates.label}. ${rates.leftName} ${percent(rates.left)} vs ${rates.rightName} ${percent(rates.right)}.`;
  const summary = custom ? alt + " Based on prior attempts on 66 Terminal-Bench 4.1 tasks. Live recovery is unmeasured." : description;
  const image = "/api/share/retry-or-switch" + (custom ? "?" + selection : "");
  return {
    ...pageMetadata(title, summary, studyPath, true, image),
    openGraph: {
      title, description: summary, url: studyPath + (custom ? "?" + selection : ""), type: "article", publishedTime: studyDate,
      images: [{ url: image, width: 1200, height: 630, alt }],
    },
    twitter: { title, description: summary, card: "summary_large_image", images: [image] },
  };
}

function setupPair(first: string, other: string) {
  const a = catalog.find(first);
  const b = catalog.find(other);
  return a && b ? "/compare/" + pairSlug(a, b) : undefined;
}

export default async function Study({ searchParams }: StudyProps) {
  const { state, invalid } = scenarioFrom(queryParams(await searchParams));
  return <article className="catalog-page study">
    <Breadcrumbs trail={[{ name: "Terminal-Bench", href: "/benchmarks/terminal-bench" }, { name: "Retry or switch", href: studyPath }]} />
    <header className="page-head">
      <p className="page-meta">aicharts study · <time dateTime={studyDate}>Dec 20, 2026</time> · Terminal-Bench 4.1</p>
      <h1>{title}</h1>
      <p className="lead">Across {stats.unequal} pairs with unequal scores, the lower scorer covered more misses in <strong>{stats.positive} pairs</strong>.
        These estimates use published attempts on the same tasks. We did not run a live retry experiment.</p>
    </header>
    <Retry setups={study} initial={state} invalid={invalid} />
    <section>
      <h2>What a miss tells you</h2>
      <p><strong>{headline}</strong> A higher overall score can hide which tasks an alternative solves.</p>
      <p><a href={astra.source}>{astra.name} in {astra.agent}</a> passed {astra.successes}/{TRIALS} trials.
        {" "}<a href={carbon.source}>{carbon.name} in {carbon.agent}</a> passed {carbon.successes}/{TRIALS}.
        Start with the {sample.misses} misses by Astra. Among the four other Astra attempts on each of those tasks,
        {" "}{Math.round(sample.repeat * sample.misses * 4)} of {sample.misses * 4} passed ({percent(sample.repeat)}).
        Carbon passed {Math.round(sample.change * sample.misses * 5)} of {sample.misses * 5} ({percent(sample.change)}).</p>
      <p>These counts reuse attempts on tasks with multiple misses. The {sample.misses} misses do not represent {sample.misses} independent tasks.
        The difference may come from the agent, the model, the effort setting, or the task mix.</p>
      <p>For a counterexample, start with <a href={setupPair(hydrogen.slug, luna.slug)}>{hydrogen.name} and {luna.name}</a>.
        After a Hydrogen miss, a repeat passed {percent(contrast.repeat)} of the time and Luna passed {percent(contrast.change)}.
        Even from the start, five Luna attempts covered {percent(passAt(luna, 5))} of tasks, below {percent(passAt(hydrogen, 1))} for one Hydrogen attempt.</p>
      <p><a href={studyPath + "?" + scenarioParams({ ...example, first: sol.slug, other: astra.slug, mode: "start" }) + "#compare-attempts"}>Try two Sol attempts against one Astra attempt</a>.
        The rates are {percent(passAt(sol, 2))} and {percent(passAt(astra, 1))}. Enter $3 per check to see the cost order reverse.
        Only {sol.priced}/{TRIALS} trial prices are visible for Sol, so this example depends on the board total.</p>
    </section>
    <section>
      <h2>How often did the lower score cover more misses?</h2>
      <p>We compared {study.length} setups across {stats.pairs} pairs. We excluded the tie and started each of the other {stats.unequal} comparisons with the higher-scoring setup.
        In <strong>{stats.positive} of {stats.unequal}</strong>, switching had a higher estimated pass rate on the misses.</p>
      <p>Of those {stats.positive}, the difference stayed positive for {stats.omission} after dropping each task in turn, and for {stats.clean} after removing {stats.errors} errors and timeouts.
        Both checks held for {stats.both}. These comparisons share tasks and setups. They do not establish a probability for a new project.</p>
    </section>
    <section id="method">
      <h2>Reproduce the estimate</h2>
      <p>We froze the {study.length} current, costed runs in the Dec 15 aicharts catalog, covering Anthropic, Google, and OpenAI.
        We matched their {study.length * TRIALS} trial IDs to the <a href={TERMINAL_BENCH.url}>4.1 board</a> and grouped by the same 66 task IDs.
        Each setup has five attempts per task. The publisher <a href={TERMINAL_BENCH.releaseNotesUrl}>rescored earlier work</a> without running the agents again.
        A newer model can appear on the leaderboard without changing this sample.</p>
      <ol>
        <li>Use the <a href={boardPath + "/counts.csv"}>counts CSV</a>. Each row is one task in sorted task ID order. An error or timeout counts as a miss in the main estimate.</li>
        <li>Let <i>x</i> and <i>y</i> be the passes by the first and alternative setup on a task. Give that task <i>5 − x</i> votes, one for each miss.
          Average <i>x / 4</i> for a repeat and <i>y / 5</i> for a switch, weighted by those votes. The observed miss cannot be drawn twice.</li>
        <li>From the start, the chance of at least one pass in <i>k</i> draws without replacement is <code>1 − C(5 − x, k) / C(5, k)</code> per task.
          Average over all tasks. C counts combinations. We reproduced the board’s pass@1 through pass@5 at its published precision.</li>
        <li>For the error check, replace five with each setup’s usable trial count. Retain a miss only if at least one other first-setup trial and one alternative trial remain.</li>
        <li>Multiply the board mean per trial by the full number of attempts. Add one check per attempt. This assumes no early stopping and omits transfer, subscription, and waiting costs.</li>
      </ol>
      <p>Use the estimate only with a way to recognize success. It cannot predict a retry with test output, partial edits, shared context, or a changed prompt.</p>
      <details><summary>All {study.length} sources, versions, and price coverage</summary>
        <ul>{study.map((s) => <li key={s.slug}>
          <a href={s.source}>{s.name}</a> · {s.agent} · {s.effort} · {s.successes}/{TRIALS} passes · {s.priced} visible prices · <a href={s.submission}>submission</a>
        </li>)}</ul>
      </details>
      <p><a href={boardPath}>Reviewed board JSON</a> · <a href="https://github.com/vaportown/aicharts/blob/main/lib/attempts.ts">Calculation code</a> · <a href="https://github.com/harbor-framework/terminal-bench">Terminal-Bench</a> (Apache 2.0).
        We publish counts without task text or solutions.</p>
    </section>
    <section>
      <h2>Revision history</h2>
      <p>Dec 20, 2026. First analysis of Terminal-Bench {board.version} with trial-level price coverage.
        <a href="/changelog"> See the changelog</a> for catalog updates.</p>
    </section>
    <JsonLd data={{
      "@context": "https://schema.org", "@type": "Dataset", name: title, description, url: studyUrl,
      datePublished: studyDate, version: "4.1 / 2026-12-20",
      creator: { "@type": "Organization", name: "aicharts", url: SITE_URL },
      isBasedOn: study.map((s) => s.source),
      distribution: [{ "@type": "DataDownload", encodingFormat: "text/csv", contentUrl: SITE_URL + boardPath + "/counts.csv" }],
    }} />
  </article>;
}
