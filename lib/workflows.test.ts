import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { YAML } from "bun";

type Step = Readonly<{ id?: string; if?: string; uses?: string; run?: string; with?: Readonly<Record<string, unknown>> }>;
type Job = Readonly<{ outputs?: Readonly<Record<string, string>>; steps?: readonly Step[] }>;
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
const using = (steps: readonly Step[], action: string) => steps.filter((step) => step.uses?.startsWith(`${action}@`));

const ci = workflow("ci.yml");
const refresh = workflow("refresh.yml");
const steps = refresh.jobs.refresh!.steps!;
const delivery = steps.findIndex((step) => step.run?.includes("gh pr merge"));

test("a scheduled refresh runs CI's checks on what it delivers", () => {
  // The refresh commit carries its own changelog reason, which only pull requests check.
  const ciSteps = ci.jobs.checks!.steps!.filter((step) => step.if !== "github.event_name == 'pull_request'");
  const installs = commands(ciSteps).filter((command) => command.includes("install"));
  const checks = commands(ciSteps).filter((command) => !command.includes("install"));
  expect(checks).toContain("bun run check");
  expect(checks).toContain("node_modules/.bin/ra walk compare-reasoning-cost");

  // The preview is the last delivered file it writes, so every check comes after it.
  const before = commands(steps.slice(0, delivery));
  const preview = before.indexOf("bun run showcase");
  expect(before.slice(preview + 1)).toEqual(checks);
  expect(before.slice(0, preview)).toEqual(expect.arrayContaining(installs));

  const evidence = "actions/upload-artifact";
  expect(using(ciSteps, evidence)).toHaveLength(1);
  expect(using(steps, evidence)).toEqual(using(ciSteps, evidence));

  // A failed check stops the run, and only an unchanged dataset skips one.
  const afterRefresh = steps.slice(steps.findIndex((step) => step.id === "refresh") + 1);
  expect(new Set(afterRefresh.filter((step) => step.run).map((step) => step.if))).toEqual(
    new Set(["steps.refresh.outputs.changed == 'true'"]),
  );
  expect(JSON.stringify([ci, refresh])).not.toContain("continue-on-error");
});

/** Runs the delivery step with stand-ins for its commands. `gh pr merge` succeeds from the given try. */
function deliver(mergesOnTry: number) {
  const dir = mkdtempSync(path.join(tmpdir(), "aicharts-delivery-"));
  const calls = path.join(dir, "calls");
  const stand = (name: string, body: string) => writeFileSync(path.join(dir, name), `#!/bin/bash\n${body}\n`, { mode: 0o755 });
  try {
    stand("sleep", "");
    stand("git", 'if [[ "$1" == rev-parse ]]; then echo checked-commit; fi');
    stand("gh", [
      `echo "$*" >> "${calls}"`,
      `tries="$(grep -c '^pr merge' "${calls}")"`,
      'case "$1 $2" in',
      '  "pr list") echo 7 ;;',
      `  "pr merge") (( tries >= ${mergesOnTry} )) ;;`,
      `  "pr view") if (( tries >= ${mergesOnTry} )); then echo MERGED; else echo OPEN; fi ;;`,
      "esac",
    ].join("\n"));
    const env = { PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: "o/r", GITHUB_SERVER_URL: "https://x", GITHUB_RUN_ID: "1" };
    const { exitCode } = Bun.spawnSync(["bash", "-e", "-c", steps[delivery]!.run!], { env });
    const merges = readFileSync(calls, "utf8").split("\n").filter((call) => call.startsWith("pr merge"));
    return { exitCode, merges };
  } finally {
    rmSync(dir, { recursive: true });
  }
}

test("a refresh merges the commit it checked before it ends, or fails with no merge pending", () => {
  // Auto-merge would keep a merge pending after the run.
  const merge = "pr merge 7 --squash --delete-branch --match-head-commit checked-commit";
  expect(deliver(1)).toEqual({ exitCode: 0, merges: [merge] });
  expect(deliver(3)).toEqual({ exitCode: 0, merges: [merge, merge, merge] });
  const never = deliver(1000);
  expect(never.exitCode).toBe(1);
  expect(new Set(never.merges)).toEqual(new Set([merge]));
});

test("CI checks the commit a refresh merged", () => {
  const after = workflow("refresh-ci.yml");
  expect(after.on).toEqual({ workflow_run: { workflows: [refresh.name], types: ["completed"], branches: ["main"] } });
  expect(after.permissions).toEqual(ci.permissions);
  expect(after.jobs.merged!.outputs).toEqual({ sha: "${{ steps.find.outputs.sha }}" });
  expect(after.jobs.main).toEqual({
    name: "Main",
    needs: "merged",
    if: "needs.merged.outputs.sha != ''",
    uses: "./.github/workflows/ci.yml",
    with: { ref: "${{ needs.merged.outputs.sha }}" },
  } as Job);
  expect(ci.on).toHaveProperty("workflow_call.inputs.ref.required", true);
  expect(using(ci.jobs.checks!.steps!, "actions/checkout")[0]!.with).toHaveProperty("ref", "${{ inputs.ref }}");
});
