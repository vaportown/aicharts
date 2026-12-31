import { Breadcrumbs } from "@/components/catalog/breadcrumbs";
import { JsonLd } from "@/components/catalog/json-ld";
import { LocalChooser } from "@/components/catalog/local-chooser";
import { pageMetadata } from "@/journal/content";
import { SITE_URL } from "@/lib/catalog";
import { builds, comparisons, localPath, vapor } from "@/lib/coding-models";
import { formatFullDate } from "@/lib/format";
import "../../vapor-tokens.css";
import "./local.css";

const title = "Local coding models for OpenCode";
const description = "Compare Ollama downloads, memory, disk space, and tool access in Vapor. See which builds can read code or request edits and run tests.";
export const metadata = pageMetadata(title + " | aicharts", description, localPath, false, "/api/share/local");

export default function LocalModelsPage() {
  return (
    <article className="catalog-page local-page">
      <Breadcrumbs trail={[{ name: "Models", href: "/models" }, { name: "Local coding", href: localPath }]} />
      <header className="page-head">
        <h1>{title}</h1>
        <p className="page-meta">
          <a href={vapor.source}>Vapor {vapor.version} {vapor.channel}</a>
          <span>Reviewed <time dateTime={vapor.reviewedOn}>{formatFullDate(vapor.reviewedOn)}</time></span>
        </p>
      </header>
      <p className="lead">On a 16 GB machine, both Qwen builds can read and search code in Vapor. To edit files and run tests, the Muse build needs the 32 GB tier and 24 GiB free.</p>
      <LocalChooser />
      <section aria-labelledby="results">
        <h2 id="results">How do they score on coding tasks?</h2>
        <p>Compare results within each table. The publishers tested different tasks. Neither table measures these Ollama builds in OpenCode.</p>
        <div className="local-results">
          {comparisons.map((group) => (
            <table key={group.benchmark}>
              <caption>
                <strong>{group.benchmark} {group.version}</strong>
                <span>{group.task}{group.effort ? ` · ${group.effort} effort` : ""}</span>
              </caption>
              <thead><tr><th scope="col">Model</th><th scope="col">Score</th></tr></thead>
              <tbody>{group.results.map((row) => <tr key={row.model}>
                <th scope="row">{row.name}</th><td>{row.score}</td>
              </tr>)}</tbody>
              <tfoot><tr><td colSpan={2}><a href={group.source}>{group.publisher}</a></td></tr></tfoot>
            </table>
          ))}
        </div>
      </section>
      <section aria-labelledby="tools">
        <h2 id="tools">Which tools can the model use?</h2>
        <p>Vapor checks the installed weights, text generation, tool support, and at least 16,384 reported context tokens.
          The <a href="https://docs.ollama.com/context-length">active context in Ollama</a> can be smaller.</p>
        <p>For Muse Glimmer 1.5, Vapor checks the tag and build digest before offering edits. It requests high reasoning effort on a recognized build.
          The other two suggestions get read-only tools.</p>
        <p>These are Vapor’s setup choices. <a href="https://opencode.ai/docs/models/#local">OpenCode also discovers local models directly</a> in Ollama, LM Studio, and vLLM.</p>
        <p><a href={vapor.setup}>Set up OpenCode in Vapor</a> · <a href="/models">Compare hosted models</a> · <a href="/api/models">Get the data</a></p>
      </section>
      <JsonLd data={{
        "@context": "https://schema.org", "@type": "CollectionPage", name: title, description,
        url: SITE_URL + localPath, dateModified: vapor.reviewedOn,
        mainEntity: { "@type": "ItemList", itemListElement: builds.map((b, i) => ({
          "@type": "ListItem", position: i + 1, name: b.title, url: b.registry,
        })) },
      }} />
    </article>
  );
}
