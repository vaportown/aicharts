import { expect, test } from "bun:test";
import { afterMiss } from "./attempts";
import { board } from "./board";
import { studySlugs } from "./scenario";
import { expanded } from "./study";
import { groups, gaps, pairsCsv } from "./study-pairs";

test("the wider check includes only matched grids with the same grade and known errors", () => {
  const slugs = new Set(expanded.map((s) => s.slug));
  expect(slugs.size).toBe(23);
  expect(Object.keys(board.matches).filter((s) => !slugs.has(s)).sort()).toEqual(["claude-fable-5-1", "claude-opus-5"]);
  expect(studySlugs.every((s) => slugs.has(s))).toBe(true);
  for (const s of expanded) {
    expect(s.passes.reduce((sum, x) => sum + x, 0)).toBe(s.successes);
    expect(s.errors.length).toBe(66);
  }
});

test("counts partition by sample and by unrounded score gap", () => {
  const counts = (s: typeof groups.all) => [s.unequal, s.positive, s.both];
  expect([groups.original, groups.additional, groups.mixed, groups.all].map(counts))
    .toEqual([[65, 47, 37], [55, 17, 12], [132, 59, 49], [252, 123, 98]]);
  expect(groups.all.tied).toBe(2);
  expect(gaps.map(counts)).toEqual([[91, 78, 68], [38, 33, 22], [123, 12, 8]]);
});

test("the CSV reconstructs every ordered comparison starting from the higher score", () => {
  const [header, ...data] = pairsCsv().trim().split("\r\n");
  expect(header).toBe("first,alternative,cohort,first_passes,alternative_passes,gap_passes,misses,repeat_passes,repeat_pairings,switch_passes,switch_pairings,higher_after_miss,switch_higher_every_omission,switch_higher_excluding_errors");
  const records = new Map(data.map((line) => [line.split(",").slice(0, 2).join(","), line]));
  expect(data.length).toBe(252);
  expect(records.size).toBe(data.length);
  for (const a of expanded) for (const b of expanded) {
    if (a.successes <= b.successes) continue;
    let repeat = 0, change = 0, misses = 0;
    const deltas = a.passes.map((x, i) => {
      const y = b.passes[i]!;
      repeat += (5 - x) * x;
      change += (5 - x) * y;
      misses += 5 - x;
      return (5 - x) * (4 * y - 5 * x);
    });
    const delta = change * 4 - repeat * 5;
    const members = [a, b].filter((s) => studySlugs.includes(s.slug)).length;
    const key = a.slug + "," + b.slug;
    expect(records.get(key)).toBe([
      key, ["additional", "mixed", "original"][members], a.successes, b.successes,
      a.successes - b.successes, misses, repeat, misses * 4, change, misses * 5,
      delta === 0 ? "tie" : delta > 0 ? "switch" : "repeat",
      deltas.every((d) => delta > d), afterMiss(a, b, -1, true)!.gap > 0,
    ].join(","));
  }
});
