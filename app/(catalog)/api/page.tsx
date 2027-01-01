import type { Metadata } from "next";
import { Breadcrumbs } from "@/components/catalog/breadcrumbs";
import { Freshness } from "@/components/catalog/freshness";
import { boardPath } from "@/lib/board";
import { studyPath } from "@/lib/scenario";
import { JsonLd } from "@/components/catalog/json-ld";
import { pageMetadata } from "@/journal/content";
import { API_OBJECTS, RELEASES_HEADERS, RELEASES_URL, type ApiObject } from "@/lib/api";
import { catalog, SITE_URL } from "@/lib/catalog";
import { CURSOR_BENCH } from "@/lib/types";
import { formatFullDate } from "@/lib/format";

const { dataset } = catalog;

export const metadata: Metadata = pageMetadata(
  "Free AI model release API with benchmark scores and costs",
  "Free JSON for Anthropic, OpenAI, Google, DeepSeek, Kimi, GLM, Qwen, and xAI model releases, including CursorBench, GameBench 2, Terminal-Bench, Epoch AI scores and API prices. No key needed.",
  "/api",
);

const SHELL_EXAMPLE = `curl -s ${RELEASES_URL} | jq '
  .releases[]
  | select((.deprecated | not) and .terminalBench)
  | {name, score: .terminalBench.accuracy, grade: .terminalBench.version,
     meanPerAttempt: .terminalBench.costPerTaskUsd, coverage: .terminalBench.costStatus}'`;

const JS_EXAMPLE = `const res = await fetch("${RELEASES_URL}");
const { releases } = await res.json();

// Current models with a Terminal-Bench run, best score first
const ranked = releases
  .filter((r) => !r.deprecated && r.terminalBench)
  .sort((a, b) => b.terminalBench.accuracy - a.terminalBench.accuracy);

for (const r of ranked) {
  const { version, agent, accuracy, costPerTaskUsd, costStatus } = r.terminalBench;
  console.log(r.name, version, agent, accuracy + "%", costPerTaskUsd, costStatus);
}`;

// A current model with every kind of data, so the example shows each object.
const sample =
  dataset.releases.find(
    (r) =>
      !r.deprecated &&
      r.terminalBench?.costPerTaskUsd != null &&
      r.pricing &&
      r.epoch.length > 0 &&
      r.gameBench?.length &&
      r.cursorBench?.length,
  ) ??
  dataset.releases.find(
    (r) => !r.deprecated && r.terminalBench?.costPerTaskUsd != null && r.pricing && r.epoch.length > 0 && r.gameBench?.length,
  );

function FieldTable({ object }: Readonly<{ object: ApiObject }>) {
  const captionId = `fields-${object.id}`;
  return (
    <div className="table-scroll" role="region" aria-labelledby={captionId} tabIndex={0}>
      <table className="data-table data-table--fields">
        <caption id={captionId}>{object.caption}</caption>
        <thead>
          <tr>
            <th scope="col">Field</th>
            <th scope="col">Meaning</th>
          </tr>
        </thead>
        <tbody>
          {object.fields.map((f) => (
            <tr key={f.name}>
              <th scope="row">
                {/* Long dotted names may wrap after a dot on phones. */}
                <code>
                  {f.name
                    .split(".")
                    .flatMap((part, i) => (i === 0 ? [part] : [".", <wbr key={i} />, part]))}
                </code>
                <span className="field-type">{f.type}</span>
              </th>
              <td>{f.about}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function ApiPage() {
  return (
    <article className="catalog-page api-page">
      <Breadcrumbs trail={[{ name: "API", href: "/api" }]} />
      <header className="page-head">
        <h1>aicharts API</h1>
        <p className="page-meta">
          <span>Free, no key</span>
          <span>JSON over HTTPS</span>
          <span>
            Data updated{" "}
            <time dateTime={dataset.updatedAt}>{formatFullDate(dataset.snapshotDate)}</time>
          </span>
        </p>
      </header>
      <p className="lead">
        The release API returns the schema v2 catalog of Anthropic, OpenAI, Google, DeepSeek,
        Moonshot (Kimi), Z.ai (GLM), Qwen, and xAI models, including CursorBench and GameBench 2 settings,
        official Terminal-Bench runs, Epoch AI scores, and list API prices. The endpoint needs no key or sign-up and answers requests from any website.
      </p>
      <p>
        Argo-Bench, Roboflow Visual Reasoning and IronBee Code Review are available as benchmark
        snapshots in the <a href="/">explorer</a> outside the release API.
        The <a href="/api/benchmarks">benchmark manifest</a> lists dates, units, coverage, and sources without copying raw task data.
        Live weekly subscription allowance measurements and SemiAnalysis reference estimates are published at{" "}
        <a href="/api/subscriptions">/api/subscriptions</a> (see <a href="/subscriptions">/subscriptions</a>).
      </p>
      <section aria-labelledby="models">
        <h2 id="models">Find new releases and local coding models</h2>
        <p><a href="/api/models">GET /api/models</a> includes each model’s canonical URL, release date, last page change,
          sources, and prices in US dollars per million tokens. Follow <a href="/models/feed.xml">the RSS feed</a> for changes.</p>
        <pre className="code-block" tabIndex={0}><code>{`curl -fsS ${SITE_URL}/api/models | jq '
  .vapor.builds[] | {id, ramLabel, requiredFreeGiB, editWithReview}'`}</code></pre>
        <p>In schema 1, <code>models</code> includes benchmark catalog releases and corroborated OpenRouter listings.
          A listing keeps its URL when it joins the release catalog. An unconfirmed listing retains its dated prices.
          A null <code>terminalBench</code> means we have no matched result. Zero means the setup passed no trials.</p>
        <p>On a benchmark release, <code>epoch</code> lists the scores at each setting. A matched{" "}
          <code>terminalBench</code> run includes tokens and minutes per attempt. A null cost or time
          means that measurement is unavailable.</p>
        <p><code>openCode</code> identifies a paid route and whether it appears in the stable or prerelease build of Vapor.
          The <a href="/models/local">local chooser</a> reads the same build IDs and disk requirements as <code>vapor.builds</code>.
          Compare <code>publisherComparisons</code> within one task and version.
          The separate <code>localOpenCodeRuns</code> array holds measurements of specific builds in OpenCode.</p>
      </section>
      <section aria-labelledby="endpoint">
        <h2 id="endpoint">Endpoint</h2>
        <pre className="code-block" tabIndex={0}>
          <code>GET {RELEASES_URL}</code>
        </pre>
        <p>
          The response is JSON. Pages on any site can call it from the browser, since it sends{" "}
          <code>Access-Control-Allow-Origin: {RELEASES_HEADERS["Access-Control-Allow-Origin"]}</code>.
        </p>
      </section>
      <section aria-labelledby="examples">
        <h2 id="examples">Examples</h2>
        <p>List current models, scores, and cost per attempt with jq.</p>
        <pre className="code-block" tabIndex={0}>
          <code>{SHELL_EXAMPLE}</code>
        </pre>
        <p>Run the same query in a browser or Node.</p>
        <pre className="code-block" tabIndex={0}>
          <code>{JS_EXAMPLE}</code>
        </pre>
      </section>
      <section aria-labelledby="fields">
        <h2 id="fields">Fields</h2>
        <p>
          The response is one object. Percentages run from 0 to 100, prices are in US dollars and
          dates are UTC. A value that a source does not publish is null.
        </p>
        {API_OBJECTS.map((object) => (
          <FieldTable key={object.id} object={object} />
        ))}
      </section>
      {sample && (
        <section aria-labelledby="example">
          <h2 id="example">One release</h2>
          <p>
            {sample.name} in the current data
            {sample.epoch.length > 1 ? `, showing one of its ${sample.epoch.length} Epoch AI scores` : ""}:
          </p>
          <pre className="code-block" tabIndex={0}>
            <code>{JSON.stringify({ ...sample, epoch: sample.epoch.slice(0, 1) }, null, 2)}</code>
          </pre>
        </section>
      )}
      <section aria-labelledby="licenses">
        <h2 id="licenses">Licenses and credit</h2>
        <p>
          The <code>sources</code> list gives licenses and credits for the datasets below.
          Keep those credits with any copy you publish. A CursorBench setting with a{" "}
          <code>sourceUrl</code> comes directly from <a href={CURSOR_BENCH.url}>Cursor</a>.
          Keep that link with the setting. The Epoch AI license applies only to archived results.
        </p>
        <ul className="source-list">
          {dataset.sources.map((s) => (
            <li key={s.id}>
              <a href={s.url}>{s.name}</a> · <a href={s.licenseUrl}>{s.license}</a>
              <span>{s.covers}</span>
              <span className="source-credit">Credit: {s.attribution}</span>
            </li>
          ))}
        </ul>
        <p>
          The code that builds the data is open source under the MIT license, on{" "}
          <a href="https://github.com/vaportown/aicharts">GitHub</a>.
        </p>
      </section>
      <section aria-labelledby="updates">
        <h2 id="updates">Updates and caching</h2>
        <p><Freshness checked={dataset.checkedAt!} changed={dataset.updatedAt} /></p>
        <p><a href={boardPath}>Terminal-Bench 4.1 snapshot</a> · <a href={boardPath + "/counts.csv"}>Task counts CSV</a> · <a href={boardPath + "/pairs.csv"}>Pair counts CSV</a> · <a href={studyPath + "#method"}>Method and limitations</a></p>
        <p>The task CSV covers the 12 setups in the calculator. The pair CSV starts with the higher scorer in each unequal pair across 23 setups.
          Divide passes by pairings separately for a repeat and a switch. Join <code>first</code> and <code>alternative</code> to snapshot slugs.
          The <a href={studyPath + "#sample"}>sample comparison</a> explains the groups and checks.</p>
        <p>In the snapshot, match <code>matches[slug].id</code> to <code>entries[].id</code>. A row with unavailable or disputed data has no derived price or task estimate for that measure. A partial total is a board estimate. Task counts run in the same order as the CSV. Errors include timeouts.</p>
        <p>
          The catalog is a reviewed snapshot. <code>checkedAt</code> records the last successful catalog check.
          <code> updatedAt</code> records the last change. Board review dates appear under <code>reviewedOn</code>.
          Browsers may keep
          a response for five minutes and shared caches for up to an hour, so asking more often
          returns the same data:
        </p>
        <pre className="code-block" tabIndex={0}>
          <code>Cache-Control: {RELEASES_HEADERS["Cache-Control"]}</code>
        </pre>
        <p>
          Agents can start from <a href="/llms.txt">llms.txt</a>, which summarizes the site and
          links the benchmark sources and comparisons.
        </p>
      </section>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Dataset",
          name: "aicharts AI model release data",
          description:
            "CursorBench and GameBench 2 settings, Terminal-Bench runs, Epoch AI scores, and list API prices with links to the sources.",
          url: `${SITE_URL}/api`,
          isAccessibleForFree: true,
          creator: { "@type": "Organization", name: "Vapor", url: "https://vapor.town" },
          dateModified: dataset.updatedAt,
          isBasedOn: [...dataset.sources.map((s) => s.url), CURSOR_BENCH.url],
          distribution: [
            { "@type": "DataDownload", encodingFormat: "application/json", contentUrl: RELEASES_URL },
          ],
        }}
      />
    </article>
  );
}
