import { catalog } from "@/lib/catalog";
import { codingSettings } from "@/lib/measures";
import { CURSOR_BENCH, GAME_BENCH, type ModelRelease } from "@/lib/types";

export function CodingSettings({ release }: { release: ModelRelease }) {
  const { cursor, game } = codingSettings(release);
  if (!cursor.length && !game.length) return null;
  const direct = cursor.filter(row => row.sourceUrl).map(row => row.effort);
  const duelLab = catalog.dataset.sources.find(s => s.id === "gamebench-2");
  return (
    <section aria-labelledby="coding">
      <h2 id="coding">Coding results by reasoning effort</h2>
      {cursor.length > 0 && <>
        <p><a href={CURSOR_BENCH.url}>CursorBench</a> measures how often an agent completes a multi-file coding task.
          {direct.length > 0 && <> Cursor published {new Intl.ListFormat("en").format(direct)} directly.</>}
          {direct.length < cursor.length && <> <a href={CURSOR_BENCH.epochUrl}>Epoch AI</a> archives mean costs, output tokens, and steps per task (CC BY 4.0).</>}</p>
        <div className="table-scroll" role="region" aria-labelledby="cursor-settings" tabIndex={0}>
          <table className="data-table">
            <caption id="cursor-settings">{release.name} on CursorBench</caption>
            <thead><tr><th scope="col">Effort</th><th scope="col">Pass rate</th>
              <th scope="col">API cost</th><th scope="col">Output tokens</th><th scope="col">Steps</th></tr></thead>
            <tbody>{cursor.map(row => <tr key={row.effort}><th scope="row">{row.effort}</th>
              <td>{row.score}</td><td>{row.cost}</td><td>{row.tokens}</td><td>{row.steps}</td></tr>)}</tbody>
          </table>
        </div>
        <p><a href={`/?bench=cursor-bench&release=${release.slug}`}>Compare CursorBench settings on the chart</a></p>
      </>}
      {game.length > 0 && <>
        <p><a href={duelLab?.url ?? GAME_BENCH.releasesUrl}>DuelLab’s GameBench 2</a> scores programs written for eight
          strategy games on a 0–100 scale. Each price is the mean cost to generate one player program (CC BY 4.0).</p>
        <div className="table-scroll" role="region" aria-labelledby="game-settings" tabIndex={0}>
          <table className="data-table">
            <caption id="game-settings">{release.name} on GameBench 2</caption>
            <thead><tr><th scope="col">Effort</th><th scope="col">Score</th>
              <th scope="col">Per program</th><th scope="col">Cost basis</th></tr></thead>
            <tbody>{game.map(row => <tr key={row.effort}><th scope="row">{row.effort}</th>
              <td>{row.score}</td><td>{row.cost}</td><td>{row.basis}</td></tr>)}</tbody>
          </table>
        </div>
        <p><a href={`/?bench=game-bench&release=${release.slug}`}>Compare GameBench 2 settings on the chart</a></p>
      </>}
    </section>
  );
}
