import { JsonLd } from "./json-ld";
import { localPath, paidRoute, stable, vapor } from "@/lib/coding-models";
import type { models } from "@/lib/model-index";

type Model = (typeof models)[number];

export function ModelEvidence({ model }: { model: Model }) {
  const sources = [...Object.values(model.sources), model.pricing?.sourceUrl, model.terminalBench?.source];
  return <JsonLd data={{
    "@context": "https://schema.org", "@type": "WebPage", url: model.url,
    name: model.name, description: model.summary, dateModified: model.modifiedOn,
    about: { "@type": "Thing", name: model.name },
    citation: [...new Set(sources.filter(Boolean))],
  }} />;
}

export function OpenCodeSetup({ route, localId }: { route: ReturnType<typeof paidRoute>; localId?: string }) {
  if (!route && !localId) return null;
  return (
    <section aria-labelledby="opencode">
      <h2 id="opencode">Use this model in OpenCode</h2>
      {route && <p>The paid OpenRouter choices include{" "}
        <a href={`https://openrouter.ai/${route.id}`}><code>{route.id}</code></a> in Vapor{" "}
        {route.stable && <a href={stable.source}>{stable.version} stable</a>}
        {route.stable && route.prerelease && " and "}
        {route.prerelease && <a href={vapor.source}>{vapor.version} {vapor.channel}</a>}.
        Run <code>vapor --version</code> to check your Vapor release. <a href={vapor.setup}>Set up OpenCode</a></p>}
      {localId && <p>For Ollama, <a href={`${localPath}#${localId}`}>check the memory, disk space, and tools for <code>{localId}</code></a>.
        Hosted prices and leaderboard scores describe different setups.</p>}
    </section>
  );
}
