import { describe, expect, spyOn, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { deflateRawSync } from "node:zlib";
import rawDataset from "../data/releases.json";
import {
  buildDataset,
  changeDates,
  checkExhaustiveness,
  epochEffort,
  familyKey,
  fetchInputs,
  hasDatasetChanges,
  parseCsv,
  pickTerminalBenchRuns,
  readCursorBench,
  readGameBench,
  readModelsDev,
  readOpenRouter,
  readPricing,
  readZipEntries,
  refresh,
  slugify,
  supersessionDates,
  validateDataset,
  validatePublication,
  type Net,
} from "../scripts/refresh-data";
import { PRICING } from "./test-fixtures";
import type { ModelRelease, ReleaseDataset } from "./types";

const dataset = rawDataset as unknown as ReleaseDataset;

test("GameBench 2 reads complete ranked settings and cites the release", () => {
  const complete = {
    model_slug: "google-gemini-4-carbon",
    provider_key: "google",
    reasoning_level: "High",
    ranking_status: "ranked",
    score: 94.8,
    headline_games: Object.fromEntries(Array.from({ length: 8 }, (_, index) => [index, {}])),
    codegen_cost_usd: { mean: 0.8, cost_is_complete: true, evidence_basis: "Standard list-price estimate" },
  };
  const { source, byModel } = readGameBench({
    public_release_id: "gb2-20261119-235af8c04037",
    track_id: "full_freedom/mixed",
    rows: [
      complete,
      { ...complete, reasoning_level: "Medium", codegen_cost_usd: { ...complete.codegen_cost_usd, cost_is_complete: false } },
      { ...complete, reasoning_level: "Low", ranking_status: "provisional" },
      { ...complete, reasoning_level: "Minimal", headline_games: { 0: {} } },
    ],
  });
  expect(source.url).toBe("https://benchmarks.duellab.org/releases/gb2-20261119-235af8c04037/");
  expect([...byModel.get("google:gemini-4-carbon")!.values()]).toEqual([
    { effort: "high", score: 94.8, costPerProgramUsd: 0.8, costBasis: "Standard list-price estimate" },
  ]);
});

test("CursorBench reads multi-effort coding runs from Epoch AI's archive", () => {
  expect(readCursorBench(new Map())).toBeNull();
  const files = new Map([
    [
      "model_metadata.csv",
      "model_version,organization,model_group,date\nclaude-opus-5-6_xhigh,Anthropic,Claude Opus 5.6,2026-12-21\nclaude-opus-5-6_max,Anthropic,Claude Opus 5.6,2026-12-21",
    ],
    [
      "cursorbench_external.csv",
      [
        "Model version,Score,Reasoning level,Cost per task,Tokens per task,Steps per task,Release date,Organization",
        "claude-opus-5-6_xhigh,0.609,Extra High,4.62,69463,36,2026-12-21,Anthropic",
        "claude-opus-5-6_max,0.639,Max,15.62,281635,111,2026-12-21,Anthropic",
        "grok-4.7_xhigh,0.486,Extra High,10.19,90268,110,2026-09-21,xAI",
      ].join("\n"),
    ],
  ]);
  const parsed = readCursorBench(files)!;
  expect([...parsed.keys()]).toEqual(["anthropic:claude-opus-5-6", "xai:grok-4-7"]);
  expect([...parsed.get("anthropic:claude-opus-5-6")!.runs.values()]).toEqual([
    { effort: "xhigh", score: 60.9, costPerTaskUsd: 4.62, tokensPerTask: 69463, stepsPerTask: 36 },
    { effort: "max", score: 63.9, costPerTaskUsd: 15.62, tokensPerTask: 281635, stepsPerTask: 111 },
  ]);
});

test("Grok 5 Beta uses the published CodeBench settings until Epoch reports each one", () => {
  const csv = "Model version,Score,Reasoning level,Cost per task,Tokens per task,Steps per task,Release date,Organization";
  const build = (row = "", previous: ReleaseDataset | null = null, notes = "Promotional beta rates") => buildDataset({
    tb: [],
    epoch: new Map([
      ["model_metadata.csv", "model_version,organization,model_group,date"],
      ["gpqa_diamond.csv", "Model version"],
      ["mirrorcode.csv", "Model version"],
      ["frontiermath_tiers_1_3_v2.csv", "Model version"],
      ["cursorbench_external.csv", [csv, row].join("\n")],
    ]),
    prices: { "xai/grok-5-beta": {
      input_cost_per_token: 1e-6, output_cost_per_token: 3e-6, cache_read_input_token_cost: 1e-7,
      max_input_tokens: 576000, metadata: { notes },
    } },
  }, "2027-01-01", previous);
  const first = build();
  const grok = first.releases.find(r => r.slug === "grok-5-beta")!;
  expect(grok).toMatchObject({
    name: "Grok 5 Beta", provider: "xai", releaseDate: "2026-12-31", terminalBench: null,
    pricing: { source: "litellm", inputPer1M: 1, outputPer1M: 3, cachedInputPer1M: 0.1, promotional: true },
  });
  expect(grok.cursorBench?.map(r => [r.effort, r.score, r.costPerTaskUsd, r.tokensPerTask, r.stepsPerTask])).toEqual([
    ["low", 59.8, 0.87, 10515, 33], ["medium", 64.3, 2.29, 22461, 63],
    ["high", 66.1, 4.27, 35897, 105], ["max", 67.5, 8.25, 63464, 190],
  ]);
  expect(build("", first, "Standard rates").releases.find((r) => r.slug === grok.slug)?.pricing?.promotional).toBeUndefined();
  const row = "grok-5-beta_max,0.69,Max,9,63800,191,2026-12-31,xAI";
  const next = build(row, first);
  const updated = next.releases.filter(r => r.slug === "grok-5-beta");
  expect(updated).toHaveLength(1);
  expect(updated[0]!.cursorBench?.map(r => r.score)).toEqual([59.8, 64.3, 66.1, 69]);
  expect(hasDatasetChanges(next, build(row, next))).toBe(false);
  // A partial archive must fail the publication check instead of moving back to the launch score.
  const partial = build("", next).releases.find(r => r.slug === grok.slug)!;
  expect(partial.cursorBench?.some(r => r.effort === "max")).toBe(false);
});

type TbSpec = Readonly<{
  leaderboard?: string;
  model: string;
  label: string;
  org?: string;
  agent: string;
  agentVersion?: string;
  effort?: string;
  accuracy: number;
  cost?: number;
  output?: number;
  duration?: number;
  date?: string;
}>;

/** A leaderboard submission file, shaped like harbor-framework/terminal-bench's. */
function tbFile(name: string, spec: TbSpec) {
  const trials = 330;
  return {
    name,
    text: JSON.stringify({
      ...(spec.leaderboard ? { leaderboard: spec.leaderboard } : {}),
      source_filter: {
        agent: spec.agent.toLowerCase(),
        agent_version: spec.agentVersion ?? "1.0.0",
        model_name: spec.model,
        reasoning_effort: spec.effort ?? "high",
      },
      metadata: {
        agent_display: { label: spec.agent, url: "https://example.com/agent" },
        model_display: { label: spec.label, url: "https://example.com/model" },
        model_org: { label: spec.org ?? "OpenAI" },
        date: spec.date ?? "2027-03-01",
        reasoning_effort: spec.effort ?? "high",
      },
      metrics: {
        accuracy: spec.accuracy,
        accuracy_ci95_half_width: 2.75,
        n_trials: trials,
        successes: Math.round((spec.accuracy / 100) * trials),
        output_tokens: spec.output ?? 16_025_130,
        total_tokens: 500_000_000,
        total_cost_usd: spec.cost ?? 349.17,
        avg_trial_duration_sec: spec.duration ?? 1212,
      },
    }),
  };
}

/** A minimal ZIP archive with deflated entries. */
function zipOf(files: Record<string, string>): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameBytes = enc.encode(name);
    const data = deflateRawSync(enc.encode(text));
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(8, 8, true);
    lv.setUint32(18, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, 8, true);
    cv.setUint32(20, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    parts.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const size = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, centrals.length, true);
  ev.setUint16(10, centrals.length, true);
  ev.setUint32(12, size, true);
  ev.setUint32(16, offset, true);
  const all = [...parts, ...centrals, end];
  const out = new Uint8Array(all.reduce((n, a) => n + a.length, 0));
  let at = 0;
  for (const a of all) {
    out.set(a, at);
    at += a.length;
  }
  return out;
}

describe("reading the sources", () => {
  test("parseCsv handles quotes, doubled quotes, line breaks, CRLF and a BOM", () => {
    const text = '﻿name,note\r\n"Opus, 5.5","said ""hi""\nthere"\r\n\r\nSol,plain\n';
    expect(parseCsv(text)).toEqual([
      { name: "Opus, 5.5", note: 'said "hi"\nthere' },
      { name: "Sol", note: "plain" },
    ]);
    expect(parseCsv("")).toEqual([]);
  });

  test("readZipEntries returns the wanted files by base name", () => {
    const zip = zipOf({ "README.md": "license", "data/gpqa_diamond.csv": "a,b\n1,2" });
    const entries = readZipEntries(zip, new Set(["gpqa_diamond.csv"]));
    expect([...entries]).toEqual([["gpqa_diamond.csv", "a,b\n1,2"]]);
    expect(() => readZipEntries(new TextEncoder().encode("not a zip at all, honestly"), new Set())).toThrow(
      "Not a ZIP archive",
    );
  });

  test("epochEffort reads the setting from a model version", () => {
    expect(epochEffort("claude-opus-5-5_max")).toEqual({ effort: "max" });
    expect(epochEffort("gemini-4-hydrogen_xhigh")).toEqual({ effort: "xhigh" });
    expect(epochEffort("claude-opus-5")).toEqual({ effort: null });
    expect(epochEffort("gpt-6-2-astra_unknown")).toEqual({ effort: null });
    expect(epochEffort("gpt-6-2-astra-fallback_high")).toBeNull();
    expect(epochEffort("gpt-6-2-astra_pro")).toBeNull();
  });
});

describe("fetching the sources", () => {
  const SUBMISSION = "https://raw.githubusercontent.com/run.json";
  const MODELS_DEV = "https://models.dev/api.json";
  const CATALOG = "https://models.dev/catalog.json";
  const HOUR = Date.parse("2026-12-30T12:00:00Z");
  const busy = (status: number, retryAfter?: string) => () =>
    new Response("busy", { status, headers: retryAfter ? { "Retry-After": retryAfter } : {} });
  const dropped = () => {
    throw Object.assign(new Error("The socket connection was closed unexpectedly."), { code: "ECONNRESET" });
  };

  /**
   * Every source, on a clock that only waiting moves. `trouble` holds what an
   * address answers first, by a part of its URL; the last answer repeats if
   * `down` names that part.
   */
  function sources(trouble: Record<string, (() => Response | Promise<Response>)[]> = {}, down = "") {
    let now = HOUR;
    const waits: number[] = [];
    const asked: string[] = [];
    const healthy = (url: string) => {
      const { hostname } = new URL(url);
      if (hostname === "api.github.com") return Response.json([{ name: "run.json", download_url: SUBMISSION }]);
      if (url === SUBMISSION) return new Response("a run");
      if (hostname === "epoch.ai") return new Response(zipOf({ "model_metadata.csv": "a,b\n1,2" }) as BodyInit);
      return Response.json({ from: hostname });
    };
    const net: Net = {
      now: () => now,
      sleep: async (ms) => {
        waits.push(ms);
        now += ms;
      },
      fetch: async (url) => {
        asked.push(url);
        const part = Object.keys(trouble).find((key) => url.includes(key));
        const answers = part === undefined ? [] : trouble[part]!;
        return ((part === down ? answers[0] : answers.shift()) ?? (() => healthy(url)))();
      },
    };
    const tries = (part: string) => asked.filter((url) => url.includes(part)).length;
    return { net, waits, tries, elapsed: () => now - HOUR };
  }

  /** Runs with the log quiet, and returns what it said. */
  async function logged(run: () => Promise<unknown>): Promise<string[]> {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      await run();
      return warn.mock.calls.map(([line]) => String(line));
    } finally {
      warn.mockRestore();
    }
  }

  test("a source that recovers gives the same data as one that never failed", async () => {
    const healthy = await fetchInputs(sources().net);
    expect(healthy.tb).toEqual([{ name: "run.json", text: "a run" }]);
    expect(healthy.modelsDev).toEqual({ from: "models.dev" });
    expect(healthy.modelsCatalog).toEqual({ from: "models.dev" });
    const { net, waits, tries } = sources({
      "run.json": [busy(429)],
      "epoch.ai": [dropped, busy(500), busy(502), busy(504)],
      litellm: [busy(503), dropped],
      [MODELS_DEV]: [busy(408)],
    });
    const log = await logged(async () => expect(await fetchInputs(net)).toEqual(healthy));
    expect(["run.json", "epoch.ai", "litellm", MODELS_DEV, CATALOG, "openrouter.ai"].map(tries)).toEqual([2, 5, 3, 2, 1, 1]);
    expect(waits.toSorted((a, b) => a - b)).toEqual([4000, 4000, 4000, 4000, 8000, 8000, 16_000, 32_000]);
    expect(log[0]).toBe(`! ${SUBMISSION}: HTTP 429. Trying again in 4 s.`);
    expect(log).toHaveLength(8);
  });

  test("Retry-After sets the wait, in seconds or as a date", async () => {
    const date = new Date(HOUR + 75_000).toUTCString();
    const { net, waits } = sources({ "run.json": [busy(429, "30"), busy(403, date), busy(503, "1")] });
    await logged(() => fetchInputs(net));
    // The last one asks for less than the usual wait.
    expect(waits).toEqual([30_000, 45_000, 16_000]);
    const unreadable = sources({ "run.json": [busy(503, "soon")] });
    await logged(() => fetchInputs(unreadable.net));
    expect(unreadable.waits).toEqual([4000]);
  });

  test("a source that stays down fails the refresh and leaves the data as it was", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "aicharts-refresh-"));
    try {
      const file = path.join(dir, "releases.json");
      const published = JSON.stringify(dataset);
      writeFileSync(file, published);
      for (const [url, answer, problem] of [[MODELS_DEV, busy(503), "HTTP 503"], [MODELS_DEV, dropped, "The socket connection was closed unexpectedly."], [CATALOG, busy(503), "HTTP 503"]] as const) {
        const { net, tries, elapsed } = sources({ [url]: [answer] }, url);
        await logged(async () => {
          await expect(refresh([], file, net)).rejects.toThrow(`${url}: ${problem} (5 tries)`);
        });
        expect(tries(url)).toBe(5);
        expect(elapsed()).toBe(60_000);
        expect(readFileSync(file, "utf8")).toBe(published);
        expect(readdirSync(dir)).toEqual(["releases.json"]);
      }
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  test("all of the waiting ends within two minutes", async () => {
    const hour = sources({ "run.json": [busy(429, "3600")] }, "run.json");
    await expect(fetchInputs(hour.net)).rejects.toThrow(`${SUBMISSION}: HTTP 429, Retry-After 3600 (1 try)`);
    expect(hour.waits).toEqual([]);

    // The limit covers the run, not each file.
    const slow = sources({ "run.json": [busy(429, "50")], [MODELS_DEV]: [busy(429, "50"), busy(429, "50")] });
    await logged(async () => {
      await expect(fetchInputs(slow.net)).rejects.toThrow("models.dev/api.json: HTTP 429, Retry-After 50 (2 tries)");
    });
    expect(slow.elapsed()).toBe(100_000);
  });

  test("a source that never answers is cut off", async () => {
    const { net } = sources();
    let now = HOUR;
    const silent: Net = {
      ...net,
      now: () => now,
      fetch: (url, init) => {
        if (url !== MODELS_DEV) return net.fetch(url, init);
        return new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason)));
      },
    };
    // The first request leaves 50 ms of the two minutes.
    const late: Net = { ...silent, fetch: (url, init) => ((now = HOUR + 119_950), silent.fetch(url, init)) };
    await expect(fetchInputs(late)).rejects.toThrow(`${MODELS_DEV}: The operation timed out. (1 try)`);
  }, 5000);

  test("a rate limit, a timeout or any server error is tried again", async () => {
    // Cloudflare, in front of three of the sources, answers 520 to 530.
    for (const status of [408, 425, 429, 500, 502, 503, 504, 520, 522, 524, 529, 530]) {
      const { net, tries } = sources({ [MODELS_DEV]: [busy(status)] });
      const log = await logged(() => fetchInputs(net));
      expect(log).toEqual([`! ${MODELS_DEV}: HTTP ${status}. Trying again in 4 s.`]);
      expect(tries(MODELS_DEV)).toBe(2);
    }
  });

  test("an answer that waiting won't change is final", async () => {
    for (const status of [400, 401, 403, 404, 410]) {
      const { net, waits } = sources({ "run.json": [busy(status)] });
      await expect(fetchInputs(net)).rejects.toThrow(`${SUBMISSION}: HTTP ${status} (1 try)`);
      expect(waits).toEqual([]);
    }
  });

  test("a download cut off part way starts again", async () => {
    let requests = 0;
    const server = createServer((socket) => {
      socket.on("error", () => {});
      socket.once("data", () => {
        const body = '{"from":"a real connection"}';
        const head = `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n`;
        if (++requests > 1) socket.end(head + body);
        else socket.write(head + body.slice(0, 9), () => setTimeout(() => socket.destroy(), 20));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const { port } = server.address() as { port: number };
      const { net, waits } = sources();
      const real: Net = {
        ...net,
        fetch: (url, init) => (url === MODELS_DEV ? fetch(`http://127.0.0.1:${port}/`, init) : net.fetch(url, init)),
      };
      await logged(async () => expect((await fetchInputs(real)).modelsDev).toEqual({ from: "a real connection" }));
      expect(requests).toBe(2);
      expect(waits).toEqual([4000]);
    } finally {
      server.close();
    }
  }, 5000);
});

describe("choosing one Terminal-Bench run per model", () => {
  test("prefers the newest dataset version, then the lab's own agent", () => {
    const runs = pickTerminalBenchRuns([
      tbFile("2027-03-05-gpt-9-1-sol-high-codex.json", { model: "openai/gpt-9.1-sol", label: "GPT-9.1 Sol", agent: "Codex", accuracy: 70 }),
      tbFile("2027-03-01-4-1-0-gpt-9-1-sol-high-codex.json", {
        leaderboard: "4-1-0",
        model: "openai/gpt-9.1-sol",
        label: "GPT-9.1 Sol",
        agent: "Codex",
        accuracy: 61.52,
      }),
      tbFile("2027-03-02-4-1-0-claude-opus-9-max-claude-code.json", {
        leaderboard: "4-1-0",
        model: "anthropic/claude-opus-9",
        label: "Opus 9",
        org: "Anthropic",
        agent: "Claude Code",
        accuracy: 60,
      }),
      tbFile("2027-03-09-4-1-0-claude-opus-9-max-mini-swe-agent.json", {
        leaderboard: "4-1-0",
        model: "anthropic/claude-opus-9",
        label: "Opus 9",
        org: "Anthropic",
        agent: "mini-SWE-agent",
        accuracy: 65,
      }),
      tbFile("2027-03-03-4-1-0-grok-9-xai.json", { leaderboard: "4-1-0", model: "xai/grok-9", label: "Grok 9", org: "xAI", agent: "Grok Build", accuracy: 50 }),
      { name: "broken.json", text: "{" },
    ]);
    expect([...runs.keys()].sort()).toEqual(["claude-opus-9", "gpt-9-1-sol", "grok-9"]);
    const sol = runs.get("gpt-9-1-sol")!;
    expect(sol.run).toMatchObject({
      version: "4.1",
      agent: "Codex",
      accuracy: 61.52,
      trials: 330,
      successes: 203,
      costPerTaskUsd: 1.0581,
      tokensPerTask: { total: 1_515_152, output: 48_561 },
      minutesPerTask: 20.2,
      sourceUrl:
        "https://github.com/harbor-framework/terminal-bench/blob/main/leaderboard/submissions/2027-03-01-4-1-0-gpt-9-1-sol-high-codex.json",
    });
    const opus = runs.get("claude-opus-9")!;
    expect(opus.name).toBe("Claude Opus 9");
    expect(opus.run.agent).toBe("Claude Code");
  });

  test("a regrade keeps the minutes of the run it regraded", () => {
    const spec = { model: "openai/gpt-9-terra", label: "GPT-9 Terra", agent: "Codex", accuracy: 50, cost: 800, output: 30_000_000 };
    const runs = pickTerminalBenchRuns([
      tbFile("2027-02-01-gpt-9-terra-high-codex.json", { ...spec, duration: 1800 }),
      tbFile("2027-02-10-4-1-0-gpt-9-terra-high-codex-regrade.json", {
        ...spec,
        leaderboard: "4-1-0",
        accuracy: 51.5,
        duration: 30,
      }),
    ]);
    const terra = runs.get("gpt-9-terra")!;
    expect(terra.run.version).toBe("4.1");
    expect(terra.run.accuracy).toBe(51.5);
    expect(terra.run.minutesPerTask).toBe(30);
  });
});

describe("building releases", () => {
  test("familyKey and supersessionDates follow each lab's model lines", () => {
    expect(familyKey("gpt-6-2-sol")).toBe("gpt-sol");
    expect(familyKey("gemini-3-5-flash-lite")).toBe("gemini-flash-lite");
    expect(slugify("GPT-6.2 Sol")).toBe("gpt-6-2-sol");
    const releases = [
      { slug: "gpt-9-sol", provider: "openai" as const, releaseDate: "2027-01-10" },
      { slug: "gpt-9-1-sol", provider: "openai" as const, releaseDate: "2027-03-01" },
      { slug: "gemini-9-flash", provider: "google" as const, releaseDate: "2027-01-05" },
      { slug: "gemini-9-1-flash", provider: "google" as const, releaseDate: "2027-02-20" },
      { slug: "gemini-9-flash-lite", provider: "google" as const, releaseDate: "2027-01-05" },
    ];
    const dates = supersessionDates(releases, { "gemini-9-flash-lite": { supersededOn: "2027-02-02" } });
    expect(Object.fromEntries(dates)).toEqual({
      "gpt-9-sol": "2027-03-01",
      "gpt-9-1-sol": null,
      "gemini-9-flash": "2027-02-20",
      "gemini-9-1-flash": null,
      "gemini-9-flash-lite": "2027-02-02",
    });
  });

  test("buildDataset joins Terminal-Bench, Epoch AI and LiteLLM by model", () => {
    const header = "Model version,Best score (across scorers),mean_score,stderr,Started at";
    const epoch = new Map([
      [
        "model_metadata.csv",
        "model_version,organization,model_group,date\ngpt-9.1-sol_high,OpenAI,GPT-9.1 Sol,2027-03-01\ngpt-9-sol_high,OpenAI,GPT-9 Sol,2027-01-10\ngpt-9-sol-fallback_high,OpenAI,GPT-9 Sol,2027-01-10",
      ],
      [
        "gpqa_diamond.csv",
        `${header}\ngpt-9.1-sol_high,0.85,0.84,0.02,2027-03-02T10:00:00Z\ngpt-9-sol_high,,0.8,0.02,2027-01-12T10:00:00Z\ngpt-9-sol-fallback_high,0.99,0.99,0.01,2027-01-13T10:00:00Z`,
      ],
      ["mirrorcode.csv", header],
      ["frontiermath_tiers_1_3_v2.csv", header],
    ]);
    const ds = buildDataset(
      {
        tb: [
          tbFile("2027-03-01-4-1-0-gpt-9-1-sol-high-codex.json", {
            leaderboard: "4-1-0",
            model: "openai/gpt-9.1-sol",
            label: "GPT-9.1 Sol",
            agent: "Codex",
            accuracy: 61.52,
          }),
          tbFile("2027-01-10-gpt-9-sol-high-codex.json", {
            model: "openai/gpt-9-sol",
            label: "GPT-9 Sol",
            agent: "Codex",
            accuracy: 52,
            date: "2027-01-10",
          }),
        ],
        epoch,
        prices: { "gpt-9.1-sol": { input_cost_per_token: 2e-6, output_cost_per_token: 1e-5, max_input_tokens: 922_000 } },
      },
      "2027-03-05",
      null,
    );
    const mine = ds.releases.filter((r) => r.slug.startsWith("gpt-9"));
    expect(mine.map((r) => [r.slug, r.name, r.releaseDate, r.supersededOn, r.deprecated])).toEqual([
      ["gpt-9-1-sol", "GPT-9.1 Sol", "2027-03-01", null, false],
      ["gpt-9-sol", "GPT-9 Sol", "2027-01-10", "2027-03-01", true],
    ]);
    const [sol91, sol] = mine as [ReleaseDataset["releases"][number], ReleaseDataset["releases"][number]];
    expect(sol91.pricing).toEqual({ ...PRICING, cachedInputPer1M: null, maxInputTokens: 922_000 });
    expect(sol91.terminalBench?.accuracy).toBe(61.52);
    expect(sol91.epoch).toEqual([
      { benchmark: "gpqaDiamond", effort: "high", score: 85, stderr: 2, runOn: "2027-03-02" },
    ]);
    // The mean stands in for a missing best score; the fallback rerun is left out.
    expect(sol.epoch.map((s) => s.score)).toEqual([80]);
    expect(sol.pricing).toBeNull();
    expect(ds.sources.map((s) => s.id)).toEqual(["terminal-bench", "epoch-ai", "litellm"]);
  });
});

describe("refresh invariants", () => {
  test("the published dataset validates", () => {
    expect(() => validateDataset(dataset)).not.toThrow();
    const broken = {
      ...dataset,
      releases: [{ ...dataset.releases[0]!, deprecated: true }, ...dataset.releases.slice(1)],
    };
    expect(() => validateDataset(broken)).toThrow("deprecated and supersededOn disagree");
    const reserved = { ...dataset, releases: [{ ...dataset.releases[0]!, slug: "local" }, ...dataset.releases.slice(1)] };
    expect(() => validateDataset(reserved)).toThrow("Bad slug");
  });

  test("hasDatasetChanges ignores timestamp-only differences", () => {
    const sameContent: ReleaseDataset = {
      ...dataset,
      updatedAt: "2026-12-31T23:59:59Z",
      snapshotDate: "2026-12-31",
    };
    expect(hasDatasetChanges(dataset, sameContent)).toBe(false);
    expect(hasDatasetChanges(null, dataset)).toBe(true);
  });

  test("hasDatasetChanges detects a regraded score and a changed source", () => {
    const index = dataset.releases.findIndex((r) => r.terminalBench);
    const target = dataset.releases[index]!;
    const regraded: ReleaseDataset = {
      ...dataset,
      releases: dataset.releases.map((r, i) =>
        i === index ? { ...target, terminalBench: { ...target.terminalBench!, accuracy: target.terminalBench!.accuracy + 0.5 } } : r,
      ),
    };
    expect(() => validateDataset(regraded)).toThrow("Inconsistent trials");
    expect(hasDatasetChanges(dataset, regraded)).toBe(true);
    const relicensed: ReleaseDataset = {
      ...dataset,
      sources: dataset.sources.map((s, i) => (i === 0 ? { ...s, license: "Other" } : s)),
    };
    expect(hasDatasetChanges(dataset, relicensed)).toBe(true);
  });

  describe("change dates", () => {
    const today = "2026-12-29";
    const kept = { modifiedOn: "2026-12-20", pageModifiedOn: "2026-12-18" };
    const recordOnly = { ...kept, modifiedOn: today };
    const both = { modifiedOn: today, pageModifiedOn: today };
    // The refresh builds each record afresh, without either date.
    const { modifiedOn: _, pageModifiedOn: __, comparisonModifiedOn: ___, editorTurnModifiedOn: ____, ...built } = dataset.releases.find(
      (r) => r.terminalBench && r.pricing && r.epoch.length > 0 && r.gameBench?.length && r.cursorBench?.length,
    )!;
    const cursorBench = built.cursorBench!.map((row) => ({ ...row, score: row.score + 1 }));

    test("a check that finds the same facts keeps both", () => {
      const prior = { ...built, ...kept };
      expect(changeDates(built, prior, today)).toEqual(kept);
      const rechecked = { ...built, terminalBench: { ...built.terminalBench!, reviewedOn: today } };
      expect(changeDates(rechecked, prior, today)).toEqual(kept);
      const reversed = <T extends object>(value: T) => Object.fromEntries(Object.entries(value).reverse()) as T;
      const reordered = reversed({ ...built, pricing: reversed(built.pricing!) });
      expect(changeDates(reordered, prior, today)).toEqual(kept);

      expect(changeDates(built, { ...built, modifiedOn: kept.modifiedOn }, today)).toEqual({
        modifiedOn: kept.modifiedOn,
        pageModifiedOn: kept.modifiedOn,
      });
      expect(changeDates(built, undefined, today)).toEqual(both);
    });

    test("a cached rate keeps the earlier comparison date until a shared fact changes", () => {
      const prior = { ...built, ...kept };
      const next = { ...built, pricing: { ...built.pricing!, cachedInputPer1M: 0.123456 } };
      const afterCache = { ...both, comparisonModifiedOn: kept.pageModifiedOn, editorTurnModifiedOn: today };
      expect(changeDates(next, prior, today)).toEqual(afterCache);
      const replay = { ...next, ...afterCache };
      expect(changeDates(next, replay, "2026-12-30")).toEqual(afterCache);
      expect(changeDates({ ...next, cursorBench }, replay, "2026-12-30")).toEqual({
        ...afterCache, modifiedOn: "2026-12-30", pageModifiedOn: "2026-12-30",
      });
      expect(changeDates({ ...next, pricing: { ...next.pricing, cachedInputPer1M: null } }, replay, today)).toEqual(afterCache);
      expect(changeDates({ ...next, pricing: { ...next.pricing, outputPer1M: 123 } }, replay, "2026-12-30"))
        .toEqual({ modifiedOn: "2026-12-30", pageModifiedOn: "2026-12-30" });
    });

    const settingsOnly = { ...both, comparisonModifiedOn: kept.pageModifiedOn };
    test("adding and removing measured settings changes the model page, leaving pair dates alone", () => {
      const prior = { ...built, ...kept };
      for (const next of [
        { ...built, gameBench: built.gameBench!.slice(1) },
        { ...built, gameBench: undefined },
        { ...built, cursorBench },
      ]) {
        expect(changeDates(next, prior, today)).toEqual(settingsOnly);
      }
      for (const next of [
        { ...built, pricing: { ...built.pricing!, inputPer1M: built.pricing!.inputPer1M + 1 } },
        { ...built, epoch: built.epoch.slice(1) },
        { ...built, terminalBench: null },
        { ...built, deprecated: !built.deprecated },
      ]) {
        expect(changeDates(next, prior, today)).toEqual(both);
      }
    });

    test("a GameBench 2 result moves the page date when the table or lead changes", () => {
      const row = built.gameBench![0]!;
      const low = { ...row, effort: "low" as const, score: 41.52, costPerProgramUsd: 0.1234 };
      const high = { ...row, effort: "high" as const, score: 68.5091, costPerProgramUsd: 0.6037 };
      const led = { ...built, terminalBench: null, epoch: [], gameBench: [low, high] };
      const prior = { ...led, ...kept };
      expect(changeDates(led, prior, today)).toEqual(kept);
      expect(changeDates({ ...led, gameBench: [low, { ...high, score: 68.5077, costPerProgramUsd: 0.6041 }] },
        prior, today)).toEqual(recordOnly);
      for (const next of [
        { ...led, cursorBench },
        { ...led, gameBench: [{ ...low, score: 60, costPerProgramUsd: 9 }, high] },
        { ...led, gameBench: [high] },
        { ...led, gameBench: [low, { ...high, score: 68.56 }] },
        { ...led, gameBench: [low, { ...high, costPerProgramUsd: 0.61 }] },
        { ...led, gameBench: [low, { ...high, effort: "max" as const }] },
        { ...led, gameBench: [{ ...low, score: 70 }, high] },
        { ...led, gameBench: undefined },
      ]) {
        expect(changeDates(next, prior, today)).toEqual(settingsOnly);
      }
      expect(changeDates({ ...led, epoch: built.epoch }, prior, today)).toEqual(both);
    });
  });

  test("publication requires both change dates in order", () => {
    const withDates = (dates: Partial<ModelRelease>): ReleaseDataset => ({
      ...dataset,
      releases: dataset.releases.map((r, i) => (i === 0 ? { ...r, ...dates } : r)),
    });
    expect(() => validatePublication(dataset)).not.toThrow();
    for (const dates of [
      { pageModifiedOn: undefined },
      { pageModifiedOn: "December 29" },
      { comparisonModifiedOn: "2098-01-02" },
      { comparisonModifiedOn: "invalid" },
      { editorTurnModifiedOn: "2098-01-02" },
      { editorTurnModifiedOn: "2020-01-01" },
      { modifiedOn: "2026-12-20", pageModifiedOn: "2026-12-21" },
      { modifiedOn: "2099-01-01" },
    ]) {
      expect(() => validatePublication(withDates(dates))).toThrow("Bad change date");
    }
  });

  test("ingests open-weight labs, OpenRouter/models.dev pricing, and catches dropped models in exhaustiveness checks", () => {
    const openRouter = readOpenRouter({
      data: [
        {
          id: "deepseek/deepseek-v4.1-flash-1214",
          name: "DeepSeek V4.1 Flash 1214",
          created: Date.parse("2026-12-14T00:00:00Z") / 1000,
          context_length: 131_072,
          is_open_weight: true,
          architecture: { output_modalities: ["text"] },
          pricing: { prompt: "0.00000002", completion: "0.0000001" },
        },
        {
          id: "moonshotai/kimi-k9-unscored",
          name: "Kimi K9 Unscored",
          created: Date.parse("2026-12-20T00:00:00Z") / 1000,
          context_length: 262_144,
          is_open_weight: true,
          architecture: { output_modalities: ["text"] },
          pricing: { prompt: "0.000001", completion: "0.000003" },
        },
      ],
    });
    const modelsDev = readModelsDev({
      zai: {
        models: {
          "glm-5.4": {
            name: "GLM-5.4",
            release_date: "2026-11-23",
            open_weights: true,
            modalities: { output: ["text"] },
            cost: { input: 1.4, output: 4.4, cache_read: 0.2 },
            limit: { context: 200_000 },
          },
        },
      },
    });
    const flash = { provider: "deepseek", slug: "deepseek-v4-1-flash-1214", name: "DeepSeek V4.1 Flash 1214" } as const;
    expect(readPricing(flash, { prices: {}, openRouter, modelsDev })).toEqual({
      ...PRICING,
      inputPer1M: 0.02,
      outputPer1M: 0.1,
      cachedInputPer1M: null,
      maxInputTokens: 131_072,
      source: "openrouter",
    });
    const glm = { provider: "zai", slug: "glm-5-4", name: "GLM-5.4" } as const;
    expect(readPricing(glm, { prices: {}, openRouter, modelsDev })).toEqual({
      ...PRICING,
      inputPer1M: 1.4,
      outputPer1M: 4.4,
      cachedInputPer1M: 0.2,
      maxInputTokens: 200_000,
      source: "models-dev",
    });
    expect(slugify("Qwen 3.8 Max")).toBe("qwen3-8-max");
    expect(familyKey("qwen4-max")).toBe("qwen-max");

    const header = "Model version,Best score (across scorers),mean_score,stderr,Started at";
    const raw = {
      tb: [
        {
          name: "2026-12-16-4-1-0-openrouter-deepseek-deepseek-v4-1-flash-1214-max-claude-code.json",
          text: JSON.stringify({
            leaderboard: "4-1-0",
            source_filter: { agent: "claude-code", agent_version: "2.0.0", model_name: null, reasoning_effort: "max" },
            metadata: {
              agent_display: { label: "Claude Code", url: "https://example.com" },
              model_display: { label: "DeepSeek V4.1 Flash 1214", url: "https://deepseek.com" },
              model_org: { label: "DeepSeek" },
              date: "2026-12-14",
              reasoning_effort: "max",
            },
            metrics: {
              accuracy: 56.97,
              accuracy_ci95_half_width: 2.5,
              n_trials: 330,
              successes: 188,
              output_tokens: 1_000_000,
              total_tokens: 10_000_000,
              total_cost_usd: 33,
              avg_trial_duration_sec: 300,
            },
          }),
        },
      ],
      epoch: new Map([
        ["model_metadata.csv", "model_version,organization,model_group,date\nglm-5.4_high,Z.ai (Zhipu AI),GLM-5.4,2026-11-23"],
        ["gpqa_diamond.csv", `${header}\nglm-5.4_high,0.81,0.8,0.02,2026-11-25T00:00:00Z`],
        ["mirrorcode.csv", header],
        ["frontiermath_tiers_1_3_v2.csv", header],
      ]),
      prices: {},
      openRouter: {
        data: [
          {
            id: "deepseek/deepseek-v4.1-flash-1214",
            name: "DeepSeek V4.1 Flash 1214",
            created: Date.parse("2026-12-14T00:00:00Z") / 1000,
            context_length: 131_072,
            is_open_weight: true,
            architecture: { output_modalities: ["text"] },
            pricing: { prompt: "0.00000002", completion: "0.0000001" },
          },
          {
            id: "moonshotai/kimi-k9-unscored",
            name: "Kimi K9 Unscored",
            created: Date.parse("2026-12-20T00:00:00Z") / 1000,
            context_length: 262_144,
            is_open_weight: true,
            architecture: { output_modalities: ["text"] },
            pricing: { prompt: "0.000001", completion: "0.000003" },
          },
        ],
      },
      modelsDev: {
        zai: {
          models: {
            "glm-5.4": {
              name: "GLM-5.4",
              release_date: "2026-11-23",
              open_weights: true,
              modalities: { output: ["text"] },
              cost: { input: 1.4, output: 4.4 },
              limit: { context: 200_000 },
            },
          },
        },
      },
    };
    const built = buildDataset(raw, "2026-12-23", null);
    const report = checkExhaustiveness(raw, built);
    expect(report.droppedTerminalBench).toEqual([]);
    expect(report.droppedEpoch).toEqual([]);
    expect(report.unbenchmarkedCatalog).toContain("moonshot:kimi-k9-unscored (2026-12-20)");
    const dropped = checkExhaustiveness(raw, {
      ...built,
      releases: built.releases.filter((r) => r.slug !== "deepseek-v4-1-flash-1214"),
    });
    expect(dropped.droppedTerminalBench).toEqual(["deepseek-v4-1-flash-1214"]);
  });
});
