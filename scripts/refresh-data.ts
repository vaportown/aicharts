// Builds data/releases.json and data/listings.json from public sources:
// - DuelLab GameBench 2 (CC BY 4.0): reasoning settings with complete scores and costs.
// - Terminal-Bench leaderboard submissions (Apache-2.0): one agent run per model,
//   with accuracy, cost and tokens per trial.
// - Epoch AI's benchmark data (CC BY 4.0): GPQA Diamond, MirrorCode and
//   FrontierMath Tiers 1–3 scores, and release dates.
// - LiteLLM's model price list (MIT): each lab's list API prices and input limits.
// - models.dev (MIT): list prices LiteLLM lacks, release dates and open weights.
// - OpenRouter's catalog: release dates and open weights, and a host's price for
//   a model no source has the lab's own price for.
//
//   bun run scripts/refresh-data.ts            fetch, and write if anything changed
//   bun run scripts/refresh-data.ts --force    fetch and write
//   bun run scripts/refresh-data.ts --check    validate the committed file only
//   bun run scripts/refresh-data.ts --from-raw <dir>
//       read <dir>/tb/*.json, <dir>/epoch/benchmark_data.zip and
//       <dir>/litellm/prices.json instead of fetching. Include
//       <dir>/gamebench/reasoning-variants.json, <dir>/openrouter/models.json
//       and <dir>/models-dev/api.json for what those sources add. Include
//       <dir>/models-dev/catalog.json to match new listings to their labs.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { board, reviewedRun, validateBoard } from "../lib/board";
import { TRIALS } from "../lib/attempts";
import { codingSettings, leadGameBench } from "../lib/measures";
import { isListingId, type Listing, type ListingDataset } from "../lib/listings";
import { localPath, paidChoices } from "../lib/coding-models";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { inflateRawSync } from "node:zlib";
import {
  CURSOR_BENCH,
  GAME_BENCH,
  PROVIDER_IDS,
  PROVIDERS,
  type CursorBenchRun,
  type DataSource,
  type EffortSlug,
  type EpochBenchmarkId,
  type EpochScore,
  type GameBenchRun,
  type ModelPricing,
  type ModelRelease,
  type PriceSource,
  PROVIDER_ORDER,
  type ProviderId,
  type ReleaseDataset,
  type TerminalBenchRun,
  type TokenPrices,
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
const MODELS_CATALOG_URL = "https://models.dev/catalog.json";

const OPENROUTER_SOURCE: DataSource = {
  id: "openrouter",
  name: "OpenRouter models catalog",
  url: "https://openrouter.ai/models",
  license: "Public API",
  licenseUrl: "https://openrouter.ai/terms",
  attribution: "OpenRouter public model catalog API (openrouter.ai/api/v1/models).",
  covers:
    "Release dates, open-weight flags, and checks for missing models. A price only where no source has the lab's own, from the host OpenRouter lists first.",
};

const MODELS_DEV_SOURCE: DataSource = {
  id: "models-dev",
  name: "models.dev catalog",
  url: "https://models.dev",
  license: "MIT",
  licenseUrl: "https://github.com/anomalyco/models.dev/blob/dev/LICENSE",
  attribution: "models.dev open model database (models.dev/api.json), MIT License.",
  covers:
    "List API prices and input limits LiteLLM lacks, from the labs' own sections. Release dates, open-weight flags, and checks for missing models.",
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
    covers: "The labs' list API prices per million tokens and maximum input tokens.",
  },
];

/**
 * Hand-kept facts the sources lack: launch pages, a release date for a model
 * no source has scored yet, weights no catalog marks as open, and
 * supersessions the family rule cannot see.
 */
type Curation = Readonly<{
  /** Results Cursor reports before Epoch imports them. */
  published?: Readonly<{
    provider: ProviderId;
    name: string;
    releaseDate: string;
    cursorBench: readonly CursorBenchRun[];
  }>;
  announcementUrl?: string;
  releaseDate?: string;
  /** Overrides both model lists. */
  openWeight?: boolean;
  /** Overrides the family rule; null keeps a release current. */
  supersededOn?: string | null;
}>;

const CURATION: Readonly<Record<string, Curation>> = {
  "grok-5-beta": {
    announcementUrl: "https://docs.grok.com/developers/models/grok-5-beta",
    published: {
      provider: "xai",
      name: "Grok 5 Beta",
      releaseDate: "2026-12-31",
      cursorBench: [
        { effort: "low", score: 59.8, costPerTaskUsd: 0.87, tokensPerTask: 10515, stepsPerTask: 33 },
        { effort: "medium", score: 64.3, costPerTaskUsd: 2.29, tokensPerTask: 22461, stepsPerTask: 63 },
        { effort: "high", score: 66.1, costPerTaskUsd: 4.27, tokensPerTask: 35897, stepsPerTask: 105 },
        { effort: "max", score: 67.5, costPerTaskUsd: 8.25, tokensPerTask: 63464, stepsPerTask: 190 },
      ],
    },
  },
  "kimi-k3-2-flash": { announcementUrl: "https://www.kimi.com/en/blog/kimi-k3-2-flash" },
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
  "deepseek-v4-1-flash-1017": { announcementUrl: "https://api-docs.deepseek.com/news/news261017/" },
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
  "deepseek-v4-pro-0813": { announcementUrl: "https://api-docs.deepseek.com/news/news260813/" },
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
  // https://gemma.ai/models/gemma-4/ offers the 31B QAT checkpoints for download.
  "gemma-4-31b-it-qat": { openWeight: true },
};

type DatedPrice = ModelPricing & Readonly<{ asOf: string }>;

/**
 * The last prices a lab published for builds it no longer sells. They are final:
 * no list replaces them, because a list may reuse a build's name for a newer one.
 */
const RETIRED_PRICES: Readonly<Record<string, DatedPrice>> = {
  // DeepSeek sells only the newest build of each model, so each price is dated the
  // day the next build replaced it. Its change log says the October and December
  // builds left the September 10 prices unchanged: https://api-docs.deepseek.com/updates.
  // Its API has taken 1M tokens since April 24: https://api-docs.deepseek.com/news/news260424.
  "deepseek-v4-1-flash-1017": {
    inputPer1M: 0.15, outputPer1M: 0.6, cachedInputPer1M: 0.003, maxInputTokens: 1_000_000,
    peak: { inputPer1M: 0.3, outputPer1M: 1.2, cachedInputPer1M: 0.006 },
    source: "lab", sourceUrl: "https://api-docs.deepseek.com/news/news260910", asOf: "2026-12-14",
  },
  "deepseek-v4-1-flash": {
    inputPer1M: 0.15, outputPer1M: 0.6, cachedInputPer1M: 0.003, maxInputTokens: 1_000_000,
    peak: { inputPer1M: 0.3, outputPer1M: 1.2, cachedInputPer1M: 0.006 },
    source: "lab", sourceUrl: "https://api-docs.deepseek.com/news/news260910", asOf: "2026-10-17",
  },
  "deepseek-v4-flash-0731": {
    inputPer1M: 0.22, outputPer1M: 0.66, cachedInputPer1M: 0.007, maxInputTokens: 1_000_000,
    peak: { inputPer1M: 0.44, outputPer1M: 1.32, cachedInputPer1M: 0.014 },
    source: "lab", sourceUrl: "https://api-docs.deepseek.com/news/news260813", asOf: "2026-09-10",
  },
};

/**
 * Current list prices that neither LiteLLM nor models.dev has, read by hand on
 * the lab's own pages. LiteLLM's entry takes over once it has the model, and
 * `--audit` names the rest so that a data pass can read their pages again.
 */
const LAB_PRICES: Readonly<Record<string, DatedPrice>> = {
  // Alibaba's International prices. Its pages round the longest input to 991K,
  // which LiteLLM lists as 991,808 for the lab's other models.
  "qwen4-35b-a3b": {
    inputPer1M: 0.06, outputPer1M: 0.36, cachedInputPer1M: 0.003, maxInputTokens: 991_808, peak: null,
    source: "lab", sourceUrl: "https://www.qwencloud.com/models/qwen4-35b-a3b", asOf: "2026-12-31",
  },
  "qwen3-8-27b": {
    inputPer1M: 0.5, outputPer1M: 3, cachedInputPer1M: 0.1, maxInputTokens: 991_808, peak: null,
    source: "lab", sourceUrl: "https://www.qwencloud.com/models/qwen3.8-27b", asOf: "2026-12-31",
  },
  "qwen3-8-max-0902": {
    inputPer1M: 2, outputPer1M: 6, cachedInputPer1M: 0.25, maxInputTokens: 991_808, peak: null,
    source: "lab", sourceUrl: "https://www.qwencloud.com/models/qwen3.8-max-0902", asOf: "2026-12-31",
  },
  "qwen3-8-2-4t-a95b": {
    inputPer1M: 2, outputPer1M: 6, cachedInputPer1M: 0.25, maxInputTokens: 991_808, peak: null,
    source: "lab", sourceUrl: "https://www.qwencloud.com/models/qwen3.8-2.4t-a95b", asOf: "2026-12-31",
  },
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

const LAB_BY_ORG: Readonly<Record<string, ProviderId>> = {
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
  xAI: "xai",
  SpaceXSI: "xai",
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
  const provider = LAB_BY_ORG[meta?.model_org?.label];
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
    xai: "Grok Build",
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
    const provider = LAB_BY_ORG[row.organization ?? ""];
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
      const provider = LAB_BY_ORG[row.organization ?? ""];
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
    const provider = known?.provider ?? LAB_BY_ORG[row.Organization ?? ""];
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
  /** The model's id at the lab: `deepseek-flash`. */
  id: string;
  slug: string;
  name: string;
  releaseDate: string | null;
  pricing: ModelPricing | null;
  /** Null when the list doesn't say. */
  openWeight: boolean | null;
}>;

/** True if any list says the weights are out; null if none says either way. */
const anyOpen = (...flags: unknown[]) => flags.includes(true) || (flags.includes(false) ? false : null);

const OPENROUTER_ORGS: Readonly<Record<string, ProviderId>> = {
  anthropic: "anthropic",
  openai: "openai",
  google: "google",
  deepseek: "deepseek",
  moonshotai: "moonshot",
  "z-ai": "zai",
  "x-ai": "xai",
  qwen: "qwen",
  xai: "xai",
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
  xai: "xai",
};

/**
 * The models.dev sections with the lab's list prices in dollars. Zhipu's holds
 * yuan prices converted to dollars. Alibaba's mixes regions: on December 30 it
 * had Qwen4 Max at $1.413, which costs $1.50 on Alibaba's International list.
 */
const MODELS_DEV_PRICED = new Set(["anthropic", "openai", "google", "deepseek", "moonshotai", "zai", "xai"]);

const NON_TEXT_MODEL_RE =
  /(?:embed|embedding|image|imagen|veo|lyria|sora|whisper|tts|audio|speech|realtime|transcribe|moderation|guard|rerank|ocr|vl-|vision-exp|omni-audio|search-preview|deep-research|computer-use|nano-banana|live-translate|-highspeed|-prime|-healthcare|-legal|macaron)/i;

/** `scale` turns the list's unit into a million tokens: 1e6 for a list with prices per token. */
function tokenPrices(scale: number, input: unknown, output: unknown, cached: unknown): TokenPrices | null {
  const per1M = (usd: unknown) => (Number(usd) > 0 ? round(Number(usd) * scale, 4) : null);
  const [inputPer1M, outputPer1M] = [per1M(input), per1M(output)];
  return inputPer1M && outputPer1M ? { inputPer1M, outputPer1M, cachedInputPer1M: per1M(cached) } : null;
}

/** A price as a list has it now. Every price keeps these keys in this order. */
function listPrice(
  source: PriceSource,
  prices: TokenPrices | null,
  longestInput: unknown,
  peak: TokenPrices | null = null,
): ModelPricing | null {
  const maxInputTokens = Number(longestInput) > 0 ? Number(longestInput) : null;
  return prices && { ...prices, maxInputTokens, peak, source, sourceUrl: null, asOf: null };
}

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
    const rates = row?.pricing;
    const prices = tokenPrices(1e6, rates?.prompt, rates?.completion, rates?.input_cache_read);
    const createdSec = Number(row?.created);
    const releaseDate =
      Number.isFinite(createdSec) && createdSec > 1_577_836_800
        ? new Date(createdSec * 1000).toISOString().slice(0, 10)
        : null;
    const key = `${provider}:${slug}`;
    if (!out.has(key)) {
      out.set(key, {
        provider,
        id: modelPart,
        slug,
        name:
          typeof row?.name === "string" && row.name.trim()
            ? row.name.trim().replace(/^[^:]{2,24}:\s+/, "")
            : modelPart,
        releaseDate,
        pricing: listPrice("openrouter", prices, row?.context_length),
        openWeight: anyOpen(row?.is_open_weight),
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
      const cost = MODELS_DEV_PRICED.has(orgKey.toLowerCase()) ? m?.cost : null;
      const prices = tokenPrices(1, cost?.input, cost?.output, cost?.cache_read);
      const pricing = listPrice("models-dev", prices, m?.limit?.input ?? m?.limit?.context);
      const releaseDate = isDate(m?.release_date) ? m.release_date : null;
      const key = `${provider}:${slug}`;
      const existing = out.get(key);
      if (!existing || (!existing.pricing && pricing)) {
        out.set(key, {
          provider,
          id: tail,
          slug,
          name: typeof m?.name === "string" && m.name.trim() ? m.name.trim() : tail,
          releaseDate: existing?.releaseDate ?? releaseDate,
          pricing: existing?.pricing ?? pricing,
          openWeight: anyOpen(existing?.openWeight, m?.open_weights),
        });
      }
    }
  }
  return out;
}

// -------------------------------------------------- Before the first benchmark

type PublishedRelease = Pick<ModelRelease, "slug" | "name" | "provider" | "releaseDate">;
type ListingPin = Pick<(typeof paidChoices)[number], "id" | "canonical">;
const LISTINGS_SINCE = "2026-12-01";
const EXTRA_LABS = new Map([
  ["meta", ["meta", "Meta"]], ["mistralai", ["mistral", "Mistral"]], ["xiaomi", ["xiaomi", "Xiaomi"]],
  ["minimax", ["minimax", "MiniMax"]], ["thinkingmachines", ["thinkingmachines", "Thinking Machines"]],
]);

function object(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
}

function validDay(day: unknown): day is string {
  if (!isDate(day)) return false;
  const ms = Date.parse(day);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === day;
}

/** Route IDs, canonical model IDs and lab names must all describe the same model. */
function listingIdentity(id: unknown, canonical: unknown, model: unknown, name: unknown) {
  if (!isListingId(id) || !isListingId(canonical) || !isListingId(model)) return;
  const [org, tail] = id.split("/") as [string, string];
  const [origin, base] = model.split("/") as [string, string];
  const provider = Object.hasOwn(OPENROUTER_ORGS, org) ? OPENROUTER_ORGS[org] : undefined;
  const extra = EXTRA_LABS.get(org);
  const lab = provider && MODELS_DEV_ORGS[origin] === provider ? PROVIDERS[provider].name
    : extra?.[0] === origin ? extra[1] : undefined;
  if (!lab || NON_TEXT_MODEL_RE.test(tail) || /(?:^|[.-])(?:latest|auto|free|router|rolling)(?:$|[.-])/i.test(tail)) return;
  const slug = slugify(tail);
  // /models/local is the hardware chooser. It can never be a model page.
  if (`/models/${slug}` === localPath || slugify(base) !== slug || typeof name !== "string" || !/^[A-Za-z0-9][A-Za-z0-9 .-]{0,95}$/.test(name) ||
      name !== name.trim() || slugify(name) !== slug) return;
  const dated = /^(.+)-(\d{4})(\d{2})(\d{2})$/.exec(canonical);
  if (!dated || (dated[1] !== id && `${dated[1]}-${dated[3]}${dated[4]}` !== id)) return;
  const date = `${dated[2]}-${dated[3]}-${dated[4]}`;
  if (validDay(date)) return { slug, lab, provider, date };
}

function textModel(input: unknown, output: unknown) {
  return Array.isArray(input) && input.includes("text") && Array.isArray(output) && output.length === 1 && output[0] === "text";
}

function hostedRate(price: unknown) {
  if (typeof price !== "string" || !/^(?:0|[1-9]\d{0,5})(?:\.\d{1,12})?$/.test(price)) return null;
  const rate = round(Number(price) * 1e6, 6);
  return rate > 0 ? rate : null;
}

/** Publish facts from the indicated host, never a benchmark, claim of support, or upstream description. */
function readListing(
  row: Record<string, unknown>, routes: Record<string, unknown>, models: Record<string, unknown>, today: string,
): Listing | undefined {
  const { id, canonical_slug: canonical, created, is_open_weight: openWeight, context_length: contextTokens } = row;
  if (!isListingId(id) || !isListingId(canonical) || row.alias_target != null ||
      (row.expiration_date != null && (!validDay(row.expiration_date) || row.expiration_date <= today))) return;
  const route = object(routes[id]);
  const modelsDevId = route?.canonical_model_id;
  if (route?.id !== id || !isListingId(modelsDevId) || route.status === "deprecated") return;
  const model = object(models[modelsDevId]);
  if (model?.id !== modelsDevId || model.status === "deprecated" || typeof model.name !== "string") return;
  const { name, release_date: releaseDate } = model;
  const identity = listingIdentity(id, canonical, modelsDevId, name);
  if (!identity || typeof row.name !== "string" || slugify(row.name.replace(/^[^:]{1,32}:\s+/, "")) !== identity.slug) return;
  if (!validDay(releaseDate) || releaseDate > today || route.release_date !== releaseDate || identity.date > today ||
      typeof created !== "number" || !Number.isSafeInteger(created) || created < 1_577_836_800 ||
      created * 1000 >= Date.parse(today) + 86_400_000) return;
  const arch = object(row.architecture);
  if (!textModel(arch?.input_modalities, arch?.output_modalities)) return;
  for (const source of [route, model]) {
    const modes = object(source.modalities);
    if (!textModel(modes?.input, modes?.output) || source.open_weights !== openWeight) return;
  }
  if (typeof openWeight !== "boolean" || typeof contextTokens !== "number" || !Number.isSafeInteger(contextTokens) ||
      contextTokens < 1 || object(route.limit)?.context !== contextTokens) return;
  const price = object(row.pricing);
  const inputPer1M = hostedRate(price?.prompt);
  const outputPer1M = hostedRate(price?.completion);
  if (!inputPer1M || !outputPer1M) return;
  return {
    slug: identity.slug, name, lab: identity.lab, releaseDate, asOf: today, modifiedOn: today, openWeight,
    openRouterId: id, canonical, modelsDevId, contextTokens, inputPer1M, outputPer1M, status: "listed",
  };
}

function listingOrder(a: Listing, b: Listing) {
  return b.releaseDate.localeCompare(a.releaseDate) || a.slug.localeCompare(b.slug);
}

/** Only absence or an explicit withdrawal can take a published page out of the index. */
function withdrawn(old: Listing, entry: Record<string, unknown> | null | undefined,
  routes: Record<string, unknown>, models: Record<string, unknown>, today: string) {
  if (entry === undefined) return true;
  if (!entry || entry.canonical_slug !== old.canonical) return false;
  if (validDay(entry.expiration_date) && entry.expiration_date <= today) return true;
  if (!Object.hasOwn(routes, old.openRouterId)) return !Object.values(routes).some(r => object(r)?.id === old.openRouterId);
  const route = object(routes[old.openRouterId]);
  if (route?.id !== old.openRouterId || route.canonical_model_id !== old.modelsDevId) return false;
  if (route.status === "deprecated") return true;
  if (!Object.hasOwn(models, old.modelsDevId)) return !Object.values(models).some(m => object(m)?.id === old.modelsDevId);
  const model = object(models[old.modelsDevId]);
  return model?.id === old.modelsDevId && model.status === "deprecated";
}

export function validateListings(doc: ListingDataset, releases: readonly PublishedRelease[]) {
  if (doc.schemaVersion !== 1 || !Array.isArray(doc.listings) || Object.keys(doc).length !== 2) throw new Error("Invalid listings");
  const seen = new Set(releases.map(r => r.slug));
  let prior: Listing | undefined;
  for (const row of doc.listings) {
    const identity = listingIdentity(row.openRouterId, row.canonical, row.modelsDevId, row.name);
    if (!identity || row.slug !== identity.slug || row.lab !== identity.lab || seen.has(row.slug) ||
        !validDay(row.releaseDate) || !validDay(row.modifiedOn) || !validDay(row.asOf) ||
        row.releaseDate > row.asOf || identity.date > row.asOf || row.asOf > row.modifiedOn ||
        !(row.status === "unconfirmed" || (row.status === "listed" && row.asOf === row.modifiedOn)) ||
        !Number.isSafeInteger(row.contextTokens) || row.contextTokens < 1 || typeof row.openWeight !== "boolean" ||
        ![row.inputPer1M, row.outputPer1M].every(rate => Number.isFinite(rate) && rate > 0) ||
        Object.keys(row).length !== 14 || (prior && listingOrder(prior, row) >= 0)) throw new Error("Invalid or duplicate listing");
    seen.add(row.slug);
    prior = row;
  }
}

/** Keep a dated record when either catalog withdraws an entry. Scores take over the same URL. */
export function buildListings(
  raw: Pick<RawInputs, "openRouter" | "modelsCatalog">, releases: readonly PublishedRelease[], today: string,
  previous: ListingDataset | null = null, pins: readonly ListingPin[] = paidChoices,
): ListingDataset {
  if (previous) validateListings(previous, []);
  const catalog = object(raw.modelsCatalog);
  const models = object(catalog?.models);
  const host = object(object(catalog?.providers)?.openrouter);
  const routes = object(host?.models);
  const router = object(raw.openRouter);
  const data = router?.data;
  if (!validDay(today) || host?.id !== "openrouter" || !routes || !models ||
      !Object.keys(routes).length || !Object.keys(models).length || !Array.isArray(data) || !data.length ||
      object(router?.links)?.next != null || (router?.total_count != null && router.total_count !== data.length)) {
    throw new Error("Incomplete OpenRouter or models.dev listing catalog");
  }
  const scored = new Map(releases.map(r => [r.slug, r]));
  const prior = new Map(previous?.listings.map(r => [r.slug, r]));
  const byId = new Map<string, Record<string, unknown> | null>();
  const canonicals = new Set<string>();
  for (const entry of data) {
    const item = object(entry);
    if (typeof item?.id !== "string" || !item.id.trim()) throw new Error("Missing OpenRouter listing ID");
    if (!isListingId(item.id)) continue;
    byId.set(item.id, byId.has(item.id) ? null : item);
    if (typeof item.canonical_slug === "string" && item.alias_target == null) canonicals.add(item.canonical_slug);
  }
  const keyed = (rows: Record<string, unknown>) => Object.entries(rows).some(([id, row]) => object(row)?.id === id);
  if (prior.size && (!byId.size || !keyed(routes) || !keyed(models))) {
    throw new Error("Unrecognized OpenRouter or models.dev listing catalog");
  }
  const fresh = new Map<string, Listing | null>();
  for (const entry of byId.values()) {
    if (!entry) continue;
    const row = readListing(entry, routes, models, today);
    if (!row) continue;
    const old = prior.get(row.slug);
    if (old && (old.openRouterId !== row.openRouterId || old.modelsDevId !== row.modelsDevId ||
        old.canonical !== row.canonical || old.releaseDate !== row.releaseDate)) {
      throw new Error(`Review changed listing identity for ${old.slug}`);
    }
    if (scored.has(row.slug)) continue;
    if (!old && row.releaseDate < LISTINGS_SINCE && !pins.some(p => p.id === row.openRouterId && p.canonical === row.canonical)) continue;
    // Two different IDs cannot claim the same page, even after slug normalization.
    fresh.set(row.slug, fresh.has(row.slug) ? null : row);
  }
  const result: Listing[] = [];
  for (const old of prior.values()) {
    const release = scored.get(old.slug);
    if (release) {
      const identity = listingIdentity(old.openRouterId, old.canonical, old.modelsDevId, old.name)!;
      if (release.provider !== identity.provider || release.releaseDate !== old.releaseDate || slugify(release.name) !== old.slug) {
        throw new Error(`Review benchmark identity for ${old.slug}`);
      }
    } else if (!fresh.get(old.slug)) {
      if ((!byId.has(old.openRouterId) && canonicals.has(old.canonical)) ||
          !withdrawn(old, byId.get(old.openRouterId), routes, models, today)) {
        throw new Error(`Review invalid or duplicate listing for ${old.slug}`);
      }
      result.push(old.status === "unconfirmed" ? old : { ...old, status: "unconfirmed", modifiedOn: today });
    }
  }
  for (const row of fresh.values()) {
    if (!row) continue;
    const old = prior.get(row.slug);
    result.push(old && isDeepStrictEqual(row, { ...old, asOf: today, modifiedOn: today }) ? old : row);
  }
  const next = { schemaVersion: 1, listings: result.sort(listingOrder) } as const;
  validateListings(next, releases);
  return next;
}

/** Where LiteLLM keeps each lab's own prices. Its other prefixes are hosts. */
const LITELLM_PREFIX: Readonly<Record<ProviderId, string>> = {
  anthropic: "",
  openai: "",
  google: "gemini/",
  deepseek: "deepseek/",
  moonshot: "moonshot/",
  zai: "zai/",
  qwen: "dashscope/",
  xai: "xai/",
};

/** LiteLLM's ids: claude-opus-5-5, gpt-6.2-sol, gemini/gemini-4-carbon, dashscope/qwen3.8-max. */
function litellmKey(provider: ProviderId, name: string): string {
  const id = name
    .toLowerCase()
    .trim()
    .replace(/[()]/g, "")
    .replace(/\s+/g, "-")
    .replace(/^qwen-(?=\d)/, "qwen");
  return LITELLM_PREFIX[provider] + (provider === "anthropic" ? id.replace(/\./g, "-") : id);
}

/**
 * LiteLLM puts a lab's peak price first and its off-peak price in a field of
 * its own. A model that costs more for long inputs may have only tiers, of
 * which this takes the first.
 */
function litellmPrice(prices: Record<string, unknown>, key: string): ModelPricing | null {
  // biome-ignore lint/suspicious/noExplicitAny: upstream JSON, checked by tokenPrices
  const read = (t: any) =>
    tokenPrices(1e6, t?.input_cost_per_token, t?.output_cost_per_token, t?.cache_read_input_token_cost);
  // biome-ignore lint/suspicious/noExplicitAny: upstream JSON, checked by tokenPrices
  const entry = prices[key] as any;
  const tiers = Array.isArray(entry?.tiered_pricing) ? entry.tiered_pricing : [];
  // biome-ignore lint/suspicious/noExplicitAny: upstream JSON, checked by tokenPrices
  const full = read(entry) ?? read(tiers.find((t: any) => t?.range?.[0] === 0));
  const offPeak = read(entry?.off_peak_pricing);
  const price = listPrice("litellm", offPeak ?? full, entry?.max_input_tokens, offPeak && full);
  if (price && key === "xai/grok-5-beta" && /promotional beta rates/i.test(entry?.metadata?.notes ?? "")) {
    return { ...price, promotional: true };
  }
  return price;
}

/**
 * The lab's entry on models.dev for one release. DeepSeek moves its ids to each
 * new build, which models.dev tells apart by name ("DeepSeek V4.1 Flash 1214"
 * for `deepseek-flash`) or by date (`deepseek-v4-pro`, August 13).
 */
function labEntry(modelsDev: ReadonlyMap<string, CatalogMeta>, provider: ProviderId, slug: string) {
  const entries = [...modelsDev.values()].filter((m) => m.provider === provider && m.pricing);
  return (
    entries.find((m) => m.slug === slug) ??
    entries.find((m) => slugify(m.name) === slug) ??
    entries.find((m) => m.releaseDate && `${m.slug}-${m.releaseDate.slice(5).replace("-", "")}` === slug)
  );
}

type PriceLists = Readonly<{
  prices: Record<string, unknown>;
  modelsDev?: ReadonlyMap<string, CatalogMeta>;
  openRouter?: ReadonlyMap<string, CatalogMeta>;
}>;

/**
 * The lab's own price, so that it moves only when the lab moves it. A price that
 * no list confirms any more stays, with the last recorded day it was confirmed.
 * OpenRouter's price belongs to whichever host it lists first, so it comes last
 * and never replaces a lab's.
 */
export function readPricing(
  { provider, slug, name }: Pick<ModelRelease, "provider" | "slug" | "name">,
  { prices, modelsDev = new Map(), openRouter }: PriceLists,
  previous?: ReleaseDataset | null,
): ModelPricing | null {
  const listed = RETIRED_PRICES[slug] ?? litellmPrice(prices, litellmKey(provider, name));
  if (listed) return listed;

  const last = previous?.releases.find((r) => r.slug === slug)?.pricing;
  const kept =
    previous && last && last.source !== "openrouter"
      ? { ...last, asOf: last.asOf ?? (previous.checkedAt ?? previous.updatedAt).slice(0, 10) }
      : null;
  // Keep the newer LiteLLM confirmation even if models.dev agrees. Switching
  // sources would let the older page price win again on the next refresh.
  const read = LAB_PRICES[slug];
  if (read) return kept?.source === "litellm" && kept.asOf > read.asOf ? kept : read;

  const entry = labEntry(modelsDev, provider, slug);
  const current = entry?.pricing;
  if (current) {
    const agrees = (p: TokenPrices | null | undefined) =>
      p?.inputPer1M === current.inputPer1M && p.outputPer1M === current.outputPer1M;
    // LiteLLM may have the same id with the peak price too. It names no build, so
    // the prices have to agree.
    const byId = litellmPrice(prices, LITELLM_PREFIX[provider] + entry.id);
    if (byId && (agrees(byId) || agrees(byId.peak))) return byId;
    // models.dev has no peak prices, and some of its prices differ from LiteLLM's.
    // So it takes over from LiteLLM only where the price stays the same.
    const same = agrees(last) && last?.cachedInputPer1M === current.cachedInputPer1M && !last.peak;
    if (last?.source !== "litellm" || same) return current;
  }
  return kept ?? openRouter?.get(`${provider}:${slug}`)?.pricing ?? null;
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
  "x-ai": "xai",
  qwen: "qwen",
  xai: "xai",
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
  modelsCatalog?: unknown;
}>;

/** `previous` is the last published data, for what the lists no longer say. */
export function buildDataset(raw: RawInputs, snapshotDate: string, previous: ReleaseDataset | null): ReleaseDataset {
  const tb = pickTerminalBenchRuns(raw.tb);
  const epoch = readEpoch(raw.epoch);
  const cursorBench = readCursorBench(raw.epoch);
  if (cursorBench) {
    for (const [slug, { published }] of Object.entries(CURATION)) {
      if (!published || published.releaseDate > snapshotDate) continue;
      const { provider, name, releaseDate } = published;
      const key = `${provider}:${slug}`;
      const prior = previous?.releases.find((r) => r.slug === slug && r.provider === provider);
      const runs = cursorBench.get(key)?.runs ?? new Map<EffortSlug, CursorBenchRun>();
      // An archived result replaces a launch result per setting. If the
      // archive later loses it, let the partial refresh check catch that.
      for (const row of published.cursorBench) {
        if (runs.has(row.effort) || prior?.cursorBench?.some((r) => r.effort === row.effort && !r.sourceUrl)) continue;
        runs.set(row.effort, { ...row, sourceUrl: CURSOR_BENCH.url });
      }
      cursorBench.set(key, { provider, slug, name, releaseDate, runs });
    }
  }
  const gameBench = raw.gameBench === undefined ? null : readGameBench(raw.gameBench);
  const openRouter = raw.openRouter === undefined ? undefined : readOpenRouter(raw.openRouter);
  const modelsDev = raw.modelsDev === undefined ? undefined : readModelsDev(raw.modelsDev);

  // A host can delist a model while GameBench still publishes its results.
  // Reuse only the identity of a previously matched release, never its scores.
  const priorGames = new Map(
    previous?.releases.filter((r) => r.gameBench?.length).map((r) => [`${r.provider}:${r.slug}`, r]),
  );
  const gameBenchProviders = new Map<string, ProviderId>();
  if (gameBench) {
    for (const key of gameBench.byModel.keys()) {
      const [provider, slug] = key.split(":") as [ProviderId, string];
      if (!provider || !slug || NON_TEXT_MODEL_RE.test(slug)) continue;
      if (provider === "openai" && /-pro$/.test(slug)) continue;
      if (epoch.has(slug) || openRouter?.has(key) || modelsDev?.has(key) || priorGames.has(key)) {
        gameBenchProviders.set(slug, provider);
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
    ...gameBenchProviders.keys(),
    ...Object.keys(CURATION).filter((slug) => epoch.has(slug) || CURATION[slug]?.releaseDate),
  ]);

  type Draft = Omit<ModelRelease, "deprecated" | "supersededOn">;
  const drafts: Draft[] = [];
  for (const slug of slugs) {
    const run = tb.get(slug);
    const group = epoch.get(slug);
    const cbMeta = cursorBenchBySlug.get(slug);
    const gbProvider = gameBenchProviders.get(slug);
    const curated = CURATION[slug] ?? {};
    const provider = run?.provider ?? group?.provider ?? cbMeta?.provider ?? gbProvider;
    const catalogKey = provider ? `${provider}:${slug}` : "";
    const orMeta = catalogKey ? openRouter?.get(catalogKey) : undefined;
    const mdMeta = catalogKey ? modelsDev?.get(catalogKey) : undefined;
    const priorGame = gbProvider && priorGames.get(catalogKey);
    const name = group?.name ?? run?.name ?? cbMeta?.name ?? mdMeta?.name ?? orMeta?.name ?? priorGame?.name;
    const dates = [
      run?.releaseDate,
      group?.releaseDate,
      cbMeta?.releaseDate,
      mdMeta?.releaseDate,
      orMeta?.releaseDate,
    ].filter(isDate).sort();
    const releaseDate = curated.releaseDate ?? curated.published?.releaseDate ?? dates[0] ?? priorGame?.releaseDate;
    if (!provider || !name || !releaseDate) {
      console.warn(`! Skipped ${slug}: no ${!provider ? "lab" : !name ? "name" : "release date"}`);
      continue;
    }
    if (releaseDate < MIN_RELEASE_DATE) continue;
    if (run && group && run.name && slugify(run.name) !== slug) {
      console.warn(`! ${slug}: Terminal-Bench calls it "${run.name}", Epoch "${group.name}"`);
    }
    // Either list may miss that the weights are out. Once neither says, the flag stays.
    const openWeight =
      curated.openWeight ??
      anyOpen(orMeta?.openWeight, mdMeta?.openWeight) ??
      previous?.releases.find((r) => r.slug === slug)?.openWeight;
    drafts.push({
      slug,
      name,
      provider,
      releaseDate,
      openWeight,
      announcementUrl: curated.announcementUrl ?? run?.modelUrl ?? null,
      pricing: readPricing({ provider, slug, name }, { prices: raw.prices, modelsDev, openRouter }, previous),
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
  /** Prices to read again: read by hand, off every list, or a host's. Those of retired builds are final. */
  uncheckedPrices: readonly string[];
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
  const uncheckedPrices = ds.releases
    .flatMap(({ slug, pricing: p }) =>
      p && (p.asOf || p.source === "openrouter") && !RETIRED_PRICES[slug]
        ? [[slug, p.source, p.asOf && `as of ${p.asOf}`, p.sourceUrl].filter(Boolean).join(", ")]
        : [],
    )
    .sort();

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
    uncheckedPrices,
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
    if (`/models/${r.slug}` === localPath || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(r.slug)) throw new Error(`Bad slug ${at}`);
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
    const price = r.pricing;
    if (price) {
      for (const p of [price, price.peak]) {
        if (p && !(p.inputPer1M > 0 && p.outputPer1M > 0)) throw new Error(`Bad pricing ${at}`);
      }
      // A price read by hand names its page and day. The others name their list.
      const cited =
        price.source === "lab"
          ? httpsOrNull(price.sourceUrl) !== null && price.asOf !== null
          : ids.has(price.source) && price.sourceUrl === null;
      if (!cited || (price.asOf !== null && !(isDate(price.asOf) && price.asOf <= ds.snapshotDate))) {
        throw new Error(`Bad price source ${at}`);
      }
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
      if (run.sourceUrl !== undefined && run.sourceUrl !== CURSOR_BENCH.url) {
        throw new Error(`Bad CursorBench source ${at}`);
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

const CHECK_DATES: readonly string[] = ["modifiedOn", "pageModifiedOn", "comparisonModifiedOn", "editorTurnModifiedOn", "reviewedOn"];

/** Comparisons omit the coding effort tables. Only a priced editor turn shows cache rates. */
function turnFacts({ gameBench, cursorBench, ...rest }: ModelRelease) {
  return rest;
}

function shownFacts(r: ModelRelease) {
  return { ...turnFacts(r), lead: leadGameBench(r), settings: codingSettings(r) };
}

function comparisonFacts(release: ModelRelease) {
  const { pricing, ...facts } = turnFacts(release);
  return { ...facts, pricing: pricing && { ...pricing, cachedInputPer1M: undefined } };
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
  const previous = prior?.pageModifiedOn ?? prior?.modifiedOn ?? today;
  const pageModifiedOn = unchanged(shownFacts) ? previous : today;
  const comparisonModifiedOn = unchanged(comparisonFacts) ? prior?.comparisonModifiedOn ?? previous : today;
  const editorTurnModifiedOn = unchanged(turnFacts)
    ? prior?.editorTurnModifiedOn ?? prior?.comparisonModifiedOn ?? previous : today;
  return {
    modifiedOn: (unchanged((r) => r) && prior?.modifiedOn) || today,
    pageModifiedOn,
    ...(comparisonModifiedOn !== pageModifiedOn && { comparisonModifiedOn }),
    ...(editorTurnModifiedOn !== comparisonModifiedOn && { editorTurnModifiedOn }),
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
      const { slug, name, provider, releaseDate, modifiedOn, pageModifiedOn, comparisonModifiedOn, editorTurnModifiedOn, ...rest } = reviewed;
      return { slug, name, provider, releaseDate, ...dates, ...rest };
    }),
  };
}

export function validatePublication(ds: ReleaseDataset, previous?: ReleaseDataset | null) {
  // A catalog with no recognized models may have changed its response format.
  for (const { id } of previous?.sources ?? []) {
    if ((id === "openrouter" || id === "models-dev") && !ds.sources.some((s) => s.id === id)) {
      throw new Error(`Missing source ${id}. Review the catalog before publishing.`);
    }
  }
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
        !r.pageModifiedOn || !isDate(r.pageModifiedOn) || r.pageModifiedOn > r.modifiedOn ||
        (r.comparisonModifiedOn !== undefined && (!validDay(r.comparisonModifiedOn) || r.comparisonModifiedOn >= r.pageModifiedOn)) ||
        (r.editorTurnModifiedOn !== undefined && (!validDay(r.editorTurnModifiedOn) || !r.comparisonModifiedOn ||
          r.editorTurnModifiedOn <= r.comparisonModifiedOn || r.editorTurnModifiedOn > r.pageModifiedOn))) {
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
  // A lab that moves an id to a new build leaves a price or two unconfirmed.
  const unconfirmed = (previous?.releases ?? []).flatMap(({ slug, pricing }) => {
    const next = live.get(slug)?.pricing;
    return pricing && !pricing.asOf && next?.asOf && next.source !== "lab" ? [slug] : [];
  });
  if (unconfirmed.length > 2) {
    throw new Error(
      `No list confirms the price of ${unconfirmed.join(", ")} any more. Review the source change, and add prices the labs retired to RETIRED_PRICES.`,
    );
  }
}

function listingsPath(target: string) {
  return path.join(path.dirname(target), "listings.json");
}

function loadListings(target: string): ListingDataset {
  const doc = JSON.parse(readFileSync(listingsPath(target), "utf8")) as ListingDataset;
  validateListings(doc, []);
  return doc;
}

/** Stage both documents before replacing either. Restore the first if the second rename fails. */
export function publish(ds: ReleaseDataset, target: string, replace = renameSync, nextListings?: ListingDataset) {
  const previous = loadExistingDataset(target);
  if (existsSync(target) && !previous) throw new Error("Cannot read the last catalog");
  validatePublication(ds, previous);
  const files: { path: string; doc: ReleaseDataset | ListingDataset }[] = [];
  if (!nextListings || !isDeepStrictEqual(previous, ds)) files.push({ path: target, doc: ds });
  if (nextListings) {
    validateListings(nextListings, ds.releases);
    const file = listingsPath(target);
    if (path.resolve(file) === path.resolve(target)) throw new Error("The releases and listings paths must differ");
    if (!existsSync(file) || !isDeepStrictEqual(loadListings(target), nextListings)) files.push({ path: file, doc: nextListings });
  }
  mkdirSync(path.dirname(target), { recursive: true });
  const staged = files.map(({ path, doc }) => ({
    path, stage: `${path}.${randomUUID()}.tmp`, data: `${JSON.stringify(doc, null, 2)}\n`,
    original: existsSync(path) ? readFileSync(path) : null,
  }));
  const replaced: typeof staged = [];
  try {
    for (const file of staged) writeFileSync(file.stage, file.data, { flag: "wx" });
    for (const file of staged) {
      replace(file.stage, file.path);
      replaced.push(file);
    }
  } catch (error) {
    for (const file of replaced) {
      if (file.original === null) rmSync(file.path);
      else {
        writeFileSync(file.stage, file.original, { flag: "wx" });
        renameSync(file.stage, file.path);
      }
    }
    throw error;
  } finally {
    for (const file of staged) rmSync(file.stage, { force: true });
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

/** What fetching needs from outside, so that a test can stand in for it. */
export type Net = Readonly<{
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  sleep: (ms: number) => Promise<unknown>;
  now: () => number;
}>;
const LIVE: Net = { fetch, sleep, now: Date.now };

/** Tries for each file, 4, 8, 16 and 32 seconds apart unless the server asks for longer. */
const TRIES = 5;
const TRY_MS = 45_000;
/** All of a run's fetching, waits included. Its job in refresh.yml has 10 minutes and needs about 3. */
const FETCH_MS = 120_000;
/** Rate limits, timeouts and server errors, which include Cloudflare's 520 to 530. */
const mayPass = (status: number) => status >= 500 || [408, 425, 429].includes(status);

/** `Retry-After` holds seconds or a date. */
function retryAfterMs(value: string | null, now: number): number {
  const ms = Number.isFinite(Number(value)) ? Number(value) * 1000 : Date.parse(value!) - now;
  return ms > 0 ? ms : 0;
}

async function fetchBytes(url: string, headers: Record<string, string>, net: Net, deadline: number) {
  for (let attempt = 1; ; attempt++) {
    let problem = "";
    let retry = true;
    let wait = 2000 * 2 ** attempt;
    try {
      const signal = AbortSignal.timeout(Math.max(1, Math.min(TRY_MS, deadline - net.now())));
      const res = await net.fetch(url, { headers: { "User-Agent": USER_AGENT, ...headers }, signal });
      if (res.ok) return new Uint8Array(await res.arrayBuffer());
      const asked = res.headers.get("Retry-After");
      problem = `HTTP ${res.status}${asked ? `, Retry-After ${asked}` : ""}`;
      // GitHub also answers 403 with Retry-After when requests come too fast.
      retry = mayPass(res.status) || (res.status === 403 && asked !== null);
      wait = Math.max(wait, retryAfterMs(asked, net.now()));
      await res.body?.cancel();
    } catch (error) {
      // Refused, dropped, cut off or timed out, before the body or in it.
      problem ||= error instanceof Error ? error.message : String(error);
    }
    if (!retry || attempt === TRIES || net.now() + wait >= deadline) {
      throw new Error(`${url}: ${problem} (${attempt === 1 ? "1 try" : `${attempt} tries`})`);
    }
    console.warn(`! ${url}: ${problem}. Trying again in ${Math.round(wait / 1000)} s.`);
    await net.sleep(wait);
  }
}

/** Every source, or an error. A run never continues with part of them. */
export async function fetchInputs(net: Net = LIVE): Promise<RawInputs> {
  const deadline = net.now() + FETCH_MS;
  const text = async (url: string, headers: Record<string, string> = {}) =>
    new TextDecoder().decode(await fetchBytes(url, headers, net, deadline));
  const json = async (url: string, headers?: Record<string, string>) => JSON.parse(await text(url, headers));

  const github: Record<string, string> = { Accept: "application/vnd.github+json" };
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (token) github.Authorization = `Bearer ${token}`;
  const listing = (await json(TB_LISTING_URL, github)) as Array<{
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
        text: await text(item.download_url!),
      })),
    );
    tb.push(...batch);
  }
  const [zip, prices, gameBench, openRouter, modelsDev, modelsCatalog] = await Promise.all([
    fetchBytes(EPOCH_ZIP_URL, {}, net, deadline),
    json(LITELLM_URL) as Promise<Record<string, unknown>>,
    json(GAME_BENCH_URL),
    json(OPENROUTER_URL),
    json(MODELS_DEV_URL),
    json(MODELS_CATALOG_URL),
  ]);
  return { tb, epoch: readZipEntries(zip, epochFileNames()), prices, gameBench, openRouter, modelsDev, modelsCatalog };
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
  const catalogPath = path.join(dir, "models-dev", "catalog.json");
  const modelsCatalog = existsSync(catalogPath) ? JSON.parse(readFileSync(catalogPath, "utf8")) : undefined;
  return { tb, epoch: readZipEntries(zip, epochFileNames()), prices, gameBench, openRouter, modelsDev, modelsCatalog };
}

function describe(ds: ReleaseDataset): string {
  const runs = ds.releases.filter((r) => r.terminalBench).length;
  const scores = ds.releases.reduce((n, r) => n + r.epoch.length, 0);
  const efforts = ds.releases.reduce((n, r) => n + (r.gameBench?.length ?? 0), 0);
  const cursorEfforts = ds.releases.reduce((n, r) => n + (r.cursorBench?.length ?? 0), 0);
  const priced = ds.releases.filter((r) => r.pricing).length;
  return `${ds.releases.length} releases, ${runs} Terminal-Bench runs, ${scores} Epoch scores, ${efforts} GameBench 2 settings, ${cursorEfforts} CursorBench settings, ${priced} priced`;
}

/** One run of the command. It writes only once every source has answered and passed its checks. */
export async function refresh(args: readonly string[], target = DATA_PATH, net: Net = LIVE): Promise<void> {
  if (args.includes("--check")) {
    const existing = JSON.parse(readFileSync(target, "utf8")) as ReleaseDataset;
    validatePublication(existing);
    const listings = loadListings(target);
    validateListings(listings, existing.releases);
    console.log(`✓ Checked data/listings.json: ${listings.listings.length} listings.`);
    console.log(
      `✓ Checked data/releases.json: ${describe(existing)}; latest ${existing.releases[0]?.name} (${existing.releases[0]?.releaseDate}).`,
    );
    return;
  }

  const fromRawIdx = args.indexOf("--from-raw");
  const fromRawDir = fromRawIdx >= 0 ? (args[fromRawIdx + 1] ?? null) : null;
  const forceWrite = args.includes("--force");
  const today = new Date().toISOString().slice(0, 10);

  const existing = loadExistingDataset(target);
  const raw = fromRawDir ? readInputs(fromRawDir) : await fetchInputs(net);
  const draft = buildDataset(raw, today, existing);
  if (args.includes("--candidate")) {
    // An unreviewed export can only go to stdout, never the publication path.
    console.log(JSON.stringify(draft, null, 2));
    return;
  }
  const dataset = reviewDataset(draft, raw.tb, existing);
  validatePublication(dataset, existing);
  const previous = existsSync(listingsPath(target)) ? loadListings(target) : null;
  // Offline archives predating the second catalog cannot attest to a delisting.
  const next = fromRawDir && raw.modelsCatalog === undefined ? previous
    : buildListings(raw, dataset.releases, today, previous);
  if (next) validateListings(next, dataset.releases);
  const exhaustiveness = checkExhaustiveness(raw, dataset);
  if (exhaustiveness.droppedTerminalBench.length > 0 || exhaustiveness.droppedEpoch.length > 0) {
    throw new Error(
      `Exhaustiveness check failed: dropped Terminal-Bench [${exhaustiveness.droppedTerminalBench.join(", ")}], dropped Epoch [${exhaustiveness.droppedEpoch.join(", ")}]`,
    );
  }
  if (args.includes("--audit")) {
    console.log(JSON.stringify({
      ...exhaustiveness,
      listings: next?.listings.map(({ slug, status }) => ({ slug, status })) ?? [],
    }, null, 2));
    return;
  }
  if (exhaustiveness.missingPricing.length > 0) {
    console.warn(`! Missing pricing on ${exhaustiveness.missingPricing.length} releases: ${exhaustiveness.missingPricing.join(", ")}`);
  }
  if (exhaustiveness.unbenchmarkedCatalog.length > 0) {
    console.log(
      `i Catalog audit: ${exhaustiveness.unbenchmarkedCatalog.length} recent OpenRouter/models.dev models have no Terminal-Bench or Epoch scores yet.`,
    );
  }

  const listingChanges = !isDeepStrictEqual(next, previous);
  const releaseChanges = !existing || hasDatasetChanges(existing, dataset);
  const record = forceWrite || args.includes("--record-check");
  if (releaseChanges || listingChanges || record) {
    const publication = releaseChanges ? dataset : record ? { ...existing, checkedAt: dataset.checkedAt } : existing;
    publish(publication, target, renameSync, next ?? undefined);
  }
  if (listingChanges) console.log(`✓ Wrote data/listings.json: ${next!.listings.length} listings.`);
  if (!releaseChanges) {
    console.log(`✓ Checked upstream (${describe(dataset)}): no release or benchmark updates.`);
    return;
  }
  console.log(`✓ Wrote data/releases.json: ${describe(dataset)} (snapshot ${dataset.snapshotDate}).`);
}

if (import.meta.main) await refresh(process.argv.slice(2));
