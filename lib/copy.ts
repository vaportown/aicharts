// Page text, computed from the dataset. Every number in a sentence comes from
// a Terminal-Bench run, an Epoch AI score or a list API price.
import { bestCursor } from "./measures";
import { compatible, completeCost, priceNote } from "./evidence";
import {
  bestEpoch,
  catalog as defaultCatalog,
  effortName,
  leadGameBench,
  TB_TIE,
  type Catalog,
  type ReleasePair,
} from "./catalog";
import {
  formatContext,
  formatDelta,
  formatFullDate,
  formatPrice,
  formatRatio,
  formatScore,
  formatTokens,
  formatUsd,
} from "./format";
import { buildPlottedPoints, comparePointToFrontier, computeParetoFrontier } from "./pareto";
import { priceBasis, priceTerms } from "./pricing";
import {
  EPOCH_BENCHMARKS,
  PROVIDERS,
  TERMINAL_BENCH,
  type EffortSlug,
  type EpochBenchmarkId,
  type EpochScore,
  type ModelRelease,
  type TerminalBenchRun,
  type TokenPrices,
} from "./types";

export type QA = Readonly<{ q: string; a: string }>;

const lab = (r: ModelRelease) => PROVIDERS[r.provider].name;
const pct = (value: number) => formatScore(value, "%");

export function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** "Codex 0.169.0", or the agent alone when the run gave no version. */
export function agentLabel(run: TerminalBenchRun): string {
  return run.agentVersion ? `${run.agent} ${run.agentVersion}` : run.agent;
}

/** "at Max effort", or "at its default setting". */
export function effortPhrase(effort: EffortSlug | null): string {
  return effort ? `at ${effortName(effort)} effort` : "at its default setting";
}

/** "$0.15/$0.60 per million tokens (off-peak)": the price, its unit, and terms if it has any. */
function priceText(r: ModelRelease, unit = ""): string | null {
  if (!r.pricing) return null;
  const terms = priceTerms(r.pricing);
  return `${formatPrice(r.pricing.inputPer1M)}/${formatPrice(r.pricing.outputPer1M)}${unit && ` ${unit}`}${terms && ` (${terms})`}`;
}

function apiPriceSentence(r: ModelRelease): string {
  const p = r.pricing;
  if (!p) return "";
  const seller = p.source === "openrouter" ? "OpenRouter" : p.asOf ? "the API" : "The API";
  const since = p.asOf ? `As of ${formatFullDate(p.asOf)}, ` : "";
  const charges = p.asOf ? "charged" : "charges";
  const cached = p.cachedInputPer1M !== null ? `, and ${formatPrice(p.cachedInputPer1M)} for cached input` : "";
  const peak = (at: TokenPrices) =>
    `, off-peak. At peak hours it ${charges} ${listNames(
      [at.inputPer1M, at.outputPer1M, at.cachedInputPer1M].flatMap((usd) => (usd === null ? [] : [formatPrice(usd)])),
    )}`;
  return `${since}${seller} ${charges} ${formatPrice(p.inputPer1M)} per million input tokens and ${formatPrice(p.outputPer1M)} per million output tokens${cached}${p.peak ? peak(p.peak) : ""}.${p.promotional ? " " + priceBasis(r) : ""}`;
}

function costPhrase(run: TerminalBenchRun): string {
  return run.costPerTaskUsd !== null
    ? `${completeCost(run) ? "for" : "at a board mean of"} ${formatUsd(run.costPerTaskUsd)} per attempt`
    : "with no usable cost total";
}

function trialsPerTask(run: TerminalBenchRun): string {
  const per = run.trials / TERMINAL_BENCH.tasks;
  return Number.isInteger(per) ? `${per} times` : `about ${Math.round(per)} times`;
}

function supersededText(r: ModelRelease, cat: Catalog, subject = "it"): string {
  if (!r.supersededOn) return "";
  const next = cat.successorOf(r);
  return `${lab(r)} superseded ${subject} on ${formatFullDate(r.supersededOn)}${next ? ` with ${next.name}` : ""}.`;
}

const EPOCH_LABEL = Object.fromEntries(EPOCH_BENCHMARKS.map((b) => [b.id, b.label])) as Record<
  EpochBenchmarkId,
  string
>;

function bestScores(release: ModelRelease): EpochScore[] {
  return EPOCH_BENCHMARKS.map((b) => bestEpoch(release, b.id)).filter((s): s is EpochScore => s !== null);
}

/** "Epoch AI measures it at 96.8% on GPQA Diamond and 92.6% on FrontierMath Tiers 1–3." */
function epochSentence(release: ModelRelease, subject = "it"): string {
  const best = bestScores(release);
  if (best.length === 0) return "";
  return `Epoch AI measures ${subject} at ${listNames(best.map((s) => `${pct(s.score)} on ${EPOCH_LABEL[s.benchmark]}`))}${release.epoch.length > best.length ? ", its best settings" : ""}.`;
}

/**
 * Two Epoch scores differ beyond chance when the gap passes 1.96 standard
 * errors of the difference; at least one point either way.
 */
export function epochTie(a: EpochScore, b: EpochScore): number {
  return Math.max(1, 1.96 * Math.hypot(a.stderr ?? 0, b.stderr ?? 0));
}

export type ModelCopy = Readonly<{
  description: string;
  lead: string;
  standing: string;
  questions: readonly QA[];
}>;

function standingText(release: ModelRelease, cat: Catalog): string {
  const run = release.terminalBench;
  if (release.deprecated) {
    const next = cat.successorOf(release);
    const nextRun = next?.terminalBench;
    return `${supersededText(release, cat) || `${lab(release)} has superseded it.`}${
      next && nextRun
        ? ` ${next.name} passes ${pct(nextRun.accuracy)} of Terminal-Bench ${costPhrase(nextRun)}.`
        : ""
    }`;
  }
  // The lead already says the model has no run yet.
  if (!run) return "";
  if (run.costPerTaskUsd === null) {
    return `${priceNote(run)} See output tokens for this run.`;
  }
  if (!completeCost(run)) return priceNote(run);
  // A partial board mean can be plotted, but cannot justify a cost recommendation.
  const current = cat.current.flatMap(r => r.terminalBench ?? []);
  if (current.some(row => !compatible(run, row))) return "Grades differ across the current catalog. Compare matching runs only.";
  if (current.some(row => row.costPerTaskUsd !== null && !completeCost(row))) {
    return "The cost chart uses board means. Some other setups have incomplete trial prices.";
  }
  if (cat.liveFrontier.has(release.slug)) {
    return `It earns a frontier star: no current model scores higher on Terminal-Bench for ${formatUsd(run.costPerTaskUsd)} per attempt or less.`;
  }
  const points = buildPlottedPoints(cat.current, "cost");
  const own = points.find((p) => p.key === release.slug);
  const comparison = own ? comparePointToFrontier(own, computeParetoFrontier(points)) : null;
  if (comparison && !comparison.onFrontier) {
    const rival = comparison.dominator;
    return `No frontier star today: ${rival.release.name} passes ${pct(rival.score)} for ${formatUsd(rival.budget)} per attempt, ${comparison.scoreDeficit > 0.05 ? "above" : "matching"} ${release.name}'s ${pct(run.accuracy)} for no more.`;
  }
  return "Its run sits on the live cost frontier, but below the bar for a frontier star: 75% of the top Terminal-Bench score.";
}

function upgradeAnswer(newer: ModelRelease, older: ModelRelease): string {
  const parts: string[] = [];
  const a = newer.terminalBench;
  const b = older.terminalBench;
  if (a && b && !compatible(a, b)) parts.push(`Terminal-Bench ${a.version} and ${b.version} use different grading or trial counts. Compare shared tests below.`);
  if (a && b && compatible(a, b)) {
    const gap = a.accuracy - b.accuracy;
    parts.push(
      `On Terminal-Bench ${newer.name} passes ${pct(a.accuracy)} against ${pct(b.accuracy)} for ${older.name} (${formatDelta(gap)} points${Math.abs(gap) < TB_TIE ? ", within two tasks' worth" : ""}).`,
    );
    if (a.costPerTaskUsd !== null && b.costPerTaskUsd !== null && completeCost(a) && completeCost(b)) {
      parts.push(
        `It costs ${formatUsd(a.costPerTaskUsd)} per attempt against ${formatUsd(b.costPerTaskUsd)}.`,
      );
    }
  }
  const shared = EPOCH_BENCHMARKS.flatMap((meta) => {
    const x = bestEpoch(newer, meta.id);
    const y = bestEpoch(older, meta.id);
    return x && y ? [`${meta.label} ${pct(x.score)} against ${pct(y.score)}`] : [];
  });
  if (shared.length > 0) parts.push(`On Epoch AI's benchmarks: ${listNames(shared)}.`);
  if (parts.length === 0) return `There are no results in common to compare yet.`;
  return parts.join(" ");
}

export function modelCopy(release: ModelRelease, cat: Catalog = defaultCatalog): ModelCopy {
  const name = release.name;
  const run = release.terminalBench;
  const epoch = epochSentence(release);
  const gameBench = leadGameBench(release);
  const cursor = bestCursor(release);
  const intro = `${name} is ${lab(release)}'s model released ${formatFullDate(release.releaseDate)}.`;

  let lead: string;
  let description: string;
  if (run) {
    lead = `${intro} On Terminal-Bench ${run.version} it passed ${run.successes}/${run.trials} trials (${pct(run.accuracy)}) in ${agentLabel(run)} ${effortPhrase(run.effort)}, ${costPhrase(run)}.${epoch ? ` ${epoch}` : ""}`;
    description = `${name} on Terminal-Bench ${run.version} with ${run.agent} passed ${run.successes}/${run.trials} trials${run.costPerTaskUsd !== null ? ` at a reported ${formatUsd(run.costPerTaskUsd)} per attempt` : ""}. See scores, sources, and prices.`;
  } else if (epoch) {
    lead = `${intro} The catalog has no reviewed Terminal-Bench run for it. ${epoch}`;
    const top = bestScores(release)[0]!;
    description = `${name}: ${pct(top.score)} on ${EPOCH_LABEL[top.benchmark]} from Epoch AI. Compare ${release.pricing ? "API prices and scores" : "benchmark scores"} with other models.`;
  } else if (gameBench) {
    const price = priceText(release, "per million tokens");
    lead = `${intro} On DuelLab GameBench 2 it reaches ${gameBench.score}/100 at ${gameBench.cost} per program (${gameBench.effort}).${price ? ` API list price is ${price}.` : ""}`;
    description = `${name}: ${gameBench.score}/100 on GameBench 2 at ${gameBench.cost}/program. Compare ${release.pricing ? "API prices and scores" : "scores"} with other models.`;
  } else if (cursor) {
    const result = `${pct(cursor.score)} at ${formatUsd(cursor.costPerTaskUsd)} per task on CursorBench with ${effortName(cursor.effort)} effort`;
    lead = `${intro} It scored ${result}.`;
    description = `${name} scored ${result}. Compare pass rates, API costs, and output tokens by effort.`;
  } else {
    const price = priceText(release, "per million input/output tokens");
    lead = `${intro} The catalog has no reviewed Terminal-Bench or Epoch AI scores for it.${price ? ` Its API price is ${price}.` : ""}`;
    description = `${name} (${lab(release)}, ${formatFullDate(release.releaseDate)}).${price ? ` API price ${priceText(release, "per million tokens")}.` : ""} Compare scores and pricing.`;
  }

  const questions: QA[] = [];
  if (run) {
    questions.push({
      q: `How does ${name} score on Terminal-Bench?`,
      a: `It passed ${run.successes} of ${run.trials} trials, ${pct(run.accuracy)}${run.ci95 !== null ? ` (±${run.ci95.toFixed(1)} points at 95% confidence)` : ""}, running in ${agentLabel(run)} ${effortPhrase(run.effort)}. Terminal-Bench has ${TERMINAL_BENCH.tasks} tasks; this run tried each ${trialsPerTask(run)} and was graded on version ${run.version} of the tasks.`,
    });
    questions.push({
      q: `How much does ${name} cost per attempt?`,
      a: `${
        run.costPerTaskUsd !== null
          ? `Its Terminal-Bench run reported ${formatUsd(run.costPerTaskUsd)} per attempt`
          : "It has no usable Terminal-Bench cost"
      } and used ${formatTokens(run.tokensPerTask.output)} output tokens per attempt. ${priceNote(run)} ${apiPriceSentence(release)}`.trim(),
    });
  } else if (release.pricing) {
    questions.push({
      q: `How much does ${name} cost?`,
      a: `${apiPriceSentence(release)} A cost per attempt needs a reviewed Terminal-Bench run.`,
    });
  }
  if (release.epoch.length > 0) {
    questions.push({
      q: `How does ${name} do on Epoch AI's benchmarks?`,
      a: `${EPOCH_BENCHMARKS.flatMap((meta) => {
        const scores = release.epoch.filter((s) => s.benchmark === meta.id);
        if (scores.length === 0) return [];
        const best = bestEpoch(release, meta.id)!;
        return [
          `${meta.label}: ${pct(best.score)}${scores.length > 1 || best.effort ? ` ${effortPhrase(best.effort)}` : ""}${scores.length > 1 ? `, of ${scores.length} settings run` : ""}.`,
        ];
      }).join(" ")} Scores are Epoch AI's, under CC BY 4.0.`,
    });
  }
  const predecessor = cat.predecessorOf(release);
  if (predecessor) {
    questions.push({
      q: `Is ${name} better than ${predecessor.name}?`,
      a: upgradeAnswer(release, predecessor),
    });
  }
  questions.push({
    q: `When was ${name} released?`,
    a: `${lab(release)} released ${name} on ${formatFullDate(release.releaseDate)}. ${
      release.deprecated
        ? supersededText(release, cat)
        : `It is current in this data as of ${formatFullDate(cat.dataset.snapshotDate)}.`
    }`,
  });

  return { description, lead, standing: standingText(release, cat), questions };
}

export type PairCopy = Readonly<{
  description: string;
  lead: string;
  budget: string;
  choose: readonly Readonly<{ release: ModelRelease; reasons: readonly string[] }>[];
  questions: readonly QA[];
}>;

const EPOCH_REASONS: Readonly<Record<EpochBenchmarkId, string>> = {
  mirrorCode: "You hand it long coding projects",
  gpqaDiamond: "You need graduate-level science",
  frontierMath: "You need hard math",
};

function chooseReasons(x: ModelRelease, y: ModelRelease, cat: Catalog): string[] {
  const reasons: string[] = [];
  const rx = x.terminalBench;
  const ry = y.terminalBench;
  if (rx && ry && compatible(rx, ry)) {
    if (rx.accuracy - ry.accuracy >= TB_TIE) {
      reasons.push(
        `You want the higher Terminal-Bench score: ${pct(rx.accuracy)} against ${pct(ry.accuracy)}.`,
      );
    }
    const cx = rx.costPerTaskUsd;
    const cy = ry.costPerTaskUsd;
    if (cx !== null && cy !== null && completeCost(rx) && completeCost(ry) && cy / cx >= 1.2) {
      reasons.push(`You want to spend less per attempt: ${formatUsd(cx)} against ${formatUsd(cy)} on Terminal-Bench.`);
    }
    const ox = rx.tokensPerTask.output;
    const oy = ry.tokensPerTask.output;
    if (ox > 0 && oy / ox >= 1.2) {
      reasons.push(`You want fewer output tokens: ${formatTokens(ox)} per attempt against ${formatTokens(oy)}.`);
    }
    const mx = rx.minutesPerTask;
    const my = ry.minutesPerTask;
    if (mx !== null && my !== null && my / mx >= 1.2) {
      reasons.push(`You want quicker runs: ${Math.round(mx)} minutes per attempt against ${Math.round(my)}.`);
    }
  } else if (rx && !ry) {
    reasons.push(
      `You want a measured coding agent result: ${pct(rx.accuracy)} of Terminal-Bench in ${rx.agent}, with no reviewed catalog run for ${y.name}.`,
    );
  }
  for (const meta of EPOCH_BENCHMARKS) {
    const a = bestEpoch(x, meta.id);
    const b = bestEpoch(y, meta.id);
    if (a && b && a.score - b.score >= epochTie(a, b)) {
      reasons.push(`${EPOCH_REASONS[meta.id]}: ${meta.label} ${pct(a.score)} against ${pct(b.score)}.`);
    }
  }
  const px = x.pricing;
  const py = y.pricing;
  if (px && py && px.outputPer1M < py.outputPer1M && px.inputPer1M <= py.inputPer1M) {
    reasons.push(
      `You pay by the token: ${priceText(x, "per million input/output tokens")} against ${priceText(y)}.`,
    );
  }
  if (px?.maxInputTokens && py?.maxInputTokens && px.maxInputTokens / py.maxInputTokens >= 1.2) {
    reasons.push(
      `You need longer inputs: up to ${formatContext(px.maxInputTokens)} tokens against ${formatContext(py.maxInputTokens)}.`,
    );
  }
  if (x.provider !== y.provider) {
    const harness = PROVIDERS[x.provider].harness;
    reasons.push(
      `You work in ${harness}, ${lab(x)}'s own coding agent${rx?.agent === harness ? ", where its Terminal-Bench run was made" : ""}.`,
    );
  }
  if (!x.deprecated && y.deprecated) {
    reasons.push(`You want a current model: ${supersededText(y, cat, y.name)}`);
  }
  if (x.deprecated) {
    reasons.push(`You have a setup pinned to it, though ${supersededText(x, cat)}`);
  }
  if (reasons.length === 0) {
    reasons.push("The shared results give no strong reason to prefer this model. Try both on a task you can verify.");
  }
  return reasons;
}

/** The two runs' cost per attempt, or their output tokens when a cost is missing. */
export function budgetText(a: ModelRelease, b: ModelRelease): string {
  const ra = a.terminalBench;
  const rb = b.terminalBench;
  if (!ra || !rb || !compatible(ra, rb)) return "";
  const ca = ra.costPerTaskUsd;
  const cb = rb.costPerTaskUsd;
  if (ca !== null && cb !== null && (!completeCost(ra) || !completeCost(rb))) {
    return `Reported means per attempt are ${formatUsd(ca)} for ${a.name} and ${formatUsd(cb)} for ${b.name}. Some trial prices are missing.`;
  }
  if (ca !== null && cb !== null) {
    const [cheap, dear] = ca <= cb ? [a, b] : [b, a];
    const low = Math.min(ca, cb);
    const high = Math.max(ca, cb);
    if (high / low < 1.05) {
      return `They cost about the same per attempt: ${formatUsd(ca)} for ${a.name} and ${formatUsd(cb)} for ${b.name}.`;
    }
    const gap = dear.terminalBench!.accuracy - cheap.terminalBench!.accuracy;
    const verdict =
      gap >= TB_TIE
        ? ` Its ${formatDelta(gap)} points cost ${formatRatio(high / low)} as much.`
        : gap > -TB_TIE
          ? " For scores this close, the cheaper run gives about the same for less."
          : ` ${cheap.name} also scores higher.`;
    return `${dear.name} costs ${formatUsd(high)} per attempt against ${formatUsd(low)} for ${cheap.name}.${verdict}`;
  }
  return `Cost comparison unavailable. In output tokens per attempt, ${a.name} used ${formatTokens(ra.tokensPerTask.output)} and ${b.name} ${formatTokens(rb.tokensPerTask.output)}.`;
}

export function commonScore(a: ModelRelease, b: ModelRelease) {
  for (const meta of EPOCH_BENCHMARKS) {
    const x = bestEpoch(a, meta.id);
    const y = bestEpoch(b, meta.id);
    if (x && y) return { meta, x, y };
  }
  return null;
}

export function pairTitle({ first: a, second: b }: ReleasePair) {
  const left = a.terminalBench;
  const right = b.terminalBench;
  const names = `${a.name} vs ${b.name}`;
  if (left && right) {
    if (!compatible(left, right)) return `${names} | Separate Terminal-Bench grades`;
    const price = left.costPerTaskUsd && right.costPerTaskUsd ? " and cost" : "";
    return `${names} | Terminal-Bench ${left.version}${price}`;
  }
  const shared = commonScore(a, b);
  if (shared) return `${names} | ${shared.meta.label} scores and test coverage`;
  return `${names} | ${a.pricing && b.pricing ? "API prices" : "Release dates"} and missing tests`;
}

function pairLead(a: ModelRelease, b: ModelRelease): string {
  const ra = a.terminalBench;
  const rb = b.terminalBench;
  if (ra && rb) {
    if (!compatible(ra, rb)) {
      return `${a.name} ran on Terminal-Bench ${ra.version} (${ra.trials} trials) and ${b.name} on ${rb.version} (${rb.trials}). The grading or trial counts differ, so we withhold a ranking.`;
    }
    const gap = Math.abs(ra.accuracy - rb.accuracy);
    const detail = gap === 0 ? "Both setups passed the same number of trials."
      : gap < TB_TIE ? "The gap is smaller than two tasks out of 66."
      : `${ra.accuracy > rb.accuracy ? a.name : b.name} led by ${gap.toFixed(2)} points in these runs.`;
    return `On Terminal-Bench ${ra.version}, ${a.name} passed ${ra.successes}/${ra.trials} (${ra.accuracy.toFixed(2)}%) in ${ra.agent} ${effortPhrase(ra.effort)}. ${b.name} passed ${rb.successes}/${rb.trials} (${rb.accuracy.toFixed(2)}%) in ${rb.agent} ${effortPhrase(rb.effort)}. ${detail}`;
  }
  const shared = commonScore(a, b);
  const noRun = ra || rb ? `${ra ? b.name : a.name} has no reviewed Terminal-Bench run in the catalog.`
    : "Neither model has a reviewed Terminal-Bench run in the catalog.";
  if (shared) {
    return `${noRun} On Epoch AI’s ${shared.meta.label}, ${a.name} scored ${pct(shared.x.score)} and ${b.name} scored ${pct(shared.y.score)} at their best published settings. This tests models outside a coding agent.`;
  }
  if (a.pricing && b.pricing) return `${noRun} Compare list prices of ${priceText(a)} and ${priceText(b)} per million input/output tokens, respectively. No shared coding test is available.`;
  return `${noRun} The catalog has no shared test for ${a.name} and ${b.name}.`;
}

export function pairCopy(pair: ReleasePair, cat: Catalog = defaultCatalog): PairCopy {
  const { first: a, second: b } = pair;
  const lead = pairLead(a, b);
  const budget = budgetText(a, b);
  const ra = a.terminalBench;
  const rb = b.terminalBench;

  const costLine = (r: ModelRelease) => {
    const run = r.terminalBench;
    const perToken = priceText(r, "per million input/output tokens");
    const perTask =
      run?.costPerTaskUsd != null ? `${formatUsd(run.costPerTaskUsd)} per Terminal-Bench attempt${completeCost(run) ? "" : " (board mean with incomplete prices)"}` :
        run?.costStatus === "conflict" ? "benchmark cost withheld because totals differ" : null;
    const parts = [perTask, perToken].filter(Boolean);
    return parts.length > 0 ? `${r.name}: ${parts.join(", ")}.` : `${r.name}: no price listed.`;
  };

  const questions: QA[] = [
    {
      q: `Is ${a.name} better than ${b.name} for coding?`,
      a: `${lead}${budget ? ` ${budget}` : ""}`,
    },
    {
      q: `Which is cheaper, ${a.name} or ${b.name}?`,
      a: `${costLine(a)} ${costLine(b)}`,
    },
  ];
  const sharedEpoch = EPOCH_BENCHMARKS.flatMap((meta) => {
    const x = bestEpoch(a, meta.id);
    const y = bestEpoch(b, meta.id);
    if (!x || !y) return [];
    const tie = Math.abs(x.score - y.score) < epochTie(x, y);
    return [
      `${meta.label}: ${pct(x.score)} against ${pct(y.score)}${tie ? ", within the margin of error" : ""}.`,
    ];
  });
  if (sharedEpoch.length > 0) {
    questions.push({
      q: `How do ${a.name} and ${b.name} compare on Epoch AI's benchmarks?`,
      a: `Best scores, ${a.name} first. ${sharedEpoch.join(" ")}`,
    });
  }
  questions.push({
    q: `When were ${a.name} and ${b.name} released?`,
    a: `${lab(a)} released ${a.name} on ${formatFullDate(a.releaseDate)}; ${lab(b)} released ${b.name} on ${formatFullDate(b.releaseDate)}.${a.deprecated ? ` ${supersededText(a, cat, a.name)}` : ""}${b.deprecated ? ` ${supersededText(b, cat, b.name)}` : ""}`,
  });

  const description = ra && rb && compatible(ra, rb)
    ? `${a.name} vs ${b.name} on Terminal-Bench ${ra.version}. ${ra.successes}/${ra.trials} vs ${rb.successes}/${rb.trials} passes. ${ra.costPerTaskUsd && rb.costPerTaskUsd
      ? `Reported means of ${formatUsd(ra.costPerTaskUsd)} vs ${formatUsd(rb.costPerTaskUsd)} per attempt.`
      : "Cost comparison withheld."}`
    : `${a.name} vs ${b.name}. ${lead}`;

  return {
    description,
    lead,
    budget,
    choose: [
      { release: a, reasons: chooseReasons(a, b, cat) },
      { release: b, reasons: chooseReasons(b, a, cat) },
    ],
    questions,
  };
}
