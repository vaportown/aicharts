import { Breadcrumbs } from "@/components/catalog/breadcrumbs";
import { JsonLd } from "@/components/catalog/json-ld";
import { Retry } from "@/components/catalog/retry";
import { pageMetadata } from "@/journal/content";
import { afterMiss, overlap, passAt, TASKS, TRIALS } from "@/lib/attempts";
import { board, boardPath } from "@/lib/board";
import { catalog, pairSlug, SITE_URL } from "@/lib/catalog";
import { showsEditorTurn } from "@/lib/editor-turn";
import { compatible } from "@/lib/evidence";
import { queryParams, type SearchValues } from "@/lib/explorer-state";
import { example, percent, scenarioFrom, scenarioParams, scenarioRates, studyDate, studyPath, studyUrl } from "@/lib/scenario";
import { expanded, study } from "@/lib/study";
import { gaps, groups } from "@/lib/study-pairs";
import { TERMINAL_BENCH } from "@/lib/types";

const title = "When a coding agent fails, should you retry or switch?";
const find = (slug: string) => study.find((s) => s.slug === slug)!;
const astra = find(example.first);
const carbon = find(example.other);
const hydrogen = find("gemini-4-hydrogen");
const luna = find("gpt-6-luna");
const sol = find("gpt-6-2-sol");
const disputed = expanded.find((s) => s.slug === "gpt-5-6-sol")!;
const sample = afterMiss(astra, carbon)!;
const contrast = afterMiss(hydrogen, luna)!;
const counts = overlap(astra, carbon);
const { original: stats, additional, mixed, all } = groups;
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
  const models = new Set(study.map(s => s.slug));
  const turnPairs = catalog.pairs.filter(({ first, second }) =>
    models.has(first.slug) && models.has(second.slug) && showsEditorTurn(first.slug, second.slug) &&
    first.terminalBench && second.terminalBench && compatible(first.terminalBench, second.terminalBench));
  return <article className="catalog-page study">
    <Breadcrumbs trail={[{ name: "Terminal-Bench", href: "/benchmarks/terminal-bench" }, { name: "Retry or switch", href: studyPath }]} />
    <header className="page-head">
      <p className="page-meta">aicharts study · <time dateTime={studyDate}>Dec 20, 2026</time> · Terminal-Bench 4.1</p>
      <h1>{title}</h1>
      <p className="lead">The lower scorer covered more misses than a repeat in <strong>{stats.positive} of {stats.unequal} pairs</strong> among {study.length} setups.
        {" "}Across <a href="#sample">{expanded.length} setups</a>, it was <strong>{all.positive} of {all.unequal}</strong>.
        These estimates pair published attempts on {TASKS} tasks. We did not run a live retry experiment.</p>
    </header>
    <Retry setups={study} initial={state} invalid={invalid} turnPairs={turnPairs.map(p => p.slug)} />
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
    <section id="sample">
      <h2>How much does the sample matter?</h2>
      <p>We added {expanded.length - study.length} setups on the same tasks, including older releases. We compared pass rates regardless of price.
        Switching to the lower scorer led in <strong>{additional.positive} of {additional.unequal}</strong> pairs among the additions and <strong>{mixed.positive} of {mixed.unequal}</strong> pairs with one setup from each group.</p>
      <p>Across all {expanded.length} setups, we excluded the same tie in overall scores. On the higher scorer’s misses,
        switching led in {all.positive} pairs, repeating led in {all.unequal - all.positive - all.tied}, and the rates tied in {all.tied}.
        In {all.both} pairs, switching stayed ahead both when we omitted each task in turn and when we excluded errors and timeouts.</p>
      <table className="sample-gaps">
        <caption>Pairs where switching led, by gap in overall pass rates</caption>
        <thead><tr><th scope="col">Gap in percentage points</th><th scope="col">Switch ahead</th><th scope="col">Ahead in both checks</th></tr></thead>
        <tbody>{gaps.map((r) => <tr key={r.label}>
          <th scope="row">{r.label}</th>
          <td>{r.positive} of {r.unequal}</td>
          <td>{r.both} of {r.unequal}</td>
        </tr>)}</tbody>
      </table>
      <p>The lower scorer led more often when the overall scores were close. We chose these groups after seeing the results.
        The same attempts determine the scores and the estimates, so the gaps cannot tell you when to switch on a new task.</p>
      <p><a href={boardPath + "/pairs.csv"}>Download the {all.unequal} pairs (CSV)</a> · <a href={boardPath}>Counts and sources for all {expanded.length} setups (JSON)</a></p>
      <details>
        <summary>Which setups qualified for the wider check?</summary>
        <p>Of {board.entries.length} entries on the 4.1 board, we matched {Object.keys(board.matches).length} to aicharts releases.
          We required pass and error counts on every task and a pass total matching the grade.
          Claude Fable 5.1 lacked per-task error counts in our snapshot. For Claude Opus 5, the trial table showed 174 passes and the grade showed 172.
          That left {expanded.length * TRIALS} trials from {expanded.length} setups.</p>
        <p>For <a href={disputed.source}>{disputed.name}</a>, the published total disagrees with the sum of all {TRIALS} trial prices.
          We withhold its cost. Where only some prices are visible, we label the board mean as an estimate with partial coverage.</p>
        <p>In the CSV, <code>original</code> and <code>additional</code> mean both setups came from that group. A <code>mixed</code> pair has one of each.
          The score gap is the difference in total passes divided by {TRIALS}. Divide repeat and switch passes by their respective pairings to get the rates after a miss.
          The last two columns test each task omission and error removal separately.</p>
      </details>
    </section>
    <section id="method">
      <h2>Reproduce the estimate</h2>
      <p>We froze the {study.length} current, costed runs in the Dec 15 aicharts catalog, covering Anthropic, Google, and OpenAI.
        We matched their {study.length * TRIALS} trial IDs to the <a href={TERMINAL_BENCH.url}>4.1 board</a> and grouped by the same 66 task IDs.
        Each setup has five attempts per task. The publisher <a href={TERMINAL_BENCH.releaseNotesUrl}>rescored earlier work</a> without running the agents again.
        A newer model can appear on the leaderboard without changing this sample.</p>
      <ol>
        <li>Use the <a href={boardPath + "/counts.csv"}>counts CSV</a> for the original {study.length} setups. Each row is one task in sorted task ID order.
          For all {expanded.length}, use the <code>passes</code> and <code>errors</code> arrays under <code>matches</code> in the <a href={boardPath}>snapshot</a>, in the same order. An error or timeout counts as a miss in the main estimate.</li>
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
      <p>Dec 20, 2026. Added the {expanded.length}-setup check and pair counts. The calculator and original task counts use the same {study.length} setups as before.</p>
      <p>Dec 20, 2026. First analysis of Terminal-Bench {board.version} with trial-level price coverage.
        <a href="/changelog"> See the changelog</a> for catalog updates.</p>
    </section>
    <JsonLd data={{
      "@context": "https://schema.org", "@type": "Dataset", name: title, description, url: studyUrl,
      datePublished: studyDate, version: "4.1 / 2026-12-20",
      creator: { "@type": "Organization", name: "aicharts", url: SITE_URL },
      isBasedOn: expanded.map((s) => s.source),
      distribution: [
        { "@type": "DataDownload", name: "Original task counts", encodingFormat: "text/csv", contentUrl: SITE_URL + boardPath + "/counts.csv" },
        { "@type": "DataDownload", name: "Wider sample pair counts", encodingFormat: "text/csv", contentUrl: SITE_URL + boardPath + "/pairs.csv" },
      ],
    }} />
  </article>;
}
