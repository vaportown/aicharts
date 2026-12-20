import { afterMiss, overlap, passAt } from "./attempts";
import { type ReleasePair } from "./catalog";
import { pairCopy } from "./copy";
import { compatible } from "./evidence";
import { percent, pilot, studySlugs } from "./scenario";
import { study } from "./study";

export function pairAnswer(pair: ReleasePair) {
  const { first: a, second: b } = pair;
  const left = a.terminalBench;
  const right = b.terminalBench;
  const compare = left && right && compatible(left, right);
  const pick = compare && pilot(a.slug, b.slug);
  const first = study.find((s) => pick && s.slug === pick.first);
  const other = study.find((s) => pick && s.slug === pick.other);
  const aligned = compare && [a, b].every((r) =>
    studySlugs.includes(r.slug) && study.find((s) => s.slug === r.slug)?.source === r.terminalBench?.gradeUrl);
  if (!aligned || !pick || !first || !other) {
    const summary = !compare ? pairCopy(pair).lead
      : `${a.name} passed ${left.successes}/${left.trials} trials and ${b.name} passed ${right.successes}/${right.trials}. These scores compare the tested setups.${left.costStatus === "conflict" || right.costStatus === "conflict" ? " We withheld a cost because the published totals disagree." : ""}`;
    return { summary, scenario: null, aligned };
  }
  const misses = afterMiss(first, other)!;
  const tasks = overlap(first, other);
  let summary: string;
  if (pick.mode === "start") {
    summary = pick.tries === 5
      ? `Even with five attempts, ${first.name} passed ${percent(passAt(first, 5))} of tasks at least once. ${other.name} averaged ${percent(passAt(other, 1))} on one attempt.`
      : `Two checked attempts with ${first.name} covered ${percent(passAt(first, 2))} of tasks against ${percent(passAt(other, 1))} for one ${other.name} attempt. A cost for checking each answer can change the cheaper option.`;
  } else if (first.slug === "gpt-6-3-astra") {
    summary = `${other.name} passed ${tasks.otherOnly} tasks ${first.name} missed all five times. On ${first.name}’s misses, the other ${first.name} attempts passed ${percent(misses.repeat)} and ${other.name} passed ${percent(misses.change)}.`;
  } else if (first.slug === "gemini-4-neon") {
    summary = `The setups finished ${Math.abs(first.successes - other.successes)} passes apart out of ${left.trials}. ${other.name} was regraded on the same attempts. The difference includes the agents and effort settings.`;
  } else {
    summary = `On the ${misses.misses} misses by ${first.name}, its other attempts passed ${percent(misses.repeat)} and ${other.name} passed ${percent(misses.change)}. This compares ${first.agent} with ${other.agent} as well as the models.`;
  }
  return { summary, scenario: pick, aligned };
}
