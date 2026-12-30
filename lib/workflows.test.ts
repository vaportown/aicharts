import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { YAML } from "bun";

type Step = Readonly<{ name?: string; if?: string; uses?: string; run?: string }>;
type Job = Readonly<{ if?: string; uses?: string; steps?: readonly Step[] }>;
type Workflow = Readonly<{
  name: string;
  on: Readonly<Record<string, unknown>>;
  permissions: Readonly<Record<string, string>>;
  jobs: Readonly<Record<string, Job>>;
}>;

const workflow = (file: string) =>
  YAML.parse(readFileSync(new URL(`../.github/workflows/${file}`, import.meta.url), "utf8")) as Workflow;
const commands = (steps: readonly Step[]) =>
  steps.flatMap((step) => step.run?.split("\n").map((line) => line.trim()).filter(Boolean) ?? []);

const ci = workflow("ci.yml");
const refresh = workflow("refresh.yml");

test("a scheduled refresh runs every CI check before it delivers", () => {
  // The refresh commit carries its own changelog reason, which only pull requests check.
  const required = commands(ci.jobs.checks!.steps!.filter((step) => step.if !== "github.event_name == 'pull_request'"));
  expect(required).toContain("bun run check");
  expect(required).toContain("node_modules/.bin/ra walk compare-reasoning-cost");

  const steps = refresh.jobs.refresh!.steps!;
  const delivery = steps.findIndex((step) => step.run?.includes("gh pr merge"));
  const changed = "steps.refresh.outputs.changed == 'true'";
  expect(steps[delivery]!.if).toBe(changed);
  const checks = commands(steps.slice(0, delivery).filter((step) => step.if === changed));
  expect(required.filter((command) => !checks.includes(command))).toEqual([]);
});

test("CI runs on main after a refresh merges", () => {
  const after = workflow("refresh-ci.yml");
  expect(after.on).toEqual({ workflow_run: { workflows: [refresh.name], types: ["completed"], branches: ["main"] } });
  expect(after.jobs.main!.uses).toBe("./.github/workflows/ci.yml");
  expect(ci.on).toHaveProperty("workflow_call");
  expect(after.permissions).toEqual(ci.permissions);
});
