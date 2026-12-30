// Builds data/releases.json from openly licensed sources:
// - DuelLab GameBench 2 (CC BY 4.0): reasoning settings with complete scores and costs.
// - Terminal-Bench leaderboard submissions (Apache-2.0): one agent run per model,
//   with accuracy, cost and tokens per trial.
// - Epoch AI's benchmark data (CC BY 4.0): GPQA Diamond, MirrorCode and
//   FrontierMath Tiers 1–3 scores, and release dates.
// - LiteLLM's model price list (MIT): list API prices and input limits.
//
//   bun run scripts/refresh-data.ts            fetch, and write if anything changed
//   bun run scripts/refresh-data.ts --force    fetch and write
//   bun run scripts/refresh-data.ts --check    validate the committed file only
//   bun run scripts/refresh-data.ts --from-raw <dir>
//       read <dir>/tb/*.json, <dir>/epoch/benchmark_data.zip and
//       <dir>/litellm/prices.json instead of fetching. Include
//       <dir>/gamebench/reasoning-variants.json for GameBench 2 results.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { board, reviewedRun, validateBoard } from "../lib/board";
import { TRIALS } from "../lib/attempts";
import { leadGameBench } from "../lib/measures";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { inflateRawSync } from "node:zlib";
import {
  GAME_BENCH,
  PROVIDER_IDS,
  type CursorBenchRun,
  type DataSource,
  type EffortSlug,
  type EpochBenchmarkId,
  type EpochScore,
  type GameBenchRun,
  type ModelPricing,
  type ModelRelease,
  type ProviderId,
  type ReleaseDataset,
  type TerminalBenchRun,
} from "../lib/types";

const DATA_PATH = path.join(import.meta.dir, "..", "data", "releases.json");
const TARGET_PROVIDERS = new Set<ProviderId>(PROVIDER_IDS);
const MIN_RELEASE_DATE = "2026-06-01";
const USER_AGENT = "aicharts-refresh/3.0 (+https://aicharts.io)";

const TB_LISTING_URL =
  "https://api.github.com/repos/harbor-framework/terminal-bench/contents/leaderboard/submissions";
const TB_FILE_URL = "https://github.com/harbor-framework/terminal-bench/blob/main/leaderboard/submissions/";
const EPOCH_ZIP_URL = "https://epoch.ai/data/benchmark_data.zip";
const GAME_BENCH_URL =
  "https://huggingface.co/datasets/DuelLab/gamebench-2-results/resolve/main/leaderboard/reasoning-variants.json";
const LITELLM_URL =
  "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json";
const OPENROUTER_URL = "https://openrouter.ai/api/v1/models";
const MODELS_DEV_URL = "https://models.dev/api.json";

const OPENROUTER_SOURCE: DataSource = {
  id: "openrouter",
  name: "OpenRouter models catalog",
  url: "https://openrouter.ai/models",
  license: "Public API",
  licenseUrl: "https://openrouter.ai/terms",
  attribution: "OpenRouter public model catalog API (openrouter.ai/api/v1/models).",
  covers: "API token pricing, context windows, open-weight flags, and live model catalog exhaustiveness checks.",
};

const MODELS_DEV_SOURCE: DataSource = {
  id: "models-dev",
  name: "models.dev catalog",
  url: "https://models.dev",
  license: "MIT",
  licenseUrl: "https://github.com/anomalyco/models.dev/blob/dev/LICENSE",
  attribution: "models.dev open model database (models.dev/api.json), MIT License.",
  covers: "Model release metadata, API pricing fallback, context limits, and open-weight catalog exhaustiveness checks.",
};

export const SOURCES: readonly DataSource[] = [
  {
    id: "terminal-bench",
    name: "Terminal-Bench leaderboard",
    url: "https://www.tbench.ai/?version=4.1",
    license: "Apache-2.0",
    licenseUrl: "https://github.com/harbor-framework/terminal-bench/blob/main/LICENSE",
    attribution: "Terminal-Bench leaderboard submissions, harbor-framework/terminal-bench, Apache License 2.0.",
    covers:
      "Grades, trial counts, and reported costs from the 4.1 board. Original agent, effort, token counts, and duration from the linked submissions.",
  },
  {
    id: "epoch-ai",
    name: "Epoch AI, Capabilities & benchmarking",
    url: "https://epoch.ai/benchmarks",
    license: "CC-BY-4.0",
    licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
    attribution:
      "Epoch AI, ‘Capabilities & benchmarking’. Published online at epoch.ai. Retrieved from ‘https://epoch.ai/benchmarks’ [online resource].",
    covers: "GPQA Diamond, MirrorCode, FrontierMath Tiers 1–3, CursorBench coding sessions, and release dates.",
  },
  {
    id: "litellm",
    name: "LiteLLM model prices",
    url: "https://github.com/BerriAI/litellm/blob/main/model_prices_and_context_window.json",
    license: "MIT",
    licenseUrl: "https://github.com/BerriAI/litellm/blob/main/LICENSE",
    attribution: "LiteLLM model_prices_and_context_window.json, Copyright (c) 2023 Berri AI, MIT License.",
    covers: "List API prices per million tokens and maximum input tokens.",
  },
];

/**
 * Hand-kept facts the sources lack: launch pages, a release date for a model
 * no source has scored yet, and supersessions the family rule cannot see.
 */
type Curation = Readonly<{
  announcementUrl?: string;
  releaseDate?: string;
  /** Overrides the family rule; null keeps a release current. */
  supersededOn?: string | null;
}>;

const CURATION: Readonly<Record<string, Curation>> = {
  "gemini-4-neon": { announcementUrl: "https://deepmind.google/models/gemini/", releaseDate: "2026-11-18" },
  "gpt-6-2-astra": { announcementUrl: "https://developers.openai.com/api/docs/models/gpt-6.2-astra" },
  "gpt-6-2-sol": { announcementUrl: "https://developers.openai.com/api/docs/models/gpt-6.2-sol" },
  "gemini-4-hydrogen": {
    announcementUrl:
      "https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-4-hydrogen/",
  },
  "claude-fable-5-2": { announcementUrl: "https://www.anthropic.com/claude-fable-and-mythos-5-2" },
  "gemini-4-carbon": {
    announcementUrl:
      "https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-4-carbon/",
  },
  "gpt-6-1-terra": { announcementUrl: "https://developers.openai.com/api/docs/models/gpt-6.1-terra" },
  "claude-haiku-5-5": { announcementUrl: "https://www.anthropic.com/claude-haiku-5-5" },
  "gemini-4-argon": {
    announcementUrl: "https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-4-argon/",
  },
  "gpt-6-1-sol": { announcementUrl: "https://developers.openai.com/api/docs/models/gpt-6.1-sol" },
  "claude-sonnet-5-5": { announcementUrl: "https://www.anthropic.com/claude-sonnet-5-5" },
  "claude-opus-5-5": { announcementUrl: "https://www.anthropic.com/claude-opus-5-5" },
  "gpt-6-sol": { announcementUrl: "https://developers.openai.com/api/docs/models/gpt-6-sol" },
  "gpt-6-luna": { announcementUrl: "https://developers.openai.com/api/docs/models/gpt-6-luna" },
  "gpt-6-astra": { announcementUrl: "https://openai.com/index/gpt-6-astra/" },
  // Gemini 4 Hydrogen took over the Flash line's place in Google's lineup.
  "gemini-3-8-flash": {
    announcementUrl: "https://ai.google.dev/gemini-api/docs/models/gemini-3.8-flash",
    supersededOn: "2026-11-12",
  },
  "claude-fable-5-1": { announcementUrl: "https://www.anthropic.com/claude-fable-and-mythos-5-1" },
  "claude-opus-5": { announcementUrl: "https://www.anthropic.com/news/claude-opus-5" },
  "gemini-3-5-flash-lite": {
    announcementUrl:
      "https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-3-6-flash-3-5-flash-lite-3-5-flash-cyber/",
  },
  "gemini-3-6-flash": {
    announcementUrl:
      "https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-3-6-flash-3-5-flash-lite-3-5-flash-cyber/",
  },
  "gpt-5-6-terra": { announcementUrl: "https://developers.openai.com/api/docs/models/gpt-5.6-terra" },
  "gpt-5-6-luna": { announcementUrl: "https://developers.openai.com/api/docs/models/gpt-5.6-luna" },
};

/** Epoch model groups that are not separate API releases. */
const EXCLUDED_EPOCH_GROUPS = new Set(["GPT-6 Luna Decisions"]);

const EPOCH_FILES: Readonly<Record<string, EpochBenchmarkId>> = {
  "mirrorcode.csv": "mirrorCode",
  "gpqa_diamond.csv": "gpqaDiamond",
  "frontiermath_tiers_1_3_v2.csv": "frontierMath",
};
const EPOCH_ORDER: readonly EpochBenchmarkId[] = ["mirrorCode", "gpqaDiamond", "frontierMath"];

const EFFORTS: readonly EffortSlug[] = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
const PROVIDER_ORDER: Readonly<Record<ProviderId, number>> = {
  google: 0,
  openai: 1,
  anthropic: 2,
  deepseek: 3,
  moonshot: 4,
  zai: 5,
  qwen: 6,
};

const round = (n: number, places: number) => Number(n.toFixed(places));
const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const httpsOrNull = (s: unknown) => (typeof s === "string" && s.startsWith("https://") ? s : null);

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[.\s/]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/\bqwen-(\d)/g, "qwen$1")
    .replace(/^-|-$/g, "");
}

function effortSlug(raw: unknown): EffortSlug | null {
  const s = typeof raw === "string" ? raw.toLowerCase() : "";
  return (EFFORTS as readonly string[]).includes(s) ? (s as EffortSlug) : null;
}

// ---------------------------------------------------------------- ZIP and CSV

/**
 * Reads the named files out of a ZIP archive (stored or deflated entries,
 * matched by base name). Enough for Epoch's download; no ZIP64.
 */
export function readZipEntries(zip: Uint8Array, wanted: ReadonlySet<string>): Map<string, string> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const decoder = new TextDecoder();
  let end = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error("Not a ZIP archive");
  const count = view.getUint16(end + 10, true);
  let p = view.getUint32(end + 16, true);
  const out = new Map<string, string>();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new Error("Bad ZIP central directory");
    const method = view.getUint16(p + 10, true);
    const compressedSize = view.getUint32(p + 20, true);
    const nameLength = view.getUint16(p + 28, true);
    const extraLength = view.getUint16(p + 30, true);
    const commentLength = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = decoder.decode(zip.subarray(p + 46, p + 46 + nameLength));
    p += 46 + nameLength + extraLength + commentLength;
    const base = name.split("/").pop() ?? name;
    if (!wanted.has(base) || out.has(base)) continue;
    if (view.getUint32(local, true) !== 0x04034b50) throw new Error(`Bad ZIP entry ${name}`);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = zip.subarray(start, start + compressedSize);
    if (method === 0) out.set(base, decoder.decode(data));
    else if (method === 8) out.set(base, decoder.decode(inflateRawSync(data, { maxOutputLength: 64 << 20 })));
    else throw new Error(`Unsupported ZIP compression ${method} on ${name}`);
  }
  return out;
}

/** RFC 4180 CSV: quoted fields may hold commas, doubled quotes and line breaks. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const source = text.replace(/^﻿/, "");
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!;
    if (quoted) {
      if (c !== '"') field += c;
      else if (source[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && source[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  const [header, ...body] = rows;
  if (!header) return [];
  return body
    .filter((r) => r.some((f) => f !== ""))
    .map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""])));
}

// ---------------------------------------------------------- Terminal-Bench

type TbFile = Readonly<{ name: string; text: string }>;

type TbCandidate = Readonly<{
  file: string;
  slug: string;
  name: string;
  provider: ProviderId;
  modelUrl: string | null;
  releaseDate: string | null;
  regrade: boolean;
  /** Same trials, same bill: a regrade shares these with the run it regraded. */
  fingerprint: string;
  durationSec: number | null;
  run: TerminalBenchRun;
}>;

const TB_ORGS: Readonly<Record<string, ProviderId>> = {
  Anthropic: "anthropic",
  OpenAI: "openai",
  Google: "google",
  DeepSeek: "deepseek",
  "Moonshot AI": "moonshot",
  Moonshot: "moonshot",
  "Z.ai": "zai",
  "Zhipu AI": "zai",
  "Z.ai (Zhipu AI)": "zai",
  Alibaba: "qwen",
  Qwen: "qwen",
};

function tbVersion(leaderboard: unknown): string {
  const match = typeof leaderboard === "string" ? /^(\d+)-(\d+)-\d+$/.exec(leaderboard) : null;
  return match ? `${match[1]}.${match[2]}` : "4.0";
}

function parseTbFile(file: TbFile): TbCandidate | null {
  // biome-ignore lint/suspicious/noExplicitAny: upstream JSON, checked field by field below
  let j: any;
  try {
    j = JSON.parse(file.text);
  } catch {
    console.warn(`! Skipped ${file.name}: not JSON`);
    return null;
  }
  const meta = j?.metadata ?? {};
  const filter = j?.source_filter ?? {};
  const m = j?.metrics ?? {};
  const provider = TB_ORGS[meta?.model_org?.label];
  const label = String(meta?.model_display?.label ?? "").trim();
  const modelKey =
    typeof filter.model_name === "string" && filter.model_name.trim() ? filter.model_name.trim() : label;
  if (!provider || !modelKey) return null;
  const trials = Number(m.n_trials);
  const accuracy = Number(m.accuracy);
  if (!(trials > 0) || !Number.isFinite(accuracy)) {
    console.warn(`! Skipped ${file.name}: no trials or accuracy`);
    return null;
  }
  const name = provider === "anthropic" && label && !/^claude\b/i.test(label) ? `Claude ${label}` : label;
  const cost = Number(m.total_cost_usd);
  const output = Number(m.output_tokens);
  const total = Number(m.total_tokens);
  const duration = Number(m.avg_trial_duration_sec);
  const agentVersion = typeof filter.agent_version === "string" ? filter.agent_version : null;
  const effort = effortSlug(meta.reasoning_effort ?? filter.reasoning_effort);
  const tail = modelKey.split("/").pop() ?? modelKey;
  return {
    file: file.name,
    slug: slugify(tail),
    name,
    provider,
    modelUrl: httpsOrNull(meta?.model_display?.url),
    releaseDate: isDate(meta.date) ? meta.date : null,
    regrade: /regrade/i.test(file.name),
    fingerprint: [modelKey, agentVersion, effort, trials, m.output_tokens, m.total_cost_usd].join("|"),
    durationSec: duration > 0 ? duration : null,
    run: {
      version: tbVersion(j.leaderboard),
      agent: String(meta?.agent_display?.label ?? filter.agent ?? "Unknown agent"),
      agentVersion,
      agentUrl: httpsOrNull(meta?.agent_display?.url),
      effort,
      accuracy: round(accuracy, 2),
      ci95: Number.isFinite(Number(m.accuracy_ci95_half_width)) ? round(Number(m.accuracy_ci95_half_width), 2) : null,
      trials,
      successes: Number.isFinite(Number(m.successes)) ? Number(m.successes) : Math.round((accuracy / 100) * trials),
      costPerTaskUsd: cost > 0 ? round(cost / trials, 4) : null,
      tokensPerTask: {
        total: total > 0 ? Math.round(total / trials) : 0,
        output: output > 0 ? Math.round(output / trials) : 0,
      },
      minutesPerTask: null,
      sourceUrl: `${TB_FILE_URL}${encodeURIComponent(file.name)}`,
      ...(cost > 0 && { reportedCostUsd: cost }),
    },
  };
}

/**
 * One run per model: the newest dataset version, then the lab's own agent,
 * then the newest submission. A regrade reports the regrade job's duration,
 * so it borrows the minutes of the run it regraded.
 */
export function pickTerminalBenchRuns(files: readonly TbFile[]): Map<string, TbCandidate> {
  const candidates = files.map(parseTbFile).filter((c): c is TbCandidate => c !== null);
  const ownAgent: Readonly<Record<ProviderId, string>> = {
    anthropic: "Claude Code",
    openai: "Codex",
    google: "Antigravity CLI",
    deepseek: "Claude Code",
    moonshot: "Claude Code",
    zai: "Claude Code",
    qwen: "Claude Code",
  };
  const versionNumber = (v: string) => {
    const [major = 0, minor = 0] = v.split(".").map(Number);
    return major * 1000 + minor;
  };
  const bySlug = new Map<string, TbCandidate[]>();
  for (const c of candidates) bySlug.set(c.slug, [...(bySlug.get(c.slug) ?? []), c]);
  const picked = new Map<string, TbCandidate>();
  for (const [slug, list] of bySlug) {
    const sorted = [...list].sort(
      (a, b) =>
        versionNumber(b.run.version) - versionNumber(a.run.version) ||
        Number(b.run.agent === ownAgent[b.provider]) - Number(a.run.agent === ownAgent[a.provider]) ||
        b.file.localeCompare(a.file),
    );
    const best = sorted[0]!;
    const original = best.regrade
      ? list.find((c) => !c.regrade && c.fingerprint === best.fingerprint)
      : best;
    const seconds = original?.durationSec ?? null;
    picked.set(slug, {
      ...best,
      run: { ...best.run, minutesPerTask: seconds === null ? null : round(seconds / 60, 1) },
    });
  }
  return picked;
}

// ------------------------------------------------------------------- Epoch AI

type EpochGroup = {
  name: string;
  provider: ProviderId;
  releaseDate: string | null;
  scores: Map<string, EpochScore>;
};

const EPOCH_ORGS: Readonly<Record<string, ProviderId>> = {
  Anthropic: "anthropic",
  OpenAI: "openai",
  Google: "google",
  "Google DeepMind": "google",
  DeepSeek: "deepseek",
  Moonshot: "moonshot",
  "Moonshot AI": "moonshot",
  "Z.ai": "zai",
  "Zhipu AI": "zai",
  "Z.ai (Zhipu AI)": "zai",
  Alibaba: "qwen",
  Qwen: "qwen",
};

/**
 * Splits an Epoch model version such as "claude-opus-5-5_max" into its
 * setting. Fallback reruns, Pro modes and short-context variants are not
 * the release's own runs and are left out.
 */
export function epochEffort(version: string): { effort: EffortSlug | null } | null {
  const cut = version.lastIndexOf("_");
  const base = cut === -1 ? version : version.slice(0, cut);
  const suffix = cut === -1 ? "" : version.slice(cut + 1).toLowerCase();
  if (base.includes("-fallback")) return null;
  if (suffix === "" || suffix === "unknown") return { effort: null };
  const effort = effortSlug(suffix);
  return effort ? { effort } : null;
}

export function readEpoch(files: ReadonlyMap<string, string>): Map<string, EpochGroup> {
  const metadata = files.get("model_metadata.csv");
  if (!metadata) throw new Error("Epoch download has no model_metadata.csv");
  const versions = new Map<string, Readonly<{ group: string; provider: ProviderId; date: string | null }>>();
  for (const row of parseCsv(metadata)) {
    const provider = EPOCH_ORGS[row.organization ?? ""];
    const group = (row.model_group ?? "").trim();
    if (!row.model_version || !provider || !group || EXCLUDED_EPOCH_GROUPS.has(group)) continue;
    versions.set(row.model_version, { group, provider, date: isDate(row.date) ? row.date : null });
  }

  const groups = new Map<string, EpochGroup>();
  const groupFor = (name: string, provider: ProviderId, date: string | null) => {
    const slug = slugify(name);
    const group = groups.get(slug) ?? { name, provider, releaseDate: null, scores: new Map() };
    if (date && (!group.releaseDate || date < group.releaseDate)) group.releaseDate = date;
    groups.set(slug, group);
    return group;
  };
  for (const v of versions.values()) groupFor(v.group, v.provider, v.date);

  for (const [file, benchmark] of Object.entries(EPOCH_FILES)) {
    const text = files.get(file);
    if (!text) throw new Error(`Epoch download has no ${file}`);
    for (const row of parseCsv(text)) {
      const version = row["Model version"] ?? "";
      const known = versions.get(version);
      const setting = epochEffort(version);
      if (!known || !setting) continue;
      const best = Number.parseFloat(row["Best score (across scorers)"] ?? "");
      const mean = Number.parseFloat(row.mean_score ?? "");
      const value = Number.isFinite(best) ? best : mean;
      if (!Number.isFinite(value) || value < 0 || value > 1) continue;
      const stderr = Number.parseFloat(row.stderr ?? "");
      const runOn = isDate((row["Started at"] ?? "").slice(0, 10)) ? row["Started at"]!.slice(0, 10) : null;
      const score: EpochScore = {
        benchmark,
        effort: setting.effort,
        score: round(value * 100, 1),
        stderr: Number.isFinite(stderr) ? round(stderr * 100, 1) : null,
        runOn,
      };
      const group = groupFor(known.group, known.provider, known.date);
      const key = `${benchmark}:${setting.effort ?? "default"}`;
      const held = group.scores.get(key);
      // A rerun of the same setting replaces the older run.
      if (!held || (score.runOn ?? "") > (held.runOn ?? "")) group.scores.set(key, score);
    }
  }
  return groups;
}

function cursorBenchEffort(version: string, reasoningLevel: string): EffortSlug | null {
  const fromVersion = epochEffort(version);
  if (fromVersion?.effort) return fromVersion.effort;
  const normalized = reasoningLevel.trim().toLowerCase();
  if (normalized === "extra high") return "xhigh";
  return effortSlug(normalized);
}

/**
 * Reads CursorBench multi-effort coding runs from Epoch AI's archive
 * (`cursorbench_external.csv`), matching model versions to catalog groups via
 * `model_metadata.csv`. Returns null when the archive omits the CSV.
 */
export function readCursorBench(
  files: ReadonlyMap<string, string>,
): Map<string, Readonly<{ provider: ProviderId; slug: string; name: string; releaseDate: string | null; runs: Map<EffortSlug, CursorBenchRun> }>> | null {
  const csv = files.get("cursorbench_external.csv");
  if (!csv) return null;
  const metadata = files.get("model_metadata.csv");
  const versions = new Map<string, Readonly<{ group: string; provider: ProviderId; date: string | null }>>();
  if (metadata) {
    for (const row of parseCsv(metadata)) {
      const provider = EPOCH_ORGS[row.organization ?? ""];
      const group = (row.model_group ?? "").trim();
      if (!row.model_version || !provider || !group || EXCLUDED_EPOCH_GROUPS.has(group)) continue;
      versions.set(row.model_version, { group, provider, date: isDate(row.date) ? row.date : null });
    }
  }
  const byModel = new Map<
    string,
    { provider: ProviderId; slug: string; name: string; releaseDate: string | null; runs: Map<EffortSlug, CursorBenchRun> }
  >();
  for (const row of parseCsv(csv)) {
    const version = (row["Model version"] ?? "").trim();
    if (!version || version.includes("-fallback")) continue;
    const known = versions.get(version);
    const provider = known?.provider ?? EPOCH_ORGS[row.Organization ?? ""];
    if (!provider) continue;
    const effort = cursorBenchEffort(version, row["Reasoning level"] ?? "");
    if (!effort) continue;
    const rawScore = Number.parseFloat(row.Score ?? "");
    const cost = Number.parseFloat(row["Cost per task"] ?? "");
    const tokens = Number.parseFloat(row["Tokens per task"] ?? "");
    const steps = Number.parseFloat(row["Steps per task"] ?? "");
    if (!Number.isFinite(rawScore) || rawScore < 0 || rawScore > 1) continue;
    if (!Number.isFinite(cost) || cost <= 0) continue;
    if (!Number.isFinite(tokens) || tokens <= 0) continue;
    const fallbackBase = version.replace(/_[^_]+$/, "");
    const name = known?.group ?? fallbackBase;
    const slug = slugify(name);
    if (!slug) continue;
    const releaseDate = known?.date ?? (isDate(row["Release date"]) ? row["Release date"]! : null);
    const key = `${provider}:${slug}`;
    const entry = byModel.get(key) ?? { provider, slug, name, releaseDate, runs: new Map<EffortSlug, CursorBenchRun>() };
    if (releaseDate && (!entry.releaseDate || releaseDate < entry.releaseDate)) entry.releaseDate = releaseDate;
    entry.runs.set(effort, {
      effort,
      score: round(rawScore * 100, 1),
      costPerTaskUsd: round(cost, 4),
      tokensPerTask: Math.round(tokens),
      stepsPerTask: Number.isFinite(steps) && steps > 0 ? Math.round(steps) : null,
    });
    byModel.set(key, entry);
  }
  return byModel;
}

function sortedScores(scores: Iterable<EpochScore>): EpochScore[] {
  const level = (e: EffortSlug | null) => (e === null ? -1 : EFFORTS.indexOf(e));
  return [...scores].sort(
    (a, b) => EPOCH_ORDER.indexOf(a.benchmark) - EPOCH_ORDER.indexOf(b.benchmark) || level(a.effort) - level(b.effort),
  );
}

// --------------------------------------- LiteLLM, OpenRouter, and models.dev

export type CatalogMeta = Readonly<{
  provider: ProviderId;
  slug: string;
  name: string;
  releaseDate: string | null;
  pricing: ModelPricing | null;
  openWeight: boolean;
}>;

const OPENROUTER_ORGS: Readonly<Record<string, ProviderId>> = {
  anthropic: "anthropic",
  openai: "openai",
  google: "google",
  deepseek: "deepseek",
  moonshotai: "moonshot",
  "z-ai": "zai",
  qwen: "qwen",
};

const MODELS_DEV_ORGS: Readonly<Record<string, ProviderId>> = {
  anthropic: "anthropic",
  openai: "openai",
  google: "google",
  deepseek: "deepseek",
  moonshotai: "moonshot",
  zhipuai: "zai",
  zai: "zai",
  alibaba: "qwen",
  qwen: "qwen",
};

const NON_TEXT_MODEL_RE =
  /(?:embed|embedding|image|imagen|veo|lyria|sora|whisper|tts|audio|speech|realtime|transcribe|moderation|guard|rerank|ocr|vl-|vision-exp|omni-audio|search-preview|deep-research|computer-use|nano-banana|live-translate|-highspeed|-prime|-healthcare|-legal|macaron)/i;

export function readOpenRouter(raw: unknown): Map<string, CatalogMeta> {
  const out = new Map<string, CatalogMeta>();
  const rows = (raw as { data?: unknown[] } | null)?.data;
  if (!Array.isArray(rows)) return out;
  for (const item of rows) {
    // biome-ignore lint/suspicious/noExplicitAny: upstream JSON, checked field by field below
    const row = item as any;
    const id = typeof row?.id === "string" ? row.id : "";
    if (!id || id.startsWith("~") || id.includes(":")) continue;
    const slash = id.indexOf("/");
    if (slash <= 0) continue;
    const org = id.slice(0, slash).toLowerCase();
    const provider = OPENROUTER_ORGS[org];
    if (!provider) continue;
    const modelPart = id.slice(slash + 1);
    if (NON_TEXT_MODEL_RE.test(modelPart)) continue;
    const outMods = Array.isArray(row?.architecture?.output_modalities) ? row.architecture.output_modalities : null;
    if (outMods && !outMods.includes("text")) continue;
    const slug = slugify(modelPart);
    if (!slug) continue;
    const prompt = Number(row?.pricing?.prompt);
    const completion = Number(row?.pricing?.completion);
    const cacheRead = Number(row?.pricing?.input_cache_read);
    const maxInput = Number(row?.context_length);
    const pricing: ModelPricing | null =
      prompt > 0 && completion > 0
        ? {
            inputPer1M: round(prompt * 1e6, 4),
            outputPer1M: round(completion * 1e6, 4),
            cachedInputPer1M: cacheRead > 0 ? round(cacheRead * 1e6, 4) : null,
            maxInputTokens: maxInput > 0 ? maxInput : null,
          }
        : null;
    const createdSec = Number(row?.created);
    const releaseDate =
      Number.isFinite(createdSec) && createdSec > 1_577_836_800
        ? new Date(createdSec * 1000).toISOString().slice(0, 10)
        : null;
    const key = `${provider}:${slug}`;
    if (!out.has(key)) {
      out.set(key, {
        provider,
        slug,
        name:
          typeof row?.name === "string" && row.name.trim()
            ? row.name.trim().replace(/^[^:]{2,24}:\s+/, "")
            : modelPart,
        releaseDate,
        pricing,
        openWeight: row?.is_open_weight === true,
      });
    }
  }
  return out;
}

export function readModelsDev(raw: unknown): Map<string, CatalogMeta> {
  const out = new Map<string, CatalogMeta>();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [orgKey, entry] of Object.entries(raw as Record<string, unknown>)) {
    const provider = MODELS_DEV_ORGS[orgKey.toLowerCase()];
    if (!provider) continue;
    // biome-ignore lint/suspicious/noExplicitAny: upstream JSON, checked field by field below
    const models = (entry as any)?.models;
    if (!models || typeof models !== "object") continue;
    for (const [modelId, modelRaw] of Object.entries(models as Record<string, unknown>)) {
      // biome-ignore lint/suspicious/noExplicitAny: upstream JSON, checked field by field below
      const m = modelRaw as any;
      if (!modelId || modelId.includes(":") || NON_TEXT_MODEL_RE.test(modelId)) continue;
      if (/-latest$/i.test(modelId)) continue;
      if (orgKey.toLowerCase() === "alibaba" && !/^qwen/i.test(modelId)) continue;
      const outMods = Array.isArray(m?.modalities?.output) ? m.modalities.output : null;
      if (outMods && !outMods.includes("text")) continue;
      const tail = modelId.split("/").pop() ?? modelId;
      const slug = slugify(tail);
      if (!slug) continue;
      const input = Number(m?.cost?.input);
      const output = Number(m?.cost?.output);
      const cacheRead = Number(m?.cost?.cache_read);
      const maxInput = Number(m?.limit?.context);
      const pricing: ModelPricing | null =
        input > 0 && output > 0
          ? {
              inputPer1M: round(input, 4),
              outputPer1M: round(output, 4),
              cachedInputPer1M: cacheRead > 0 ? round(cacheRead, 4) : null,
              maxInputTokens: maxInput > 0 ? maxInput : null,
            }
          : null;
      const releaseDate = isDate(m?.release_date) ? m.release_date : null;
      const key = `${provider}:${slug}`;
      const existing = out.get(key);
      if (!existing || (!existing.pricing && pricing)) {
        out.set(key, {
          provider,
          slug,
          name: typeof m?.name === "string" && m.name.trim() ? m.name.trim() : tail,
          releaseDate: existing?.releaseDate ?? releaseDate,
          pricing: existing?.pricing ?? pricing,
          openWeight: existing?.openWeight || m?.open_weights === true,
        });
      }
    }
  }
  return out;
}

/** LiteLLM's keys: claude-opus-5-5, gpt-6.2-sol, gemini/gemini-4-carbon. */
function litellmKeys(provider: ProviderId, name: string): string[] {
  const dashed = name.toLowerCase().trim().replace(/\s+/g, "-");
  const slug = slugify(name);
  if (provider === "anthropic") return [dashed.replace(/\./g, "-"), dashed, slug];
  if (provider === "openai") return [dashed, `openai/${dashed}`, slug];
  if (provider === "google") return [`gemini/${dashed}`, dashed, slug];
  if (provider === "deepseek") return [`deepseek/${dashed}`, dashed, `deepseek/${slug}`, slug];
  if (provider === "moonshot") return [`moonshot/${dashed}`, `moonshotai/${dashed}`, dashed, slug];
  if (provider === "zai") return [`zai/${dashed}`, `z-ai/${dashed}`, `zhipuai/${dashed}`, dashed, slug];
  return [`dashscope/${dashed}`, `qwen/${dashed}`, dashed, slug];
}

export function readPricing(
  prices: Record<string, unknown>,
  provider: ProviderId,
  name: string,
  openRouter?: ReadonlyMap<string, CatalogMeta>,
  modelsDev?: ReadonlyMap<string, CatalogMeta>,
): ModelPricing | null {
  for (const key of litellmKeys(provider, name)) {
    // biome-ignore lint/suspicious/noExplicitAny: upstream JSON, checked below
    const entry = prices[key] as any;
    const input = Number(entry?.input_cost_per_token);
    const output = Number(entry?.output_cost_per_token);
    if (!(input > 0) || !(output > 0)) continue;
    const cached = Number(entry.cache_read_input_token_cost);
    const maxInput = Number(entry.max_input_tokens);
    return {
      inputPer1M: round(input * 1e6, 4),
      outputPer1M: round(output * 1e6, 4),
      cachedInputPer1M: cached > 0 ? round(cached * 1e6, 4) : null,
      maxInputTokens: maxInput > 0 ? maxInput : null,
    };
  }
  const slug = slugify(name);
  const lookupKey = `${provider}:${slug}`;
  return openRouter?.get(lookupKey)?.pricing ?? modelsDev?.get(lookupKey)?.pricing ?? null;
}

// ------------------------------------------------------------------- Releases

/** A lab's model line: "claude-opus", "gpt-sol", "gemini-flash-lite", "qwen-max". */
export function familyKey(slug: string): string {
  return slug
    .split("-")
    .map((part) => part.replace(/^([a-z]+)\d+$/, "$1"))
    .filter((part) => !/^\d+$/.test(part))
    .join("-");
}

/**
 * Each release is superseded on the day the next release of its line came
 * out, unless curation says otherwise.
 */
export function supersessionDates(
  releases: readonly Readonly<{ slug: string; provider: ProviderId; releaseDate: string }>[],
  curation: Readonly<Record<string, Curation>> = CURATION,
): Map<string, string | null> {
  const out = new Map<string, string | null>();
  for (const r of releases) {
    const curated = curation[r.slug];
    if (curated && "supersededOn" in curated) {
      out.set(r.slug, curated.supersededOn ?? null);
      continue;
    }
    const next = releases
      .filter(
        (o) => o.provider === r.provider && familyKey(o.slug) === familyKey(r.slug) && o.releaseDate > r.releaseDate,
      )
      .map((o) => o.releaseDate)
      .sort()[0];
    out.set(r.slug, next ?? null);
  }
  return out;
}

const GAME_BENCH_PROVIDERS: Readonly<Record<string, ProviderId>> = {
  anthropic: "anthropic",
  openai: "openai",
  google: "google",
  deepseek: "deepseek",
  moonshotai: "moonshot",
  "z-ai": "zai",
  qwen: "qwen",
};

type GameBenchRow = Readonly<{
  model_slug: string;
  provider_key: string;
  reasoning_level: string;
  ranking_status: string;
  listing_status?: string;
  score: number;
  headline_games?: Readonly<Record<string, unknown>>;
  codegen_cost_usd?: Readonly<{
    mean: number;
    cost_is_complete: boolean;
    evidence_basis: string;
  }>;
}>;

/** Read only comparable, published rows with scores and cost coverage for all games. */
export function readGameBench(raw: unknown) {
  const file = raw as { public_release_id?: string; track_id?: string; rows?: GameBenchRow[] } | null;
  const id = file?.public_release_id;
  if (
    !file ||
    typeof id !== "string" ||
    !/^gb2-\d{8}-[0-9a-f]+$/.test(id) ||
    file.track_id !== "full_freedom/mixed" ||
    !Array.isArray(file.rows)
  ) {
    throw new Error("Invalid DuelLab GameBench 2 reasoning variants release");
  }

  const byModel = new Map<string, Map<EffortSlug, GameBenchRun>>();
  for (const row of file.rows) {
    const provider = row ? GAME_BENCH_PROVIDERS[row.provider_key] : undefined;
    if (!row || !provider || typeof row.model_slug !== "string") continue;
    if (row.ranking_status !== "ranked" || (row.listing_status && row.listing_status !== "listed")) continue;
    if (Object.keys(row.headline_games ?? {}).length !== GAME_BENCH.tasks) continue;
    const cost = row.codegen_cost_usd;
    if (
      cost?.cost_is_complete !== true ||
      !Number.isFinite(cost.mean) ||
      cost.mean <= 0 ||
      typeof cost.evidence_basis !== "string" ||
      !cost.evidence_basis
    ) continue;
    if (!Number.isFinite(row.score) || row.score < 0 || row.score > 100) continue;

    const label = typeof row.reasoning_level === "string" ? row.reasoning_level.trim().toLowerCase() : "";
    const effort = label === "thinking disabled" || label === "reasoning disabled" ? "none" : effortSlug(label);
    if (!effort) continue;
    const publishedSlug = slugify(row.model_slug);
    const prefix = `${slugify(row.provider_key)}-`;
    const slug = publishedSlug.startsWith(prefix) ? publishedSlug.slice(prefix.length) : publishedSlug;
    const key = `${provider}:${slug}`;
    const runs = byModel.get(key) ?? new Map<EffortSlug, GameBenchRun>();
    if (runs.has(effort)) throw new Error(`Duplicate GameBench 2 setting ${key}:${effort}`);
    runs.set(effort, {
      effort,
      score: row.score,
      costPerProgramUsd: cost.mean,
      costBasis: cost.evidence_basis,
    });
    byModel.set(key, runs);
  }

  const url = `${GAME_BENCH.releasesUrl}${id}/`;
  const source: DataSource = {
    id: "gamebench-2",
    name: "DuelLab GameBench 2",
    url,
    license: "CC-BY-4.0",
    licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
    attribution: `DuelLab, GameBench 2 public release ${id}. aicharts selected rows with complete scores and costs, matched model IDs and normalized effort labels.`,
    covers: "Reasoning settings, relative scores and mean API costs per generated player program across eight strategy games.",
  };
  return { source, byModel };
}

export type RawInputs = Readonly<{
  tb: readonly TbFile[];
  epoch: ReadonlyMap<string, string>;
  prices: Record<string, unknown>;
  gameBench?: unknown;
  openRouter?: unknown;
  modelsDev?: unknown;
}>;

export function buildDataset(raw: RawInputs, snapshotDate: string): ReleaseDataset {
  const tb = pickTerminalBenchRuns(raw.tb);
  const epoch = readEpoch(raw.epoch);
  const cursorBench = readCursorBench(raw.epoch);
  const gameBench = raw.gameBench === undefined ? null : readGameBench(raw.gameBench);
  const openRouter = raw.openRouter === undefined ? undefined : readOpenRouter(raw.openRouter);
  const modelsDev = raw.modelsDev === undefined ? undefined : readModelsDev(raw.modelsDev);

  const gameBenchMeta = new Map<string, { provider: ProviderId; slug: string }>();
  if (gameBench) {
    for (const key of gameBench.byModel.keys()) {
      const [provider, slug] = key.split(":") as [ProviderId, string];
      if (!provider || !slug || NON_TEXT_MODEL_RE.test(slug)) continue;
      if (provider === "openai" && /-pro$/.test(slug)) continue;
      if (epoch.has(slug) || openRouter?.has(key) || modelsDev?.has(key)) {
        gameBenchMeta.set(slug, { provider, slug });
      }
    }
  }

  const cursorBenchBySlug = new Map<string, { provider: ProviderId; name: string; releaseDate: string | null }>();
  if (cursorBench) {
    for (const entry of cursorBench.values()) {
      if (entry.runs.size > 0) {
        cursorBenchBySlug.set(entry.slug, {
          provider: entry.provider,
          name: entry.name,
          releaseDate: entry.releaseDate,
        });
      }
    }
  }

  const slugs = new Set<string>([
    ...tb.keys(),
    ...[...epoch].filter(([, g]) => g.scores.size > 0).map(([slug]) => slug),
    ...cursorBenchBySlug.keys(),
    ...gameBenchMeta.keys(),
    ...Object.keys(CURATION).filter((slug) => epoch.has(slug) || CURATION[slug]?.releaseDate),
  ]);

  type Draft = Omit<ModelRelease, "deprecated" | "supersededOn">;
  const drafts: Draft[] = [];
  for (const slug of slugs) {
    const run = tb.get(slug);
    const group = epoch.get(slug);
    const cbMeta = cursorBenchBySlug.get(slug);
    const gbMeta = gameBenchMeta.get(slug);
    const curated = CURATION[slug] ?? {};
    const provider = run?.provider ?? group?.provider ?? cbMeta?.provider ?? gbMeta?.provider;
    const catalogKey = provider ? `${provider}:${slug}` : "";
    const orMeta = catalogKey ? openRouter?.get(catalogKey) : undefined;
    const mdMeta = catalogKey ? modelsDev?.get(catalogKey) : undefined;
    const name = group?.name ?? run?.name ?? cbMeta?.name ?? mdMeta?.name ?? orMeta?.name;
    const dates = [
      run?.releaseDate,
      group?.releaseDate,
      cbMeta?.releaseDate,
      mdMeta?.releaseDate,
      orMeta?.releaseDate,
    ].filter(isDate).sort();
    const releaseDate = curated.releaseDate ?? dates[0];
    if (!provider || !name || !releaseDate) {
      console.warn(`! Skipped ${slug}: no ${!provider ? "lab" : !name ? "name" : "release date"}`);
      continue;
    }
    if (releaseDate < MIN_RELEASE_DATE) continue;
    if (run && group && run.name && slugify(run.name) !== slug) {
      console.warn(`! ${slug}: Terminal-Bench calls it "${run.name}", Epoch "${group.name}"`);
    }
    const openWeight = Boolean(orMeta?.openWeight || mdMeta?.openWeight);
    drafts.push({
      slug,
      name,
      provider,
      releaseDate,
      openWeight,
      announcementUrl: curated.announcementUrl ?? run?.modelUrl ?? null,
      pricing: readPricing(raw.prices, provider, name, openRouter, modelsDev),
      terminalBench: run?.run ?? null,
      epoch: sortedScores(group?.scores.values() ?? []),
      ...(gameBench && {
        gameBench: [...(gameBench.byModel.get(`${provider}:${slug}`)?.values() ?? [])]
          .sort((a, b) => EFFORTS.indexOf(a.effort) - EFFORTS.indexOf(b.effort)),
      }),
      ...(cursorBench && {
        cursorBench: [...(cursorBench.get(`${provider}:${slug}`)?.runs.values() ?? [])]
          .sort((a, b) => EFFORTS.indexOf(a.effort) - EFFORTS.indexOf(b.effort)),
      }),
    });
  }

  const superseded = supersessionDates(drafts);
  const releases: ModelRelease[] = drafts.map((d) => {
    const supersededOn = superseded.get(d.slug) ?? null;
    return {
      slug: d.slug,
      name: d.name,
      provider: d.provider,
      releaseDate: d.releaseDate,
      deprecated: supersededOn !== null,
      supersededOn,
      openWeight: Boolean(d.openWeight),
      announcementUrl: d.announcementUrl,
      pricing: d.pricing,
      terminalBench: d.terminalBench,
      epoch: d.epoch,
      ...(d.gameBench && { gameBench: d.gameBench }),
      ...(d.cursorBench && { cursorBench: d.cursorBench }),
    };
  });
  releases.sort(
    (a, b) =>
      b.releaseDate.localeCompare(a.releaseDate) ||
      (b.terminalBench?.accuracy ?? -1) - (a.terminalBench?.accuracy ?? -1) ||
      PROVIDER_ORDER[a.provider] - PROVIDER_ORDER[b.provider] ||
      a.slug.localeCompare(b.slug),
  );

  const sources: DataSource[] = [
    ...SOURCES,
    ...(gameBench ? [gameBench.source] : []),
    ...(openRouter && openRouter.size > 0 ? [OPENROUTER_SOURCE] : []),
    ...(modelsDev && modelsDev.size > 0 ? [MODELS_DEV_SOURCE] : []),
  ];

  return {
    schemaVersion: 2,
    updatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    snapshotDate,
    sources,
    releases,
  };
}

export type ExhaustivenessReport = Readonly<{
  droppedTerminalBench: readonly string[];
  droppedEpoch: readonly string[];
  missingPricing: readonly string[];
  unbenchmarkedCatalog: readonly string[];
}>;

/**
 * Verifies every tracked-provider model with valid Terminal-Bench or Epoch
 * scores (from MIN_RELEASE_DATE onward) landed in the dataset without silent
 * drops, and reports recent OpenRouter / models.dev catalog models awaiting
 * benchmark coverage or pricing.
 */
export function checkExhaustiveness(raw: RawInputs, ds: ReleaseDataset): ExhaustivenessReport {
  const bySlug = new Map(ds.releases.map((r) => [r.slug, r]));
  const tb = pickTerminalBenchRuns(raw.tb);
  const epoch = readEpoch(raw.epoch);
  const openRouter = raw.openRouter === undefined ? new Map<string, CatalogMeta>() : readOpenRouter(raw.openRouter);
  const modelsDev = raw.modelsDev === undefined ? new Map<string, CatalogMeta>() : readModelsDev(raw.modelsDev);

  const droppedTerminalBench: string[] = [];
  for (const [slug, cand] of tb) {
    if (cand.run.trials !== TRIALS || cand.run.version !== board.version) continue;
    const dates = [
      CURATION[slug]?.releaseDate,
      cand.releaseDate,
      epoch.get(slug)?.releaseDate,
      modelsDev.get(`${cand.provider}:${slug}`)?.releaseDate,
      openRouter.get(`${cand.provider}:${slug}`)?.releaseDate,
    ]
      .filter(isDate)
      .sort();
    const releaseDate = CURATION[slug]?.releaseDate ?? dates[0];
    if (releaseDate && releaseDate < MIN_RELEASE_DATE) continue;
    if (!bySlug.get(slug)?.terminalBench) droppedTerminalBench.push(slug);
  }

  const droppedEpoch: string[] = [];
  for (const [slug, group] of epoch) {
    if (group.scores.size === 0) continue;
    const releaseDate = CURATION[slug]?.releaseDate ?? group.releaseDate;
    if (!releaseDate || releaseDate < MIN_RELEASE_DATE) continue;
    if (!bySlug.get(slug)?.epoch.length) droppedEpoch.push(slug);
  }

  const missingPricing = ds.releases.filter((r) => !r.pricing).map((r) => r.slug).sort();

  const seenCatalog = new Map<string, CatalogMeta>();
  for (const [key, meta] of [...modelsDev, ...openRouter]) {
    if (!seenCatalog.has(key)) seenCatalog.set(key, meta);
  }
  const unbenchmarkedCatalog: string[] = [];
  for (const meta of seenCatalog.values()) {
    if (!meta.releaseDate || meta.releaseDate < MIN_RELEASE_DATE) continue;
    if (!bySlug.has(meta.slug)) unbenchmarkedCatalog.push(`${meta.provider}:${meta.slug} (${meta.releaseDate})`);
  }
  unbenchmarkedCatalog.sort();

  return {
    droppedTerminalBench: droppedTerminalBench.sort(),
    droppedEpoch: droppedEpoch.sort(),
    missingPricing,
    unbenchmarkedCatalog,
  };
}

export function hasDatasetChanges(existing: ReleaseDataset | null, next: ReleaseDataset): boolean {
  if (!existing) return true;
  if (existing.schemaVersion !== next.schemaVersion) return true;
  return (
    JSON.stringify(existing.releases) !== JSON.stringify(next.releases) ||
    JSON.stringify(existing.sources) !== JSON.stringify(next.sources)
  );
}

export function validateDataset(ds: ReleaseDataset): void {
  if (ds.schemaVersion !== 2) throw new Error("Unexpected schemaVersion");
  if (!Array.isArray(ds.releases) || ds.releases.length < 10) {
    throw new Error(`Expected at least 10 releases, got ${ds.releases?.length}`);
  }
  const ids = new Set(ds.sources.map((s) => s.id));
  for (const id of ["terminal-bench", "epoch-ai", "litellm"] as const) {
    if (!ids.has(id)) throw new Error(`Missing source ${id}`);
  }
  if (ids.has("gamebench-2") && !ds.releases.some((r) => r.gameBench?.length)) {
    throw new Error("GameBench 2 source has no matching release results");
  }
  const withRuns = ds.releases.filter((r) => r.terminalBench).length;
  if (withRuns < 10) throw new Error(`Expected at least 10 Terminal-Bench runs, got ${withRuns}`);
  const seen = new Set<string>();
  ds.releases.forEach((r, i) => {
    const at = `on ${r.slug}`;
    if (seen.has(r.slug)) throw new Error(`Duplicate release slug: ${r.slug}`);
    seen.add(r.slug);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(r.slug)) throw new Error(`Bad slug ${at}`);
    if (i > 0 && ds.releases[i - 1]!.releaseDate < r.releaseDate) {
      throw new Error(`Releases out of chronological order at ${r.slug}`);
    }
    if (!TARGET_PROVIDERS.has(r.provider)) throw new Error(`Unexpected provider ${r.provider} ${at}`);
    if (!isDate(r.releaseDate)) throw new Error(`Bad release date ${at}`);
    if (r.deprecated !== (r.supersededOn !== null)) throw new Error(`deprecated and supersededOn disagree ${at}`);
    if (r.supersededOn !== null && !(isDate(r.supersededOn) && r.supersededOn > r.releaseDate)) {
      throw new Error(`Bad supersededOn ${at}`);
    }
    if (r.announcementUrl !== null && !r.announcementUrl.startsWith("https://")) {
      throw new Error(`Bad announcement URL ${at}`);
    }
    if (r.pricing && !(r.pricing.inputPer1M > 0 && r.pricing.outputPer1M > 0)) {
      throw new Error(`Bad pricing ${at}`);
    }
    const run = r.terminalBench;
    if (run) {
      if (!(run.accuracy >= 0 && run.accuracy <= 100)) throw new Error(`Bad accuracy ${at}`);
      if (!(run.trials > 0 && run.successes >= 0 && run.successes <= run.trials)) {
        throw new Error(`Bad trial counts ${at}`);
      }
      if (run.trials !== TRIALS || !Number.isInteger(run.successes) ||
          Math.abs(run.accuracy - (run.successes * 100 / run.trials)) > 0.00501) throw new Error(`Inconsistent trials ${at}`);
      if (run.costPerTaskUsd !== null && !(run.costPerTaskUsd > 0)) throw new Error(`Bad cost ${at}`);
      if (!(run.tokensPerTask.output >= 0 && run.tokensPerTask.total >= run.tokensPerTask.output)) {
        throw new Error(`Bad token counts ${at}`);
      }
      if (!run.sourceUrl.startsWith("https://github.com/")) throw new Error(`Bad run source ${at}`);
    }
    for (const s of r.epoch) {
      if (!EPOCH_ORDER.includes(s.benchmark)) throw new Error(`Unknown Epoch benchmark ${at}`);
      if (!(s.score >= 0 && s.score <= 100)) throw new Error(`Bad ${s.benchmark} score ${at}`);
    }
    const gameBenchEfforts = new Set<EffortSlug>();
    for (const run of r.gameBench ?? []) {
      if (!ids.has("gamebench-2")) throw new Error(`Missing GameBench 2 source ${at}`);
      if (!EFFORTS.includes(run.effort) || gameBenchEfforts.has(run.effort)) {
        throw new Error(`Bad or duplicate GameBench 2 effort ${at}`);
      }
      gameBenchEfforts.add(run.effort);
      if (!(run.score >= 0 && run.score <= 100) || !Number.isFinite(run.costPerProgramUsd) ||
          run.costPerProgramUsd <= 0 || typeof run.costBasis !== "string" || !run.costBasis) {
        throw new Error(`Bad GameBench 2 result ${at}`);
      }
    }
    const cursorBenchEfforts = new Set<EffortSlug>();
    for (const run of r.cursorBench ?? []) {
      if (!EFFORTS.includes(run.effort) || cursorBenchEfforts.has(run.effort)) {
        throw new Error(`Bad or duplicate CursorBench effort ${at}`);
      }
      cursorBenchEfforts.add(run.effort);
      if (
        !(run.score >= 0 && run.score <= 100) ||
        !Number.isFinite(run.costPerTaskUsd) ||
        run.costPerTaskUsd <= 0 ||
        !Number.isFinite(run.tokensPerTask) ||
        run.tokensPerTask <= 0 ||
        (run.stepsPerTask !== null && (!Number.isFinite(run.stepsPerTask) || run.stepsPerTask <= 0))
      ) {
        throw new Error(`Bad CursorBench result ${at}`);
      }
    }
  });
}

const CHECK_DATES: readonly string[] = ["modifiedOn", "pageModifiedOn", "reviewedOn"];

/** What a record's model and comparison pages show of it. */
function shownFacts({ gameBench, cursorBench, ...rest }: ModelRelease) {
  return { ...rest, gameBench: leadGameBench({ ...rest, gameBench }) };
}

/**
 * The day a record last changed, and the day its pages last did. A check that
 * finds the same facts keeps the earlier dates.
 */
export function changeDates(next: ModelRelease, prior: ModelRelease | undefined, today: string) {
  const plain = (facts: object) =>
    JSON.parse(JSON.stringify(facts, (key, value) => (CHECK_DATES.includes(key) ? undefined : value)));
  const unchanged = (read: (r: ModelRelease) => object) =>
    prior !== undefined && isDeepStrictEqual(plain(read(next)), plain(read(prior)));
  return {
    modifiedOn: (unchanged((r) => r) && prior?.modifiedOn) || today,
    pageModifiedOn: (unchanged(shownFacts) && (prior?.pageModifiedOn ?? prior?.modifiedOn)) || today,
  };
}

export function reviewDataset(ds: ReleaseDataset, files: readonly TbFile[], previous?: ReleaseDataset | null): ReleaseDataset {
  validateBoard(board);
  const raw = new Map(files.map((file) => [file.name, file.text]));
  if (raw.size !== files.length) throw new Error("Duplicate submission filename");
  for (const match of Object.values(board.matches)) {
    const text = raw.get(match.file);
    if (!text || createHash("sha256").update(text).digest("hex") !== match.sha256) {
      throw new Error(`Missing or changed Terminal-Bench submission ${match.file}. Review the board before publishing.`);
    }
  }
  const { schemaVersion, updatedAt, snapshotDate, sources } = ds;
  return {
    schemaVersion, updatedAt, checkedAt: updatedAt, snapshotDate, sources,
    releases: ds.releases.map((r) => {
      const prior = previous?.releases.find((p) => p.slug === r.slug);
      const reviewed = { ...r, terminalBench: reviewedRun(r) };
      const dates = changeDates(reviewed, prior, snapshotDate);
      const { slug, name, provider, releaseDate, ...rest } = { ...reviewed, ...dates };
      return { slug, name, provider, releaseDate, ...dates, ...rest };
    }),
  };
}

export function validatePublication(ds: ReleaseDataset, previous?: ReleaseDataset | null) {
  validateDataset(ds);
  validateBoard(board);
  if (!ds.checkedAt || !Number.isFinite(Date.parse(ds.checkedAt)) || ds.checkedAt < ds.updatedAt) {
    throw new Error("Invalid source check time");
  }
  const live = new Map(ds.releases.map((r) => [r.slug, r]));
  for (const slug of Object.keys(board.matches)) {
    if (!live.get(slug)?.terminalBench) throw new Error(`Missing reviewed run for ${slug}`);
  }
  for (const r of ds.releases) {
    if (!r.modifiedOn || !isDate(r.modifiedOn) || r.modifiedOn > ds.snapshotDate ||
        !r.pageModifiedOn || !isDate(r.pageModifiedOn) || r.pageModifiedOn > r.modifiedOn) {
      throw new Error(`Bad change date on ${r.slug}`);
    }
    if (JSON.stringify(r.terminalBench) !== JSON.stringify(reviewedRun(r))) {
      throw new Error(`Catalog and reviewed grade disagree on ${r.slug}`);
    }
  }
  // Losing a source needs review. A successful HTTP response can be partial.
  for (const before of previous?.releases ?? []) {
    const next = live.get(before.slug);
    if (!next || (before.pricing && !next.pricing) ||
        before.epoch.some(old => !next.epoch.some(row =>
          row.benchmark === old.benchmark && row.effort === old.effort)) ||
        before.gameBench?.some(old => !next.gameBench?.some(row => row.effort === old.effort)) ||
        before.cursorBench?.some(old => !next.cursorBench?.some(row => row.effort === old.effort))) {
      throw new Error(`Partial refresh for ${before.slug}. Review the source change.`);
    }
  }
}

export function publish(ds: ReleaseDataset, target: string, replace = renameSync) {
  const previous = loadExistingDataset(target);
  if (existsSync(target) && !previous) throw new Error("Cannot read the last catalog");
  validatePublication(ds, previous);
  mkdirSync(path.dirname(target), { recursive: true });
  const stage = `${target}.${randomUUID()}.tmp`;
  try {
    writeFileSync(stage, `${JSON.stringify(ds, null, 2)}\n`, { flag: "wx" });
    replace(stage, target);
  } finally {
    rmSync(stage, { force: true });
  }
}

// ---------------------------------------------------------------------- Input

function loadExistingDataset(dataPath: string): ReleaseDataset | null {
  if (!existsSync(dataPath)) return null;
  try {
    return JSON.parse(readFileSync(dataPath, "utf8")) as ReleaseDataset;
  } catch {
    return null;
  }
}

async function fetchOk(url: string, headers: Record<string, string> = {}): Promise<Response> {
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, ...headers } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res;
}

async function fetchInputs(): Promise<RawInputs> {
  const github: Record<string, string> = { Accept: "application/vnd.github+json" };
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (token) github.Authorization = `Bearer ${token}`;
  const listing = (await (await fetchOk(TB_LISTING_URL, github)).json()) as Array<{
    name: string;
    download_url: string | null;
  }>;
  const wanted = listing.filter((i) => i.download_url && i.name.endsWith(".json"));
  const tb: TbFile[] = [];
  // A few at a time: the files are small and raw.githubusercontent.com is shared.
  for (let i = 0; i < wanted.length; i += 8) {
    const batch = await Promise.all(
      wanted.slice(i, i + 8).map(async (item) => ({
        name: item.name,
        text: await (await fetchOk(item.download_url!)).text(),
      })),
    );
    tb.push(...batch);
  }
  const [zip, prices, gameBench, openRouter, modelsDev] = await Promise.all([
    fetchOk(EPOCH_ZIP_URL).then((r) => r.arrayBuffer()),
    fetchOk(LITELLM_URL).then((r) => r.json() as Promise<Record<string, unknown>>),
    fetchOk(GAME_BENCH_URL).then((r) => r.json()),
    fetchOk(OPENROUTER_URL).then((r) => r.json()),
    fetchOk(MODELS_DEV_URL).then((r) => r.json()),
  ]);
  return { tb, epoch: readZipEntries(new Uint8Array(zip), epochFileNames()), prices, gameBench, openRouter, modelsDev };
}

function epochFileNames(): Set<string> {
  return new Set(["model_metadata.csv", "cursorbench_external.csv", ...Object.keys(EPOCH_FILES)]);
}

function readInputs(dir: string): RawInputs {
  const tbDir = path.join(dir, "tb");
  const tb = readdirSync(tbDir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => ({ name, text: readFileSync(path.join(tbDir, name), "utf8") }));
  const zip = new Uint8Array(readFileSync(path.join(dir, "epoch", "benchmark_data.zip")));
  const prices = JSON.parse(readFileSync(path.join(dir, "litellm", "prices.json"), "utf8")) as Record<
    string,
    unknown
  >;
  const gameBenchPath = path.join(dir, "gamebench", "reasoning-variants.json");
  const gameBench = existsSync(gameBenchPath) ? JSON.parse(readFileSync(gameBenchPath, "utf8")) : undefined;
  const openRouterPath = path.join(dir, "openrouter", "models.json");
  const openRouter = existsSync(openRouterPath) ? JSON.parse(readFileSync(openRouterPath, "utf8")) : undefined;
  const modelsDevPath = path.join(dir, "models-dev", "api.json");
  const modelsDev = existsSync(modelsDevPath) ? JSON.parse(readFileSync(modelsDevPath, "utf8")) : undefined;
  return { tb, epoch: readZipEntries(zip, epochFileNames()), prices, gameBench, openRouter, modelsDev };
}

function describe(ds: ReleaseDataset): string {
  const runs = ds.releases.filter((r) => r.terminalBench).length;
  const scores = ds.releases.reduce((n, r) => n + r.epoch.length, 0);
  const efforts = ds.releases.reduce((n, r) => n + (r.gameBench?.length ?? 0), 0);
  const cursorEfforts = ds.releases.reduce((n, r) => n + (r.cursorBench?.length ?? 0), 0);
  const priced = ds.releases.filter((r) => r.pricing).length;
  return `${ds.releases.length} releases, ${runs} Terminal-Bench runs, ${scores} Epoch scores, ${efforts} GameBench 2 settings, ${cursorEfforts} CursorBench settings, ${priced} priced`;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.includes("--check")) {
    const existing = JSON.parse(readFileSync(DATA_PATH, "utf8")) as ReleaseDataset;
    validatePublication(existing);
    console.log(
      `✓ Checked data/releases.json: ${describe(existing)}; latest ${existing.releases[0]?.name} (${existing.releases[0]?.releaseDate}).`,
    );
    process.exit(0);
  }

  const fromRawIdx = args.indexOf("--from-raw");
  const fromRawDir = fromRawIdx >= 0 ? (args[fromRawIdx + 1] ?? null) : null;
  const forceWrite = args.includes("--force");
  const today = new Date().toISOString().slice(0, 10);

  const existing = loadExistingDataset(DATA_PATH);
  const raw = fromRawDir ? readInputs(fromRawDir) : await fetchInputs();
  const draft = buildDataset(raw, today);
  if (args.includes("--candidate")) {
    // An unreviewed export can only go to stdout, never the publication path.
    console.log(JSON.stringify(draft, null, 2));
    process.exit(0);
  }
  const dataset = reviewDataset(draft, raw.tb, existing);
  validatePublication(dataset, existing);
  const exhaustiveness = checkExhaustiveness(raw, dataset);
  if (exhaustiveness.droppedTerminalBench.length > 0 || exhaustiveness.droppedEpoch.length > 0) {
    throw new Error(
      `Exhaustiveness check failed: dropped Terminal-Bench [${exhaustiveness.droppedTerminalBench.join(", ")}], dropped Epoch [${exhaustiveness.droppedEpoch.join(", ")}]`,
    );
  }
  if (args.includes("--audit")) {
    console.log(JSON.stringify(exhaustiveness, null, 2));
    process.exit(0);
  }
  if (exhaustiveness.missingPricing.length > 0) {
    console.warn(`! Missing pricing on ${exhaustiveness.missingPricing.length} releases: ${exhaustiveness.missingPricing.join(", ")}`);
  }
  if (exhaustiveness.unbenchmarkedCatalog.length > 0) {
    console.log(
      `i Catalog audit: ${exhaustiveness.unbenchmarkedCatalog.length} recent OpenRouter/models.dev models have no Terminal-Bench or Epoch scores yet.`,
    );
  }

  if (existing && !hasDatasetChanges(existing, dataset)) {
    if (forceWrite || args.includes("--record-check")) publish({ ...existing, checkedAt: dataset.checkedAt }, DATA_PATH);
    console.log(`✓ Checked upstream (${describe(dataset)}): no release or benchmark updates.`);
    process.exit(0);
  }

  publish(dataset, DATA_PATH);
  console.log(`✓ Wrote data/releases.json: ${describe(dataset)} (snapshot ${dataset.snapshotDate}).`);
}
