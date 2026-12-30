import { expect, test } from "bun:test";
import { buildCatalog, catalog } from "./catalog";
import { agentLead, harnessGroups, bestRun } from "./agents";
import { pairCopy } from "./copy";
import { completeCost, gradeNote } from "./evidence";
import { release, run } from "./test-fixtures";
import { validateDataset } from "../scripts/refresh-data";

test("catalog answers follow the common grade and each agent's current best run", () => {
  const { releases, pairs } = catalog;
  const runs = releases.flatMap((r) => r.terminalBench ?? []);
  expect(runs.length).toBeGreaterThanOrEqual(24);
  expect(new Set(runs.map((r) => r.version)).size).toBe(1);
  expect(catalog.find("claude-opus-5-5")!.terminalBench!.successes).toBe(217);
  for (const run of runs.filter((r) => !r.reviewedOn)) {
    expect(run.originalSuccesses).toBe(run.successes);
    expect(run.originalVersion).toBe(run.version);
  }
  const groups = harnessGroups();
  const lead = agentLead(groups);
  for (const group of groups) {
    const best = bestRun(group.runs);
    expect(best.run.accuracy).toBe(Math.max(...group.runs.map((r) => r.run.accuracy)));
    expect(lead).toContain(best.release.name);
    expect(lead).toContain(`${best.run.accuracy.toFixed(1)}%`);
  }
  for (const pair of pairs) {
    const copy = pairCopy(pair);
    expect(copy.choose.flatMap(c => c.reasons).join(" ")).not.toContain("matches or beats");
  }
  const compared = pairs.filter(({ first, second }) =>
    first.terminalBench && second.terminalBench && first.terminalBench.version === second.terminalBench.version);
  expect(compared.length).toBeGreaterThanOrEqual(163);
});

test("a better run breaks a Claude Code tie without claiming savings from an unverified price", () => {
  const claude = (name: string, score: number, cost: number) =>
    release(name.toLowerCase(), name, "anthropic", "2026-12-01", null, run(score, cost, { agent: "Claude Code" }));
  const tied = [claude("First", 60, 12), claude("Second", 60, 3)];
  const groups = (releases: typeof tied) => harnessGroups(undefined, buildCatalog({ ...catalog.dataset, releases }));
  const [group] = groups(tied);
  expect(bestRun(group!.runs).release.name).toBe("Second");
  expect(agentLead([group!])).toContain("Second and First tied in Claude Code with 198/330 passes each");

  const rival = release("rival", "Rival", "openai", "2026-12-02", null,
    run(70, 1, { agent: "Codex", costStatus: "unreviewed", pricedTrials: 0 }));
  const lead = agentLead(groups([...tied, claude("New", 70, 10), rival]));
  expect(lead).toContain("70.0% for Claude Code with New");
  expect(lead).not.toContain("tied in Claude Code");
  expect(lead).not.toContain("10.0×");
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
  expect(completeCost({ ...sample, costStatus: "unreviewed" })).toBe(false);
  expect(gradeNote({ ...sample, tableSuccesses: null })).not.toContain("null");
  expect(gradeNote(run(60, 1))).toBe("Graded on 4.1.");
  const pair = catalog.findPair("gpt-6-3-astra-vs-gemini-4-carbon")!;
  expect(pairCopy(pair).questions[1]!.a).toContain("incomplete prices");
});

test("prices round once and match the reviewed board on every surface", () => {
  for (const { terminalBench: run } of catalog.releases) {
    if (run?.costPerTaskUsd != null) {
      expect(run.costPerTaskUsd).toBe(run.reportedCostUsd! / run.trials);
    }
  }
});

test("a missing selection does not mean the publisher has no attempts or API rates", async () => {
  const { board } = await import("./board");
  const { modelCopy } = await import("./copy");
  const astra = catalog.find("gpt-6-astra")!;
  expect(board.entries.filter(e => e.model === astra.name)).toHaveLength(5);
  expect(astra.terminalBench).toBeNull();
  expect(modelCopy(astra).lead).toContain("reviewed");
  const gemma = catalog.find("gemma-4-31b-it-qat")!;
  expect(modelCopy(gemma).description).not.toContain("with Google API prices");
  const { GET } = await import("../app/llms.txt/route");
  const response = await GET().text();
  for (const m of [gemma, catalog.find("gemini-3-5-flash-lite")!]) {
    const line = response.split("\n").find(s => s.startsWith(`- [${m.name}]`))!;
    expect(line).toContain("GPQA Diamond");
  }
});

test("a partial upstream download cannot silently drop tested settings", () => {
  const ds = catalog.dataset;
  for (const field of ["epoch", "gameBench", "cursorBench"] as const) {
    const dropped = ds.releases.map(row => {
      const entries = row[field];
      return entries && entries.length > 1 ? { ...row, [field]: entries.slice(1) } : row;
    });
    expect(() => validatePublication({ ...ds, releases: dropped }, ds)).toThrow("Partial refresh");
  }
});
