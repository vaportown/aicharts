"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { CompactPicker } from "../compact-picker";
import { measure } from "../article-action";
import { observeView } from "@/lib/observe-view";
import { afterMiss, allocation, overlap, sensitivity, TRIALS } from "@/lib/attempts";
import {
  citation, example, percent, scenarioFrom, scenarioParams, scenarioRates, studyPath, studyUrl,
  type Scenario, type Setup,
} from "@/lib/scenario";

function money(n: number, budget: number | null) {
  // A rounded amount must not look affordable if the unrounded mean exceeds the limit.
  if (budget !== null && Math.abs(n - budget) < 0.01) return `$${n.toFixed(6).replace(/0{1,4}$/, "")}`;
  return `$${n.toFixed(2)}`;
}
const parseDollars = (input: string) => /^(?:\d{1,6}(?:\.\d{0,4})?|\.\d{1,4})$/.test(input) ? Number(input) : null;

function Plan({ row, k, label, score, check, budget }: {
  row: Setup; k: number; label: string; score: number; check: number | null; budget: number | null;
}) {
  const amount = check === null ? null : allocation(row.mean, k, check);
  return <div className="plan">
    <div className="plan-head"><strong>{label}</strong><b>{percent(score)}</b></div>
    <div className="plan-bar" aria-hidden="true"><i style={{ width: percent(score) }} /></div>
    <span>{row.agent} · {row.effort}</span>
    {amount !== null && <div className="plan-money" data-private>
      {money(amount, budget)} for {k} {k === 1 ? "attempt" : "attempts"}{check ? " with checks" : ""}
      {budget !== null && <b>{amount - budget > 1e-8 ? "Over budget" : "Within budget"}</b>}
    </div>}
    <small>{row.priced}/{TRIALS} trial prices visible{row.priced !== TRIALS ? " · partial" : ""}</small>
  </div>;
}

function TaskMap({ a, b }: { a: Setup; b: Setup }) {
  const [selected, setSelected] = useState(Math.max(0, a.passes.findIndex((x, i) => !x && b.passes[i]! > 0)));
  const group = useRef<HTMLDivElement>(null);
  const describe = (i: number) =>
    `Task ${i + 1} · ${a.name} ${a.passes[i]}/5 · ${b.name} ${b.passes[i]}/5`;
  return <div className="task-map js-only">
    <p>Each square is one task. The left bar shows passes by {a.name}, the right bar by {b.name}. A full bar means five passes.</p>
    <div className="task-squares" role="group" ref={group} aria-label="Pass counts for 66 tasks" onKeyDown={(e) => {
      const buttons = group.current?.querySelectorAll("button");
      if (!buttons) return;
      const columns = [...buttons].findIndex(button => button.offsetTop !== buttons[0]!.offsetTop);
      const delta = Math.max(columns, 1);
      const next = new Map([
        ["ArrowRight", selected + 1], ["ArrowLeft", selected - 1],
        ["ArrowDown", selected + delta], ["ArrowUp", selected - delta],
        ["Home", 0], ["End", a.passes.length - 1],
      ]).get(e.key);
      if (next === undefined) return;
      e.preventDefault();
      buttons[Math.min(a.passes.length - 1, Math.max(next, 0))]?.focus();
    }}>
      {a.passes.map((x, i) => <button type="button" key={i} aria-label={describe(i)}
        tabIndex={selected === i ? 0 : -1} aria-pressed={selected === i}
        onClick={() => setSelected(i)} onFocus={() => setSelected(i)}>
        <i style={{ height: 20 * x + "%" }} /><i style={{ height: 20 * b.passes[i]! + "%" }} />
      </button>)}
    </div>
    <output>{describe(selected)}. Errors or timeouts · {a.errors[selected]} and {b.errors[selected]}.</output>
  </div>;
}

type Props = {
  setups: readonly Setup[];
  initial: Scenario;
  invalid?: boolean;
  fallback?: Scenario;
  embedded?: boolean;
  turnPairs?: readonly string[];
};

export function Retry({ setups, initial, turnPairs, invalid = false, fallback = example, embedded = false }: Props) {
  const [state, setState] = useState(initial);
  const [notice, setNotice] = useState(invalid);
  const [check, setCheck] = useState("");
  const [budget, setBudget] = useState("");
  const [message, setMessage] = useState("");
  const [manual, setManual] = useState("");
  const changed = useRef(false);
  const used = useRef(false);
  const root = useRef<HTMLElement>(null);
  const a = setups.find((r) => r.slug === state.first)!;
  const b = setups.find((r) => r.slug === state.other)!;
  const turnPair = turnPairs?.find(slug =>
    slug === a.slug + "-vs-" + b.slug || slug === b.slug + "-vs-" + a.slug);
  const placement = embedded ? "pair" : "study";
  const prices = state.verified ? parseDollars(check || "0") : 0;
  const limit = parseDollars(budget);
  const rates = scenarioRates(a, b, state);
  const hit = afterMiss(a, b);
  const checks = sensitivity(a, b);
  const tasks = overlap(a, b);
  const query = scenarioParams(state).toString();
  const url = `${studyUrl}?${query}#compare-attempts`;
  const svg = `${studyUrl}/chart.svg?${query}`;
  const csv = "/api/terminal-bench/2026-12-20/counts.csv";
  const options = setups.map((s) => ({
    value: s.slug, label: s.name, group: s.agent.split(/ \d/)[0], description: `${s.agent} · ${s.effort}`,
  }));
  const resetMessages = () => { setManual(""); setMessage(""); };
  useEffect(() => {
    const pop = () => {
      const restored = scenarioFrom(new URLSearchParams(location.search), fallback, setups.map((r) => r.slug));
      setState(restored.state);
      setNotice(restored.invalid);
      resetMessages();
    };
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, [fallback, setups]);

  // A reader can swap setups before consent. Read the displayed order at
  // the impression, without starting a second observer on every change.
  const reportView = useEffectEvent(() => measure("scenario viewed", placement, a.slug, b.slug));
  useEffect(() => {
    const el = root.current;
    if (el) return observeView(el, 0, () => reportView());
  }, [initial.first, initial.other, placement]);

  function update(diff: Partial<Scenario>) {
    const next = { ...state, ...diff };
    if (next.first === next.other) {
      if (diff.first) next.other = state.first;
      else next.first = state.other;
    }
    if (scenarioParams(next).toString() === query) return;
    setNotice(false);
    resetMessages();
    setState(next);
    changed.current = measure("scenario changed", placement, next.first, next.other) === "sent";
    history.pushState(null, "", `${location.pathname}?${scenarioParams(next)}#compare-attempts`);
  }

  function action(name: "task inspected" | "evidence opened" | "citation copied" | "counts exported" | "chart exported") {
    const measured = measure(name, placement, a.slug, b.slug);
    if (measured === "sent" && changed.current && !used.current) {
      used.current = measure("scenario used", placement, a.slug, b.slug) === "sent";
    }
  }

  async function copy(text: string, label: string) {
    resetMessages();
    try {
      await navigator.clipboard.writeText(text);
      setMessage(label + " copied.");
      if (label === "Citation") action("citation copied");
      if (label === "Embed code") action("chart exported");
    } catch {
      setMessage("Select and copy the text below.");
      setManual(text);
    }
  }
  const escape = (value: string) => value.replaceAll("&", "&amp;");
  const embed = `<figure><img src="${escape(svg)}" alt="${rates.label}. ${rates.leftName} ${percent(rates.left)} vs ${rates.rightName} ${percent(rates.right)}" width="840" style="max-width:100%;height:auto"><figcaption><a href="${escape(url)}">aicharts · Terminal-Bench 4.1 · Dec 20, 2026</a></figcaption></figure>`;

  return <section id="compare-attempts" className="retry" ref={root} aria-labelledby="attempt-title">
    <div className="retry-top">
      <h2 id="attempt-title">Retry or switch?</h2>
      <a href={studyPath + "#method"}>How it works</a>
    </div>
    {!embedded && <div className="scenario-pickers js-only">
      <CompactPicker label="First setup" value={a.slug} options={options} onChange={(first) => update({ first })} />
      <CompactPicker label="Alternative" value={b.slug} options={options} onChange={(other) => update({ other })} />
    </div>}
    {notice && <p role="status">Part of this link was unavailable. The selected setups and settings are shown below.</p>}
    <div className="scenario-controls js-only">
      <div className="scenario-modes" role="group" aria-label="Starting point">
        <button type="button" aria-pressed={state.mode === "miss"} disabled={!state.verified || !hit} onClick={() => update({ mode: "miss" })}>After a miss</button>
        <button type="button" aria-pressed={state.mode === "start" && state.verified} disabled={!state.verified} onClick={() => update({ mode: "start" })}>From the start</button>
      </div>
      <button type="button" className="swap" onClick={() => update({ first: b.slug, other: a.slug })}>⇄ Swap setups</button>
      <label className="verify"><input type="checkbox" checked={state.verified}
        onChange={(e) => update({ verified: e.target.checked })} /> I can verify a pass</label>
    </div>
    {state.mode === "start" && state.verified && <div className="attempt-count js-only">
      <CompactPicker label="Attempts on first setup" value={String(state.tries)}
        options={[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `${n} × ${a.name}` }))}
        onChange={(n) => update({ tries: Number(n) })} />
    </div>}
    <div aria-live="polite" aria-atomic="true">
      <h3>{rates.label}</h3>
      <div className="plans">
        <Plan row={a} label={rates.leftName} score={rates.left} k={rates.k} check={prices} budget={limit} />
        <Plan row={b} label={rates.rightName} score={rates.right} k={1} check={prices} budget={limit} />
      </div>
      {rates.conditional && hit && <p className="paired-counts">
        {Math.round(rates.left * hit.misses * 4)}/{hit.misses * 4} repeat pairings passed · {Math.round(rates.right * hit.misses * 5)}/{hit.misses * 5} switch pairings passed
      </p>}
      <p className="caution">{!state.verified
        ? "Without a reliable check, you cannot tell which answer passed. Compare one attempt each."
        : rates.conditional
          ? "Each miss is paired with four other attempts and five alternatives on the same task. Pairings reuse trials. Neither setup saw the failure. No live recovery was tested."
          : "A pass counts if any checked attempt passed. Costs include every attempt, even if an earlier one passed."}</p>
    </div>
    <details data-private className="cost-controls js-only">
      <summary>Add a budget or a cost for checking each answer</summary>
      <div>
        <label>Budget in USD<input type="text" inputMode="decimal" value={budget} placeholder="Optional" maxLength={11}
          aria-invalid={Boolean(budget && limit === null)} onChange={(e) => setBudget(e.target.value)} /></label>
        {state.verified && <label>USD per check<input type="text" inputMode="decimal" value={check} placeholder="0" maxLength={11}
          aria-invalid={prices === null} onChange={(e) => setCheck(e.target.value)} /></label>}
      </div>
      {(prices === null || (budget && limit === null)) && <p role="alert">Enter a nonnegative amount below one million dollars, with up to four decimal places.</p>}
      <p>Amounts stay in this tab. Links and exports omit them.</p>
    </details>
    <p className="price-caveat">Costs use reported totals divided by 330, before rounding. Actual costs on failed tasks can differ.
      {(a.priced < TRIALS || b.priced < TRIALS) && " Some individual prices are missing, so the totals cannot be verified."}</p>

    <details className="shared-tasks" onToggle={(e) => { if (e.currentTarget.open) action("task inspected"); }}>
      <summary>Inspect the 66 tasks · {tasks.otherOnly} passed only by {b.name}</summary>
      <p>In five attempts each, both passed {tasks.both} tasks at least once. Only {a.name} passed {tasks.firstOnly}, only {b.name} passed {tasks.otherOnly}, and neither passed {tasks.neither}.</p>
      {rates.conditional && checks.minimum !== null && checks.maximum !== null &&
        <p>Omitting any one task leaves a switch minus retry difference of {(checks.minimum * 100).toFixed(1)} to {(checks.maximum * 100).toFixed(1)} points.
          {checks.withoutErrors && ` Excluding errors and timeouts, retry scores ${percent(checks.withoutErrors.repeat)} and switching scores ${percent(checks.withoutErrors.change)} across ${checks.withoutErrors.misses} eligible misses.`}</p>}
      <TaskMap key={a.slug + "/" + b.slug} a={a} b={b} />
      <div className="count-grid" role="region" tabIndex={0} aria-label="Published passes per task">
        <table>
          <caption>Passes out of five. Task numbers match the CSV.</caption>
          <thead><tr><th>Task</th><th>{a.name}</th><th>{b.name}</th></tr></thead>
          <tbody>{a.passes.map((x, i) => <tr key={i} data-only={x === 0 && b.passes[i]! > 0 || undefined}>
            <th scope="row">{i + 1}</th><td>{x}</td><td>{b.passes[i]}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </details>
    <div className="source-links">
      {[a,b].map((s) => <a href={s.source} key={s.slug} onClick={() => action("evidence opened")}>{s.name} trials ↗</a>)}
    </div>
    <div className="exports">
      <a href={url}>Dated result</a>
      <button type="button" className="js-only" onClick={() => copy(citation(a, b, state), "Citation")}>Copy citation</button>
      <a download href={csv} onClick={() => action("counts exported")}>Counts CSV</a>
      <a download="aicharts-2026-12-20.svg" href={svg} onClick={() => action("chart exported")}>Save chart</a>
      <button type="button" className="js-only" onClick={() => copy(embed, "Embed code")}>Embed chart</button>
    </div>
    <span role="status">{message}</span>
    {manual && <textarea readOnly aria-label="Text to copy" rows={4} onFocus={(e) => e.target.select()} value={manual} />}
    {turnPair && <p className="source-links">
      <a href={"/compare/" + turnPair + "#editor-turn"}>Compare current cached turn costs for {a.name} and {b.name}</a>
    </p>}
  </section>;
}
