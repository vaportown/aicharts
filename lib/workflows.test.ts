import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { YAML } from "bun";

type Step = Readonly<{
  name?: string;
  id?: string;
  if?: string;
  uses?: string;
  run?: string;
  env?: Readonly<Record<string, string>>;
  with?: Readonly<Record<string, unknown>>;
}>;
type Workflow = Readonly<{
  on: Readonly<Record<string, unknown>>;
  concurrency: Readonly<{ group: string }>;
  jobs: Readonly<Record<string, Readonly<{ if?: string; needs?: readonly string[]; steps?: readonly Step[] }>>>;
}>;

const workflow = (file: string) =>
  YAML.parse(readFileSync(new URL(`../.github/workflows/${file}`, import.meta.url), "utf8")) as Workflow;
/** What the steps do, in order: each command, and each action with its inputs. Checkouts show none, because only CI needs the history. */
const work = (list: readonly Step[]) =>
  list.flatMap(({ uses, with: inputs = {}, run = "" }) => {
    if (!uses) return run.split("\n").map((line) => line.trim()).filter(Boolean);
    return uses.startsWith("actions/checkout@") ? uses : `${uses} ${JSON.stringify(Object.entries(inputs).sort())}`;
  });

const ci = workflow("ci.yml");
const checksJob = ci.jobs.checks!;
const refresh = workflow("refresh.yml");
const steps = refresh.jobs.refresh!.steps!;
const delivery = steps.findIndex((step) => step.run?.includes("gh pr merge"));
const merged = "refresh-merged";
const onPullRequest = "github.event_name == 'pull_request'";
const onMerge = "github.event_name == 'repository_dispatch'";
const publication = "github.repository == 'vaportown/aicharts' && github.ref == 'refs/heads/main' && github.run_attempt == 1 && (github.event_name == 'push' || github.event_name == 'repository_dispatch')";

function inTemporaryDirectory<T>(run: (dir: string) => T): T {
  const dir = mkdtempSync(path.join(tmpdir(), "aicharts-workflows-"));
  try {
    return run(dir);
  } finally {
    rmSync(dir, { recursive: true });
  }
}

/** Runs a step's script. It finds only the commands that `env` or `standIns` supply, so it cannot reach this checkout or GitHub. */
const succeeds = (step: Step, cwd: string, env: Readonly<Record<string, string | undefined>>, standIns = "") =>
  Bun.spawnSync(["/bin/bash", "-e", "-c", `${standIns}\n${step.run}`], { cwd, env: { PATH: "/dev/null", ...env } }).success;

test("a release or a listing alone starts delivery at each of the five scheduled checks", () => {
  expect(refresh.on.schedule).toEqual([{ cron: "23 1,6,11,16,21 * * *" }]);
  const check = steps.find((step) => step.id === "refresh")!;
  for (const file of ["data/releases.json", "data/listings.json"]) {
    expect(steps[delivery]!.run!.split("\n").find(line => line.trim().startsWith("git add "))?.split(" ")).toContain(file);
    inTemporaryDirectory((cwd) => {
      const GITHUB_OUTPUT = path.join(cwd, "output");
      expect(succeeds(check, cwd, { GITHUB_OUTPUT }, `
        bun() { :; }
        git() { [[ " $* " != *" ${file} "* ]]; }
      `)).toBe(true);
      expect(readFileSync(GITHUB_OUTPUT, "utf8")).toBe("changed=true\n");
    });
  }
});

test("only a main publication can notify search engines, once, after the browser checks", () => {
  const steps = checksJob.steps!;
  expect(steps.at(-2)?.run).toBe("bun run check:journal:browser");
  expect(steps.at(-1)).toEqual({
    name: "Notify IndexNow of published model changes",
    if: publication,
    env: { INDEXNOW_KEY: "${{ secrets.AICHARTS_INDEXNOW_KEY }}" },
    run: "bun scripts/notify-models.ts --send",
  });
  expect(steps.filter(s => s.if === publication)).toHaveLength(1);
  expect(JSON.stringify([ci, refresh]).match(/AICHARTS_INDEXNOW_KEY/g)).toHaveLength(1);
});

test("a scheduled refresh runs CI's checks on what it delivers", () => {
  // The refresh reports Required itself, so it covers every job that Required needs.
  expect(ci.jobs.required!.needs).toEqual(["checks"]);
  // A refresh already carries the changelog reason. Checking out the merge and
  // notifying search engines both happen only after the data passes every gate.
  const ciSteps = checksJob.steps!.filter((step) => step.if !== onPullRequest && step.if !== onMerge && step.if !== publication);
  expect(ciSteps.filter((step) => step.run && step.if)).toEqual([]);
  const all = work(ciSteps);
  const setup = all.filter((item, index) => index < all.indexOf("bun run check") || item.includes(" install "));
  const checks = all.filter((item) => !setup.includes(item));
  expect(checks).toContain("bun run check");
  expect(checks).toContain("node_modules/.bin/ra walk compare-reasoning-cost");

  // The preview is the last delivered file it writes, so every check comes after it.
  const before = work(steps.slice(0, delivery));
  const preview = before.indexOf("bun run showcase");
  expect(before.slice(preview + 1)).toEqual(checks);
  expect(before.slice(0, preview).filter((item) => setup.includes(item))).toEqual(setup);

  // A failed check stops the run, and only an unchanged dataset skips one.
  const evidence = ciSteps.find((step) => step.uses?.startsWith("actions/upload-artifact@"))!;
  const refreshed = steps.findIndex((step) => step.id === "refresh");
  for (const [index, step] of steps.entries()) {
    const condition = step.uses === evidence.uses ? evidence.if : "steps.refresh.outputs.changed == 'true'";
    expect(step.if).toBe(index > refreshed ? condition : undefined);
  }
  expect(JSON.stringify([ci, refresh])).not.toContain("continue-on-error");
});

test("a refresh stops before the checkout on any branch but main", () => {
  const starts = (GITHUB_REF: string) => inTemporaryDirectory((cwd) => succeeds(steps[0]!, cwd, { GITHUB_REF }));
  expect(["refs/heads/main", "refs/heads/Main", "refs/heads/main-2", "refs/tags/main"].filter(starts)).toEqual(["refs/heads/main"]);
  expect(steps[0]!.if).toBeUndefined();
});

const never = 1_000;

/** Runs the delivery step with functions for its commands. The merge and the request for CI take effect on the given tries. */
function deliver({ merge = 1, start = 1 }) {
  // Every other merge or view reports an error, even when the merge took effect.
  const standIns = `
    tries() { /usr/bin/grep -c "^$1" calls; }
    date() { echo 2026-12-29; }
    sleep() { :; }
    git() { if [[ "$1" == rev-parse ]]; then echo checked-commit; fi; }
    gh() {
      echo "$*" >> calls
      case "$1 $2" in
        "pr list") echo 7 ;;
        "pr merge") return $(( $(tries "pr merge") % 2 )) ;;
        "pr view") if (( $(tries "pr merge") >= ${merge} )); then echo merged-commit; else return $(( $(tries "pr view") % 2 )); fi ;;
        "api repos/o/r/dispatches") (( $(tries "api repos/o/r/dispatches") >= ${start} )) ;;
      esac
    }`;
  return inTemporaryDirectory((cwd) => {
    const env = { GITHUB_REPOSITORY: "o/r", GITHUB_SERVER_URL: "https://x", GITHUB_RUN_ID: "1" };
    const success = succeeds(steps[delivery]!, cwd, env, standIns);
    const calls = readFileSync(path.join(cwd, "calls"), "utf8").trim().split("\n");
    return { success, calls: calls.slice(calls.findIndex((call) => call.startsWith("pr list"))) };
  });
}

test("a refresh merges the commit it checked, then starts CI on the merge", () => {
  // Its own pull request, not one from a fork's branch of the same name.
  const list = "pr list --head automation/data-refresh --base main --state open --json number,isCrossRepository --jq map(select(.isCrossRepository | not))[0].number // empty";
  const merge = "pr merge 7 --squash --delete-branch --match-head-commit checked-commit";
  const view = 'pr view 7 --json headRefOid,mergeCommit --jq select(.headRefOid == "checked-commit") | .mergeCommit.oid // empty';
  const start = `api repos/o/r/dispatches -f event_type=${merged} -f client_payload[commit]=merged-commit`;
  expect(deliver({})).toEqual({ success: true, calls: [list, merge, view, start] });
  expect(deliver({ merge: 3, start: 2 })).toEqual({
    success: true,
    calls: [list, merge, view, merge, view, merge, view, start, start],
  });

  // It never asks for auto-merge, which could merge after the run, when nothing starts CI.
  const unmerged = deliver({ merge: never });
  expect(unmerged.success).toBe(false);
  expect(new Set(unmerged.calls)).toEqual(new Set([list, merge, view]));

  const unstarted = deliver({ start: never });
  expect(unstarted.success).toBe(false);
  expect(new Set(unstarted.calls)).toEqual(new Set([list, merge, view, start]));
}, 60_000);

test("CI that a refresh starts tests the merge, even when main has moved on", () => {
  expect(ci.on).toHaveProperty("repository_dispatch", { types: [merged] });
  expect(checksJob.if).toBe("github.event_name != 'pull_request' || !github.event.pull_request.draft");
  // Each commit has its own group, so the run for a newer commit cannot replace this one.
  expect(ci.concurrency.group).toEndWith("|| github.event.client_payload.commit || github.sha }}");

  // Every event checks out its own commit. Only this one then moves, before anything uses the files.
  const [checkout, change, ...later] = checksJob.steps! as readonly [Step, Step, ...Step[]];
  expect(checkout.uses).toStartWith("actions/checkout@");
  expect(checkout.with).toEqual({ "fetch-depth": 0 });
  expect(change.if).toBe(onMerge);
  expect(change.env).toEqual({ MERGED: "${{ github.event.client_payload.commit }}" });
  const onTheMerge = work(later.filter((step) => step.if !== onPullRequest));
  expect(onTheMerge.join("\n")).not.toMatch(/\bgit\b|github\.sha|GITHUB_SHA|actions\/checkout/);

  inTemporaryDirectory((cwd) => {
    const env = {
      PATH: process.env.PATH,
      // Git uses this repository or none, and nobody's settings.
      GIT_DIR: path.join(cwd, ".git"),
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
      ...Object.fromEntries(["AUTHOR", "COMMITTER"].flatMap((who) => [[`GIT_${who}_NAME`, "test"], [`GIT_${who}_EMAIL`, "test@example.com"]])),
    };
    const git = (...args: string[]) => Bun.spawnSync(["git", ...args], { cwd, env }).stdout.toString().trim();
    const file = path.join(cwd, "data");
    git("init");
    const [before, merge, after] = ["before", "merge", "after"].map((content) => {
      writeFileSync(file, content);
      git("add", "data");
      git("commit", "-m", content);
      return git("rev-parse", "HEAD");
    }) as [string, string, string];
    /** What the later steps read when main's latest commit is `main`, or null when the run stops. */
    const tested = (main: string, MERGED: string) => {
      git("checkout", "--detach", main);
      return succeeds(change, cwd, { ...env, MERGED }) ? readFileSync(file, "utf8") : null;
    };
    expect(tested(merge, merge)).toBe("merge");
    // Another commit reached main between the merge and this event.
    expect(tested(after, merge)).toBe("merge");
    // A commit that main does not have, no commit, and names that could move.
    expect(tested(before, merge)).toBeNull();
    expect(["", "HEAD", merge.slice(0, 7)].map((commit) => tested(after, commit))).toEqual([null, null, null]);
  });
}, 60_000);
