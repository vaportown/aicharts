import { TRIALS, validateCounts } from "./attempts";
import { board, coverage, entryById, gradeUrl, submissionUrl } from "./board";
import { studySlugs, type Setup } from "./scenario";

function setup(slug: string): Setup | null {
  const match = board.matches[slug]!;
  const entry = entryById.get(match.id)!;
  if (!match.passes || !match.errors || match.tableSuccesses !== entry.successes) return null;
  validateCounts({ passes: match.passes, errors: match.errors });
  return {
    slug, name: match.name, agent: `${entry.agent} ${match.agentVersion}`, effort: entry.effort,
    source: gradeUrl(match.id), submission: submissionUrl(match.file),
    ci: entry.ci95, successes: entry.successes, passes: match.passes, errors: match.errors,
    mean: entry.totalUsd && coverage(entry.totalUsd, match) !== "conflict" ? entry.totalUsd / TRIALS : null,
    priced: match.pricedTrials,
  };
}

export const expanded = Object.keys(board.matches).map(setup).filter((s) => s !== null);
export const study = studySlugs.map((slug) => {
  const row = expanded.find((s) => s.slug === slug);
  if (!row) throw new Error(`Cannot reconstruct ${slug} for the dated study`);
  return row;
});
