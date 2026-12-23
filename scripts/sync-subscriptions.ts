#!/usr/bin/env bun
/**
 * Refresh data/harness-windows.json from local `vapor trail quota-windows`.
 *
 * Trail keys each harness by a SHA-256 of its provider login. Those keys and
 * the letters they map to stay strictly in private state outside this repo
 * (~/.local/state/vaportown/buildlog/harness-labels.json by default, or
 * VAPORTOWN_HARNESS_LABELS). Only anonymous letters ("Claude A", "Codex B")
 * reach data/harness-windows.json.
 *
 *   bun run scripts/sync-subscriptions.ts            refresh from local Trail
 *   bun run scripts/sync-subscriptions.ts --check    validate committed JSON only
 *   bun run scripts/sync-subscriptions.ts --input <file>  trial against saved JSON
 */
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  EMPTY_HARNESS_WINDOWS,
  HARNESS_LABELS_SCHEMA,
  assertAnonymous,
  assignHarnessLabels,
  mergeHarnessWindows,
  parseHarnessLabels,
  parseHarnessWindowsDataset,
  parseTrailQuotaWindows,
  type HarnessLabels,
  type TrailQuotaWindows,
} from "../lib/subscriptions/harness-windows";

const ROOT = resolve(import.meta.dir, "..");
export const HARNESS_WINDOWS_PATH = join(ROOT, "data", "harness-windows.json");
const OVERLAP_SECS = 14 * 86_400;

function defaultLabelsPath(env = process.env, input?: string): string | null {
  if (env.VAPORTOWN_HARNESS_LABELS) return resolve(env.VAPORTOWN_HARNESS_LABELS);
  if (input || env.TRAIL_DB) return null;
  const home = env.HOME ? resolve(env.HOME) : homedir();
  const state = env.XDG_STATE_HOME ? resolve(env.XDG_STATE_HOME) : join(home, ".local", "state");
  return join(state, "vaportown", "buildlog", "harness-labels.json");
}

function resolveTrailCommand(env = process.env): { command: string; argsPrefix: string[] } {
  for (const [command, argsPrefix] of [
    ["vapor", ["trail"]],
    ["vapor-trail", []],
  ] as const) {
    try {
      execFileSync(command, [...argsPrefix, "--version"], { env, stdio: "ignore" });
      return { command, argsPrefix: [...argsPrefix] };
    } catch {
      // Try next binary.
    }
  }
  return { command: "trail", argsPrefix: [] };
}

function writeAtomic(filePath: string, bytes: string, mode: number) {
  const temp = `${filePath}.tmp-${process.pid}`;
  writeFileSync(temp, bytes, { mode });
  chmodSync(temp, mode);
  renameSync(temp, filePath);
}

function readLabels(filePath: string): HarnessLabels {
  if (!existsSync(filePath)) return { schema: HARNESS_LABELS_SCHEMA, harnesses: [] };
  return parseHarnessLabels(JSON.parse(readFileSync(filePath, "utf8")));
}

function writeLabels(filePath: string, labels: HarnessLabels) {
  mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 });
  writeAtomic(filePath, JSON.stringify(labels, null, 2) + "\n", 0o600);
}

function runTrailQuotaWindows(since: number | undefined, env = process.env): TrailQuotaWindows | null {
  const trail = resolveTrailCommand(env);
  const args = [...trail.argsPrefix, "quota-windows", ...(since === undefined ? [] : ["--since", String(since)])];
  const result = spawnSync(trail.command, args, {
    env,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.error) throw new Error(`Could not run ${trail.command}: ${result.error.message}`);
  if (result.status === 2 && /unrecognized subcommand|unknown (?:sub)?command|invalid choice/i.test(result.stderr || "")) {
    return null;
  }
  if (result.status !== 0) {
    throw new Error(`trail quota-windows exited with status ${result.status}: ${(result.stderr || "").trim().split("\n")[0] ?? ""}`);
  }
  return parseTrailQuotaWindows(JSON.parse(result.stdout));
}

export function syncSubscriptions({
  input,
  since,
  labelsPath,
}: { input?: string; since?: number; labelsPath?: string } = {}) {
  const resolvedLabels = labelsPath ?? defaultLabelsPath(process.env, input);
  const trial = resolvedLabels === null;
  const scratch = trial ? mkdtempSync(join(tmpdir(), "aicharts-subscriptions-trial-")) : null;
  const activeLabelsPath = trial ? join(scratch!, "harness-labels.json") : resolvedLabels!;
  const destination = trial ? join(scratch!, "harness-windows.json") : HARNESS_WINDOWS_PATH;

  const previous =
    !trial && existsSync(HARNESS_WINDOWS_PATH)
      ? parseHarnessWindowsDataset(JSON.parse(readFileSync(HARNESS_WINDOWS_PATH, "utf8")))
      : EMPTY_HARNESS_WINDOWS;

  const labels = readLabels(activeLabelsPath);
  const known = new Set(labels.harnesses.map((row) => row.label));
  const missing = [...new Set(previous.windows.map((w) => w.harness))].filter((label) => !known.has(label));
  if (missing.length) {
    throw new Error(
      `The private harness labels at ${activeLabelsPath} lack ${missing.length} published harness(es). Restore the full label file before refreshing.`,
    );
  }

  let raw: TrailQuotaWindows | null;
  if (input) {
    raw = parseTrailQuotaWindows(JSON.parse(readFileSync(input, "utf8")));
  } else {
    const start =
      since ?? (previous.asOf ? Math.floor(Date.parse(previous.asOf + "T00:00:00Z") / 1000) - OVERLAP_SECS : undefined);
    raw = runTrailQuotaWindows(start);
    if (raw === null) {
      console.log("Skipped subscription windows: installed Trail lacks quota-windows.");
      return { skipped: true, dataset: previous };
    }
  }

  const nextLabels = assignHarnessLabels(labels, raw);
  const dataset = mergeHarnessWindows(previous, raw, nextLabels);
  assertAnonymous(dataset, nextLabels);
  if (nextLabels.harnesses.length !== labels.harnesses.length) writeLabels(activeLabelsPath, nextLabels);

  const bytes = JSON.stringify(dataset, null, 2) + "\n";
  if (!existsSync(destination) || readFileSync(destination, "utf8") !== bytes) {
    mkdirSync(dirname(destination), { recursive: true });
    writeAtomic(destination, bytes, 0o644);
  }
  const qualifying = dataset.windows.filter((w) => w.estimateUsd !== null).length;
  console.log(
    `✓ Subscription windows: ${dataset.windows.length} ${trial ? "in trial" : "published"} (${qualifying} qualifying), as of ${dataset.asOf ?? "no data"}.`,
  );
  return { skipped: false, dataset, trial, output: destination };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.includes("--check")) {
    const existing = parseHarnessWindowsDataset(JSON.parse(readFileSync(HARNESS_WINDOWS_PATH, "utf8")));
    assertAnonymous(existing);
    const qualifying = existing.windows.filter((w) => w.estimateUsd !== null).length;
    console.log(
      `✓ Checked data/harness-windows.json: ${existing.windows.length} windows (${qualifying} qualifying), ${existing.weeks.length} weekly totals, as of ${existing.asOf}.`,
    );
    process.exit(0);
  }
  const inputIdx = args.indexOf("--input");
  const labelsIdx = args.indexOf("--labels");
  const sinceIdx = args.indexOf("--since");
  syncSubscriptions({
    input: inputIdx >= 0 ? args[inputIdx + 1] : undefined,
    labelsPath: labelsIdx >= 0 ? args[labelsIdx + 1] : undefined,
    since: sinceIdx >= 0 ? Number(args[sinceIdx + 1]) : undefined,
  });
}
