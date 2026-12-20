import { afterMiss, sensitivity, TRIALS } from "./attempts";
import { board, coverage, entryById, gradeUrl, submissionUrl } from "./board";
import { studySlugs, type Setup } from "./scenario";

export const study: Setup[] = studySlugs.map((slug) => {
  const match = board.matches[slug]!;
  const entry = entryById.get(match.id)!;
  if (!match.passes || !match.errors || match.tableSuccesses !== entry.successes) {
    throw new Error(`Cannot reconstruct ${slug} for the dated study`);
  }
  return {
    slug, name: match.name, agent: `${entry.agent} ${match.agentVersion}`, effort: entry.effort,
    source: gradeUrl(match.id), submission: submissionUrl(match.file),
    ci: entry.ci95, successes: entry.successes, passes: match.passes, errors: match.errors,
    mean: entry.totalUsd && coverage(entry.totalUsd, match) !== "conflict" ? entry.totalUsd / TRIALS : null,
    priced: match.pricedTrials,
  };
});

export function studyResults() {
  const results = study.flatMap((a) =>
    study.filter((b) => a.successes > b.successes).map((b) => {
      const observed = afterMiss(a, b)!;
      const checks = sensitivity(a, b);
      return {
        switchHigher: observed.gap > 0,
        omit: (checks.minimum ?? 0) > 0,
        clean: (checks.withoutErrors?.gap ?? 0) > 0,
      };
    }));
  const positive = results.filter((r) => r.switchHigher);
  return {
    pairs: study.length * (study.length - 1) / 2,
    unequal: results.length, positive: positive.length,
    omission: positive.filter((r) => r.omit).length,
    clean: positive.filter((r) => r.clean).length,
    both: positive.filter((r) => r.omit && r.clean).length,
    errors: study.reduce((n, s) => n + s.errors.reduce((x, y) => x + y, 0), 0),
  };
}
