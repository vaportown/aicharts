import { expect, test } from "bun:test";
import { catalog } from "./catalog";
import { agentLead, harnessGroups, bestRun } from "./agents";
import { pairCopy } from "./copy";
import { completeCost } from "./evidence";
import { validateDataset } from "../scripts/refresh-data";

test("catalog answers follow the common grade, including the tie in Claude Code", () => {
  const { releases, pairs } = catalog;
  const runs = releases.flatMap((r) => r.terminalBench ?? []);
  expect(runs.length).toBeGreaterThanOrEqual(24);
  expect(new Set(runs.map((r) => r.version)).size).toBe(1);
  expect(catalog.find("claude-opus-5-5")!.terminalBench!.successes).toBe(217);
  const groups = harnessGroups();
  const claude = groups.find((g) => g.harness.name === "Claude Code")!;
  expect(bestRun(claude.runs)?.release.slug).toBe("claude-opus-5-5");
  expect(agentLead(groups)).not.toContain("10.0×");
  const compared = pairs.filter(({ first, second }) =>
    first.terminalBench && second.terminalBench && first.terminalBench.version === second.terminalBench.version);
  expect(compared.length).toBeGreaterThanOrEqual(163);
});

test("a different grader cannot produce a winner, savings or a score gap", () => {
  const pair = catalog.pairs.find((p) => p.first.terminalBench && p.second.terminalBench)!;
  const different = { ...pair.second, terminalBench: { ...pair.second.terminalBench!, version: "3.9" } };
  const answer = pairCopy({ ...pair, second: different });
  expect(answer.lead).toContain("3.9");
  expect(answer.budget).toBe("");
  expect(answer.choose.flatMap((v) => v.reasons).join(" ")).not.toMatch(/higher Terminal|spend less per/);
  expect(answer.description).toContain("3.9");
});

test("a partial import or inconsistent result does not validate", () => {
  const ds = catalog.dataset;
  const index = ds.releases.findIndex((r) => r.terminalBench);
  for (const change of [{ trials: 329 }, { successes: 19.5 }, { accuracy: 2 }]) {
    const releases = ds.releases.map((r, i) => i === index
      ? { ...r, terminalBench: { ...r.terminalBench!, ...change } } : r);
    expect(() => validateDataset({ ...ds, releases })).toThrow();
  }
});

import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { publish, reviewDataset, validatePublication } from "../scripts/refresh-data";
import { stale } from "./evidence";

test("aborted publish, missing file, mixed grade, and stale check preserve the last good result", () => {
  const dir = mkdtempSync(join(tmpdir(), "aicharts-test-"));
  try {
    const file = join(dir, "releases.json");
    const ds = catalog.dataset;
    publish(ds, file);
    const before = readFileSync(file, "utf8");
    expect(() => reviewDataset(ds, [])).toThrow("Missing or changed");
    expect(() => publish(ds, file, () => { throw new Error("interrupted"); })).toThrow("interrupted");
    expect(() => publish({ ...ds, releases: ds.releases.slice(1) }, file)).toThrow();
    expect(() => validatePublication({ ...ds, releases: ds.releases.map((r) =>
      !r.terminalBench ? r : { ...r, terminalBench: { ...r.terminalBench, version: "4.0" } }) })).toThrow();
    expect(readdirSync(dir)).toEqual(["releases.json"]);
    expect(readFileSync(file, "utf8")).toBe(before);
    expect(stale("2026-12-20", Date.parse("2026-12-27"))).toBe(true);
    expect(stale("2026-12-20", Date.parse("2026-12-26"))).toBe(false);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("unreviewed and partially documented totals cannot support cost advice", () => {
  const sample = catalog.find("claude-opus-5-5")!.terminalBench!;
  expect(completeCost(sample)).toBe(true);
  expect(completeCost({ ...sample, pricedTrials: 329 })).toBe(false);
  expect(completeCost({ ...sample, costStatus: undefined })).toBe(false);
  const pair = catalog.findPair("gpt-6-3-astra-vs-gemini-4-carbon")!;
  expect(pairCopy(pair).questions[1]!.a).toContain("incomplete prices");
});
