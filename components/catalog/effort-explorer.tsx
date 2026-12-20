"use client";

import { useEffect, useState } from "react";
import { CompactPicker } from "@/components/compact-picker";
import { CHART_BENCHMARKS } from "@/lib/benchmarks";
import { effortName } from "@/lib/measures";
import { formatFullDate } from "@/lib/format";
import { effortUrl, explorerUrl, requestedStep, stepPrice, steps, type EffortSet, type Step } from "@/lib/effort";

const stepLabel = (s: Step) => `${effortName(s.from.effort)} → ${effortName(s.to.effort)}`;
function signed(value: number, money = false) {
  const sign = value === 0 ? "" : value < 0 ? "−" : "+";
  return sign + (money ? stepPrice(value) : Math.abs(value).toFixed(2));
}

export function EffortExplorer({ sets, initial }: { sets: EffortSet[]; initial: string }) {
  const [query, setQuery] = useState(initial);
  const { set, model, step, invalid } = requestedStep(sets, new URLSearchParams(query));
  const { benchmark } = set;
  const meta = CHART_BENCHMARKS[benchmark];
  const adjacent = set.models.flatMap((m) => steps(m).map((change) => ({ m, change })));
  const drops = adjacent.filter(({ change }) => change.dollars > 0 && change.points < 0);
  const link = effortUrl(benchmark, model.slug, step.id);
  const priceLabel = `${meta.costLabel} / ${meta.workload}`;
  useEffect(() => {
    function restore() { setQuery(location.search); }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  function setChoice(url: string) {
    const next = new URL(url, location.origin);
    if (next.search === location.search) return;
    history.pushState(null, "", url);
    setQuery(next.search);
  }
  return <>
    <div className="effort-choices js-only">
      <CompactPicker label="Benchmark" value={benchmark}
        options={sets.map(({ benchmark: id }) => ({ value: id, label: CHART_BENCHMARKS[id].label }))}
        onChange={(v) => {
          const next = sets.find((s) => s.benchmark === v)!;
          const match = next.models.find((m) => m.slug === model.slug);
          setChoice(effortUrl(next.benchmark, match?.slug));
        }} />
      <CompactPicker label="Model" value={model.slug}
        options={set.models.map((m) => ({ value: m.slug, label: m.name, group: m.lab, description: `${m.runs.length} settings` }))}
        onChange={(v) => setChoice(effortUrl(benchmark, v))} />
      <CompactPicker label="Settings" value={step.id}
        options={steps(model).map((s) => ({ value: s.id, label: stepLabel(s) }))}
        onChange={(v) => setChoice(effortUrl(benchmark, model.slug, v))} />
    </div>
    {invalid && <p role="status">That combination is unavailable. The selected benchmark and tested settings appear below.</p>}
    <section className="step-result" aria-live="polite">
      <h2>{model.name} · {stepLabel(step)}</h2>
      <p>On {meta.label}, the score changed by <strong>{signed(step.points)} points</strong> and the reported cost changed by <strong>{signed(step.dollars, true)} per {meta.workload}</strong>.</p>
      <div className="run-cards">
        {[step.from, step.to].map((r) => <div className="run-card" key={r.effort}>
          <a href={explorerUrl(benchmark, model.slug, r.effort)}>{effortName(r.effort)}</a>
          <div className="run-readout"><strong>{r.score.toFixed(2)}</strong><span>{stepPrice(r.costUsd)}</span></div>
          <div className="plan-bar"><i style={{ width: `${r.score}%` }} /></div>
          {meta.scoreLabel} · {priceLabel}
        </div>)}
      </div>
      <p>{meta.description} These are point estimates. Another run could reverse the result.
        {benchmark === "ironbee" && " Default is the publisher’s named setting. Its effort level may differ by model."}</p>
      <p><a href={set.source}>{meta.label} source</a> · Snapshot <time dateTime={set.date}>{formatFullDate(set.date)}</time> · <a href={link}>Link to these settings</a></p>
    </section>
    <section>
      <h2>When did spending more score lower?</h2>
      <p>{drops.length} of {adjacent.length} neighboring setting changes on {meta.label} cost more and scored lower. These rows compare only the tested settings, in published order.</p>
      {drops.length > 0 && <ul>{drops.map(({ m, change }) =>
        <li key={m.slug + change.id}><a href={effortUrl(benchmark, m.slug, change.id)}>{m.name} · {stepLabel(change)}</a>
          {" · "}{signed(change.points)} points · {signed(change.dollars, true)}/{meta.workload}</li>)}</ul>}
    </section>
    <section>
      <h2>All {meta.label} settings for {model.name}</h2>
      <table className="board-table">
        <thead><tr><th scope="col">Setting</th><th scope="col">{meta.scoreLabel}</th><th scope="col">{priceLabel}</th></tr></thead>
        <tbody>{model.runs.map((r) => <tr key={r.effort}>
          <th scope="row"><a href={explorerUrl(benchmark, model.slug, r.effort)}>{effortName(r.effort)}</a></th>
          <td>{r.score.toFixed(2)}</td><td>{stepPrice(r.costUsd)}</td>
        </tr>)}</tbody>
      </table>
    </section>
    <section>
      <h2>Compare a different task</h2>
      <p>Each setting link opens the original curve. Terminal-Bench usually reports a single setting for a catalog setup, so it is excluded here.</p>
      {sets.map((s) => <details key={s.benchmark}>
        <summary>{CHART_BENCHMARKS[s.benchmark].label} · {s.models.length} models</summary>
        <ul>{s.models.map((m) => <li key={m.slug}>{m.name} · {steps(m).map((t) =>
          <a className="effort-step-link" key={t.id} href={effortUrl(s.benchmark, m.slug, t.id)}>{stepLabel(t)}</a>)}</li>)}</ul>
      </details>)}
    </section>
  </>;
}
