import { expect, test } from "bun:test";
import { afterMiss, allocation, overlap, passAt, sensitivity, validateCounts, TRIALS } from "./attempts";
import { board, coverage, validateBoard } from "./board";
import { citation, countsCsv, example, pilot, scenarioFrom, scenarioParams, scenarioRates } from "./scenario";
import { study } from "./study";
import { groups } from "./study-pairs";

const find = (slug: string) => study.find((r) => slug === r.slug)!;
const astra = find(example.first);
const carbon = find(example.other);
const sol = find("gpt-6-2-sol");

test("all rows reproduce five scores and every directional pair reopens", () => {
  validateBoard(board);
  let count = 0;
  for (const a of study) {
    expect(passAt(a, 1)).toBeCloseTo(a.successes / TRIALS, 12);
    for (const k of [2, 3, 4, 5]) expect(passAt(a, k)).toBeGreaterThanOrEqual(passAt(a, k - 1) - 1e-12);
    for (const b of study) {
      if (a === b) continue;
      const state = { ...example, first: a.slug, other: b.slug };
      expect(scenarioFrom(scenarioParams(state))).toEqual({ state, invalid: false });
      const m = afterMiss(a, b)!;
      // Independently enumerate all ordered pairs of distinct draws.
      let repeat = 0;
      let change = 0;
      a.passes.forEach((x, i) => {
        for (let first = x; first < 5; first++) {
          for (let second = 0; second < 5; second++) {
            if (second !== first && second < x) repeat++;
            if (second < b.passes[i]!) change++;
          }
        }
      });
      expect(m.repeat).toBeCloseTo(repeat / (m.misses * 4), 12);
      expect(m.change).toBeCloseTo(change / (m.misses * 5), 12);
      expect(m.misses).toBe(TRIALS - a.successes);
      count++;
    }
  }
  expect(count).toBe(132);
  expect(groups.original).toEqual({ pairs: 66, tied: 0, unequal: 65, positive: 47, omission: 38, clean: 45, both: 37, errors: 82 });
});

test("example, reverse, counterexample, no verifier, and invalid input", () => {
  expect(overlap(astra, carbon)).toEqual({ both: 45, otherOnly: 7, firstOnly: 4, neither: 10 });
  expect(afterMiss(astra, carbon)!.repeat).toBeCloseTo(50 / 420, 12);
  expect(afterMiss(astra, carbon)!.change).toBeCloseTo(211 / 525, 12);
  expect(sensitivity(astra, carbon).minimum).toBeGreaterThan(0);
  const h = find("gemini-4-hydrogen"), l = find("gpt-6-luna");
  expect(afterMiss(h, l)!.gap).toBeLessThan(0);
  expect(afterMiss(l, h)!.gap).toBeGreaterThan(0);
  expect(passAt(l, 5)).toBeCloseTo(19 / 66, 10);
  expect(passAt(sol, 2)).toBeCloseTo(.6803, 4);
  expect(allocation(sol.mean, 2, 0)!).toBeLessThan(astra.mean!);
  expect(allocation(sol.mean, 2, 3)!).toBeGreaterThan(allocation(astra.mean, 1, 3)!);
  expect(allocation(null, 1, 0)).toBeNull();
  expect(allocation(1, 5, -1)).toBeNull();
  expect(scenarioRates(astra, carbon, { ...example, verified: false })).toMatchObject({ conditional: false, k: 1 });
  expect(citation(astra, carbon, example)).toContain("40.19%");
  expect(countsCsv(study).trim().split("\r\n")).toHaveLength(67);
  expect(pilot("gemini-4-hydrogen", "gemini-3-5-flash-lite")).toBeNull();
  for (const q of ["first=x", "first=constructor", "other=" + astra.slug, "first=x&first=y", "verified=0", "tries=0", "mode=unknown"]) {
    expect(scenarioFrom(new URLSearchParams(q)).invalid).toBe(true);
  }
  const all = { passes: Array(66).fill(5), errors: Array(66).fill(0) };
  expect(afterMiss(all, carbon)).toBeNull();
  expect(() => passAt(all, 6)).toThrow();
  expect(() => validateCounts({ passes: [2], errors: [1] })).toThrow();
  expect(() => validateCounts({ ...all, errors: Array(66).fill(1) })).toThrow();
});

test("reject duplicated rows, incomplete prices, and inconsistent task evidence", () => {
  expect(() => validateBoard({ ...board, entries: [...board.entries, board.entries[0]!] })).toThrow();
  const match = board.matches[astra.slug]!;
  for (const change of [{ pricedTrials: 331 }, { passes: Array(66).fill(5) }, { errors: [] }, { id: "missing" }]) {
    expect(() => validateBoard({ ...board, matches: { ...board.matches, [astra.slug]: { ...match, ...change } } })).toThrow();
  }
  expect(coverage(10, { visibleCostUsd: 8, pricedTrials: 330 })).toBe("conflict");
  expect(coverage(10, { visibleCostUsd: 8, pricedTrials: 3 })).toBe("partial");
  expect(coverage(10, { visibleCostUsd: 10, pricedTrials: 330 })).toBe("complete");
  expect(coverage(null, { visibleCostUsd: 0, pricedTrials: 0 })).toBe("absent");
});

test("equal fractions across tasks keep a zero gap, including after error removal", () => {
  const row = (...passes: number[]) => ({ passes: passes.concat(Array(62).fill(5)), errors: Array(66).fill(0) });
  const a = row(1, 2, 3, 0);
  const b = row(3, 2, 1, 0);
  // Each estimate is 2/7. Summing decimal fractions can change the sign.
  expect(afterMiss(a, b)?.gap).toBe(0);
  expect(afterMiss(a, b, -1, true)?.gap).toBe(0);
});
