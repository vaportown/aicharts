import { afterMiss, sensitivity, TRIALS, TRIES } from "./attempts";
import { studySlugs } from "./scenario";
import { expanded, study } from "./study";

// The calculator keeps its priced sample. The wider check uses grades alone.
const pairs = expanded.flatMap((a) =>
  expanded.filter((b) => a.successes > b.successes).map((b) => {
    const observed = afterMiss(a, b);
    if (!observed) throw new Error(`No misses for ${a.slug}`);
    const checks = sensitivity(a, b);
    const members = Number(studySlugs.includes(a.slug)) + Number(studySlugs.includes(b.slug));
    return {
      a, b, observed, gapPasses: a.successes - b.successes,
      cohort: members === 2 ? "original" : members === 1 ? "mixed" : "additional",
      omit: (checks.minimum ?? 0) > 0,
      clean: (checks.withoutErrors?.gap ?? 0) > 0,
    };
  }));

function summarize(rows: typeof pairs) {
  const positive = rows.filter((r) => r.observed.gap > 0);
  return {
    unequal: rows.length, positive: positive.length,
    tied: rows.filter((r) => r.observed.gap === 0).length,
    omission: positive.filter((r) => r.omit).length,
    clean: positive.filter((r) => r.clean).length,
    both: positive.filter((r) => r.omit && r.clean).length,
  };
}

export const groups = {
  original: {
    ...summarize(pairs.filter((r) => r.cohort === "original")),
    pairs: study.length * (study.length - 1) / 2,
    errors: study.reduce((n, s) => n + s.errors.reduce((x, y) => x + y, 0), 0),
  },
  mixed: summarize(pairs.filter((r) => r.cohort === "mixed")),
  additional: summarize(pairs.filter((r) => r.cohort === "additional")),
  all: summarize(pairs),
};

// Descriptive bands chosen after seeing the results. Use unrounded pass counts.
export const gaps = [
  { label: "Up to 10", min: 0, max: 10 },
  { label: "Over 10 to 20", min: 10, max: 20 },
  { label: "Over 20", min: 20, max: 100 },
].map(({ label, min, max }) => ({
  label,
  ...summarize(pairs.filter(({ gapPasses }) => gapPasses * 100 > min * TRIALS && gapPasses * 100 <= max * TRIALS)),
}));

export function pairsCsv() {
  return [
    ["first", "alternative", "cohort", "first_passes", "alternative_passes", "gap_passes", "misses",
      "repeat_passes", "repeat_pairings", "switch_passes", "switch_pairings", "higher_after_miss",
      "switch_higher_every_omission", "switch_higher_excluding_errors"],
    ...pairs.map(({ a, b, cohort, gapPasses, observed, omit, clean }) => {
      const { misses, repeat, change, gap } = observed;
      const repeats = misses * (TRIES - 1);
      const switches = misses * TRIES;
      return [
        a.slug, b.slug, cohort, a.successes, b.successes, gapPasses, misses,
        Math.round(repeat * repeats), repeats, Math.round(change * switches), switches,
        gap === 0 ? "tie" : gap > 0 ? "switch" : "repeat", omit, clean,
      ];
    }),
  ].map((r) => r.join(",")).join("\r\n") + "\r\n";
}
