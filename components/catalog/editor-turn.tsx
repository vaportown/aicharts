import { catalog } from "@/lib/catalog";
import { editorTurnUsd, showsEditorTurn, turn } from "@/lib/editor-turn";
import { formatFullDate } from "@/lib/format";
import type { ModelRelease } from "@/lib/types";

function TurnPrice({ model }: { model: ModelRelease }) {
  const cost = editorTurnUsd(model.pricing);
  const rates = model.pricing;
  return <div className="run-card">
    <strong>{model.name}</strong>
    {cost === null || !rates ? <p>No estimate. This example needs a listed cache rate and capacity for 100,000 input tokens.</p> : <>
      <p className="turn-price">${cost.toFixed(5)}</p>
      <p>Per million tokens · ${rates.cachedInputPer1M} cached · ${rates.inputPer1M} fresh · ${rates.outputPer1M} output</p>
    </>}
  </div>;
}

export function EditorTurn({ first, other }: { first: ModelRelease; other?: ModelRelease }) {
  if (!showsEditorTurn(first.slug, other?.slug)) return null;
  return <div className="editor-turn" id="editor-turn" role="group" aria-labelledby="turn-heading">
    <strong id="turn-heading">What would one cached editor turn cost?</strong>
    <p>Assume {turn.cached.toLocaleString("en-US")} cached input tokens, {turn.fresh.toLocaleString("en-US")} fresh input tokens and {turn.output.toLocaleString("en-US")} output tokens.</p>
    <div className={other ? "run-cards" : undefined}>
      <TurnPrice model={first} />
      {other && <TurnPrice model={other} />}
    </div>
    <p>Multiply each token count by its rate, add the products and divide by one million.
      {" "}These <a href="/api/releases">API list prices</a> from {formatFullDate(catalog.dataset.snapshotDate)} exclude cache writes and storage.
      {" "}A benchmark attempt can take many turns. <a href="/subscriptions">Subscription limits</a> use separate meters.</p>
  </div>;
}
