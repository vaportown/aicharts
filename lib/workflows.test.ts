import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { YAML } from "bun";

type Step = Readonly<{
  id?: string;
  if?: string;
  uses?: string;
  run?: string;
  env?: Readonly<Record<string, string>>;
  with?: Readonly<Record<string, unknown>>;
}>;
type Workflow = Readonly<{
  on: Readonly<Record<string, unknown>>;
  jobs: Readonly<Record<string, Readonly<{ if?: string; steps?: readonly Step[] }>>>;
}>;

const workflow = (file: string) =>
  YAML.parse(readFileSync(new URL(`../.github/workflows/${file}`, import.meta.url), "utf8")) as Workflow;
const commands = (steps: readonly Step[]) =>
  steps.flatMap((step) => step.run?.split("\n").map((line) => line.trim()).filter(Boolean) ?? []);
const using = (steps: readonly Step[], action: string) => steps.filter((step) => step.uses?.startsWith(`${action}@`));

const ci = workflow("ci.yml");
const checksJob = ci.jobs.checks!;
const refresh = workflow("refresh.yml");
const steps = refresh.jobs.refresh!.steps!;
const delivery = steps.findIndex((step) => step.run?.includes("gh pr merge"));
const merged = "refresh-merged";

function inTemporaryDirectory<T>(run: (dir: string) => T): T {
  const dir = mkdtempSync(path.join(tmpdir(), "aicharts-workflows-"));
  try {
    return run(dir);
  } finally {
    rmSync(dir, { recursive: true });
  }
}

test("a scheduled refresh runs CI's checks on what it delivers", () => {
  // Pull requests alone check the changelog reason, which the refresh commit carries.
  const ciSteps = checksJob.steps!.filter((step) => !step.if?.startsWith("github.event_name == "));
  expect(ciSteps.filter((step) => step.run && step.if)).toEqual([]);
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

const never = 1_000;

/** Runs the delivery step with stand-ins for its commands. The merge and the request for CI take effect on the given tries. */
function deliver({ merge = 1, start = 1 }) {
  return inTemporaryDirectory((dir) => {
    const log = path.join(dir, "calls");
    const stand = (name: string, body: string) => writeFileSync(path.join(dir, name), `#!/bin/bash\n${body}\n`, { mode: 0o755 });
    stand("sleep", "");
    stand("git", 'if [[ "$1" == rev-parse ]]; then echo checked-commit; fi');
    // Every other merge or view reports an error, even when the merge took effect.
    stand("gh", `
      echo "$*" >> "${log}"
      tries() { grep -c "^$1" "${log}"; }
      case "$1 $2" in
        "pr list") echo 7 ;;
        "pr merge") exit $(( $(tries "pr merge") % 2 )) ;;
        "pr view") if (( $(tries "pr merge") >= ${merge} )); then echo merged-commit; else exit $(( $(tries "pr view") % 2 )); fi ;;
        "api repos/o/r/dispatches") (( $(tries "api repos/o/r/dispatches") >= ${start} )) ;;
      esac`);
    const env = { PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: "o/r", GITHUB_SERVER_URL: "https://x", GITHUB_RUN_ID: "1" };
    const { exitCode } = Bun.spawnSync(["bash", "-e", "-c", steps[delivery]!.run!], { env });
    const calls = readFileSync(log, "utf8").trim().split("\n");
    return { exitCode, calls: calls.slice(calls.findIndex((call) => call.startsWith("pr merge"))) };
  });
}

test("a refresh merges the commit it checked, then starts CI on main", () => {
  const merge = "pr merge 7 --squash --delete-branch --match-head-commit checked-commit";
  const view = "pr view 7 --json mergeCommit --jq .mergeCommit.oid // empty";
  const start = `api repos/o/r/dispatches -f event_type=${merged} -f client_payload[commit]=merged-commit`;
  expect(deliver({})).toEqual({ exitCode: 0, calls: [merge, view, start] });
  expect(deliver({ merge: 3, start: 2 })).toEqual({ exitCode: 0, calls: [merge, view, merge, view, merge, view, start, start] });

  // It never asks for auto-merge, which could merge after the run, when nothing starts CI.
  const unmerged = deliver({ merge: never });
  expect(unmerged.exitCode).toBe(1);
  expect(new Set(unmerged.calls)).toEqual(new Set([merge, view]));

  const unstarted = deliver({ start: never });
  expect(unstarted.exitCode).toBe(1);
  expect(new Set(unstarted.calls)).toEqual(new Set([merge, view, start]));

  // Its branch is main plus the new data. From another branch it would merge that too.
  expect(refresh.jobs.refresh!.if).toBe("github.ref == 'refs/heads/main'");
}, 60_000);

test("CI that a refresh starts checks a main with its merge", () => {
  expect(ci.on).toHaveProperty("repository_dispatch", { types: [merged] });
  expect(checksJob.if).toBe("github.event_name != 'pull_request' || !github.event.pull_request.draft");
  expect(using(checksJob.steps!, "actions/checkout").map((step) => step.with?.ref)).toEqual([undefined]);
  const confirm = checksJob.steps!.find((step) => step.if === "github.event_name == 'repository_dispatch'")!;
  expect(confirm.env).toEqual({ MERGED: "${{ github.event.client_payload.commit }}" });

  inTemporaryDirectory((cwd) => {
    const env = {
      PATH: process.env.PATH,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
      ...Object.fromEntries(["AUTHOR", "COMMITTER"].flatMap((who) => [[`GIT_${who}_NAME`, "test"], [`GIT_${who}_EMAIL`, "test@example.com"]])),
    };
    const git = (...args: string[]) => Bun.spawnSync(["git", ...args], { cwd, env }).stdout.toString().trim();
    git("init");
    const [before, merge, after] = ["Before", "Merge", "After"].map((message) => {
      git("commit", "--allow-empty", "-m", message);
      return git("rev-parse", "HEAD");
    }) as [string, string, string];
    const passes = (head: string, MERGED: string) => {
      git("checkout", "--detach", head);
      return Bun.spawnSync(["bash", "-e", "-c", confirm.run!], { cwd, env: { ...env, MERGED } }).success;
    };
    expect(passes(merge, merge)).toBe(true);
    expect(passes(after, merge)).toBe(true);
    expect(passes(before, merge)).toBe(false);
    expect(passes(merge, "")).toBe(false);
  });
}, 60_000);
