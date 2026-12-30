import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import ComparePage from "@/app/(catalog)/compare/[pair]/page";
import ModelPage from "@/app/(catalog)/models/[slug]/page";
import ModelsPage from "@/app/(catalog)/models/page";
import HomePage from "@/app/page";
import {
  buildDataset,
  checkExhaustiveness,
  hasDatasetChanges,
  readModelsDev,
  readOpenRouter,
  readPricing,
  validateDataset,
  validatePublication,
} from "../scripts/refresh-data";
import { catalog, buildCatalog } from "./catalog";
import { modelCopy, pairCopy } from "./copy";
import { formatPrice } from "./format";
import { priceBasis, priceCitation, priceOrigins, priceTerms } from "./pricing";
import { PRICING, release } from "./test-fixtures";
import type { ModelPricing, ModelRelease, ProviderId, ReleaseDataset } from "./types";

const { dataset } = catalog;

/** A LiteLLM entry, which has dollars per token. */
const lite = (input: number, output: number, cached: number | null = null, more: object = {}) => ({
  input_cost_per_token: input / 1e6,
  output_cost_per_token: output / 1e6,
  ...(cached !== null && { cache_read_input_token_cost: cached / 1e6 }),
  ...more,
});

/** One models.dev section, from [id, name, release date, input, output, cached]. */
const section = (...models: [string, string, string, number, number, number?][]) => ({
  models: Object.fromEntries(
    models.map(([id, name, release_date, input, output, cache_read]) => [
      id,
      {
        name,
        release_date,
        open_weights: true,
        modalities: { output: ["text"] },
        cost: { input, output, cache_read },
        limit: { context: 1_000_000 },
      },
    ]),
  ),
});

/** OpenRouter's catalog, whose price is that of the host it lists first. */
const hosts = (...models: [string, number, number][]) =>
  readOpenRouter({
    data: models.map(([id, input, output]) => ({
      id,
      name: id,
      created: Date.parse("2026-12-14T00:00:00Z") / 1000,
      context_length: 131_072,
      architecture: { output_modalities: ["text"] },
      pricing: { prompt: String(input / 1e6), completion: String(output / 1e6) },
    })),
  });

const model = (provider: ProviderId, slug: string, name: string) => ({ provider, slug, name });

/** The published data with some records changed, written and last checked on the day of its snapshot. */
const withReleases = (edits: Readonly<Record<string, Partial<ModelRelease>>>): ReleaseDataset => ({
  ...dataset,
  updatedAt: `${dataset.snapshotDate}T00:00:00Z`,
  checkedAt: `${dataset.snapshotDate}T00:00:00Z`,
  releases: dataset.releases.map((r) => ({ ...r, ...edits[r.slug] })),
});

/** Data last checked on December 29, with one model at this price. */
const published = ({ provider, slug, name }: ReturnType<typeof model>, pricing: ModelPricing): ReleaseDataset => ({
  ...dataset,
  checkedAt: "2026-12-29T23:23:00Z",
  releases: [release(slug, name, provider, "2026-12-14", null, null, { pricing })],
});

describe("reading a price", () => {
  test("LiteLLM's entry counts only under the lab's own prefix", () => {
    const prices = {
      "claude-opus-9-5": lite(4, 20, 0.2, { max_input_tokens: 1_000_000 }),
      "gpt-9.1-sol": lite(2, 10),
      "gpt-9.1-luna": lite(1, 5, 0),
      "gemini/gemini-9-carbon": lite(2, 10, null, { max_input_tokens: 1_048_576 }),
      "dashscope/qwen9.8-max": lite(2, 6),
      // Other sellers of the same models.
      "gemini-9-carbon": lite(3, 12),
      "glm-9": lite(0.1, 0.2),
      "openrouter/z-ai/glm-9": lite(0.1, 0.2),
    };
    expect(readPricing(model("anthropic", "claude-opus-9-5", "Claude Opus 9.5"), { prices })).toEqual({
      inputPer1M: 4,
      outputPer1M: 20,
      cachedInputPer1M: 0.2,
      maxInputTokens: 1_000_000,
      peak: null,
      source: "litellm",
      sourceUrl: null,
      asOf: null,
    });
    expect(readPricing(model("openai", "gpt-9-1-sol", "GPT-9.1 Sol"), { prices })).toMatchObject({
      inputPer1M: 2,
      cachedInputPer1M: null,
      maxInputTokens: null,
    });
    // Zero means that no price is known.
    expect(readPricing(model("openai", "gpt-9-1-luna", "GPT-9.1 Luna"), { prices })?.cachedInputPer1M).toBeNull();
    expect(readPricing(model("google", "gemini-9-carbon", "Gemini 9 Carbon"), { prices })?.inputPer1M).toBe(2);
    expect(readPricing(model("qwen", "qwen9-8-max", "Qwen 9.8 Max"), { prices })?.outputPer1M).toBe(6);
    expect(readPricing(model("google", "gemini-9-neon", "Gemini 9 Neon"), { prices })).toBeNull();
    expect(readPricing(model("zai", "glm-9", "GLM-9"), { prices })).toBeNull();
  });

  test("a price by input length starts at the first tier", () => {
    const prices = {
      "dashscope/qwen9-flash": {
        max_input_tokens: 991_808,
        tiered_pricing: [
          lite(0.1, 0.4, 0.02, { range: [32_000, 256_000] }),
          lite(0.03, 0.13, 0.006, { range: [0, 32_000] }),
        ],
      },
    };
    expect(readPricing(model("qwen", "qwen9-flash", "Qwen9-Flash"), { prices })).toMatchObject({
      inputPer1M: 0.03,
      outputPer1M: 0.13,
      cachedInputPer1M: 0.006,
      maxInputTokens: 991_808,
      peak: null,
    });
  });

  test("the lab's own price wins over a host that charges something else", () => {
    const modelsDev = readModelsDev({ zai: section(["glm-9-flashx", "GLM-9-FlashX", "2026-12-01", 0.37, 1.25, 0.075]) });
    const flashX = model("zai", "glm-9-flashx", "GLM-9-FlashX");
    for (const [input, output] of [[0.2, 0.9], [0.9, 4]] as const) {
      const openRouter = hosts(["z-ai/glm-9-flashx", input, output]);
      expect(readPricing(flashX, { prices: {}, modelsDev, openRouter })).toEqual({
        inputPer1M: 0.37,
        outputPer1M: 1.25,
        cachedInputPer1M: 0.075,
        maxInputTokens: 1_000_000,
        peak: null,
        source: "models-dev",
        sourceUrl: null,
        asOf: null,
      });
      // With no lab price anywhere, the host's is marked as such.
      expect(readPricing(flashX, { prices: {}, openRouter })).toMatchObject({
        inputPer1M: input,
        outputPer1M: output,
        source: "openrouter",
      });
    }
  });

  test("models.dev sections in another currency or region give facts but no prices", () => {
    const modelsDev = readModelsDev({
      alibaba: section(["qwen9-max", "Qwen9 Max", "2026-12-02", 1.413, 4.24, 0.071]),
      zhipuai: section(["glm-9", "GLM-9", "2026-12-01", 0.2988, 1.0458, 0.0852]),
      zai: section(["glm-9", "GLM-9", "2026-12-03", 0.37, 1.25, 0.075]),
    });
    expect(modelsDev.get("qwen:qwen9-max")).toMatchObject({ releaseDate: "2026-12-02", openWeight: true, pricing: null });
    expect(readPricing(model("qwen", "qwen9-max", "Qwen9 Max"), { prices: {}, modelsDev })).toBeNull();
    // The section with yuan prices comes first in the file.
    expect(readPricing(model("zai", "glm-9", "GLM-9"), { prices: {}, modelsDev })?.inputPer1M).toBe(0.37);
    expect(modelsDev.get("zai:glm-9")?.releaseDate).toBe("2026-12-01");
  });

  describe("a build behind an id that the lab moves", () => {
    const modelsDev = readModelsDev({
      deepseek: section(
        ["deepseek-flash", "DeepSeek V9.1 Flash 1214", "2026-12-14", 0.15, 0.6, 0.003],
        ["deepseek-v9-pro", "DeepSeek V9 Pro", "2026-08-13", 0.66, 1.98, 0.022],
      ),
    });
    const openRouter = hosts(["deepseek/deepseek-v9.1-flash-1214", 0.09, 0.36], ["deepseek/deepseek-v9-pro-0813", 1.32, 3.96]);
    const flash = model("deepseek", "deepseek-v9-1-flash-1214", "DeepSeek V9.1 Flash 1214");
    const pro = model("deepseek", "deepseek-v9-pro-0813", "DeepSeek V9 Pro 0813");

    test("is found by its name or its date, with the off-peak price first", () => {
      const prices = {
        "deepseek/deepseek-flash": lite(0.3, 1.2, 0.006, { max_input_tokens: 1_000_000, off_peak_pricing: lite(0.15, 0.6, 0.003) }),
        "deepseek/deepseek-v9-pro": lite(1.32, 3.96, 0.044, { max_input_tokens: 1_000_000, off_peak_pricing: lite(0.66, 1.98, 0.022) }),
      };
      expect(readPricing(flash, { prices, modelsDev, openRouter })).toEqual({
        inputPer1M: 0.15,
        outputPer1M: 0.6,
        cachedInputPer1M: 0.003,
        maxInputTokens: 1_000_000,
        peak: { inputPer1M: 0.3, outputPer1M: 1.2, cachedInputPer1M: 0.006 },
        source: "litellm",
        sourceUrl: null,
        asOf: null,
      });
      expect(readPricing(pro, { prices, modelsDev, openRouter })).toMatchObject({
        inputPer1M: 0.66,
        peak: { inputPer1M: 1.32, outputPer1M: 3.96, cachedInputPer1M: 0.044 },
        source: "litellm",
      });
      // models.dev may hold the peak price instead.
      const atPeak = readModelsDev({ deepseek: section(["deepseek-flash", flash.name, "2026-12-14", 0.3, 1.2, 0.006]) });
      expect(readPricing(flash, { prices, modelsDev: atPeak })).toEqual(readPricing(flash, { prices, modelsDev }));
      // An older or newer build of the same line has no entry to match.
      expect(readPricing(model("deepseek", "deepseek-v9-1-flash-1017", "DeepSeek V9.1 Flash 1017"), { prices, modelsDev })).toBeNull();
      expect(readPricing(model("deepseek", "deepseek-v9-pro-0424", "DeepSeek V9 Pro 0424"), { prices, modelsDev })).toBeNull();
    });

    test("keeps models.dev's price when LiteLLM's id holds another build's", () => {
      const prices = { "deepseek/deepseek-flash": lite(0.5, 2, 0.01) };
      expect(readPricing(flash, { prices, modelsDev, openRouter })).toMatchObject({
        inputPer1M: 0.15,
        peak: null,
        source: "models-dev",
      });
      // A price from before LiteLLM's id moved on keeps its peak price.
      const last = { ...PRICING, inputPer1M: 0.15, outputPer1M: 0.6, cachedInputPer1M: 0.003, peak: { inputPer1M: 0.3, outputPer1M: 1.2, cachedInputPer1M: 0.006 } };
      expect(readPricing(flash, { prices, modelsDev, openRouter }, published(flash, last))).toEqual({ ...last, asOf: "2026-12-29" });
    });
  });

  test("models.dev takes over from LiteLLM only where the price stays the same", () => {
    const gemini = model("google", "gemini-9-flash", "Gemini 9 Flash");
    const before = { ...PRICING, maxInputTokens: 900_000 };
    const after = (last: Partial<ModelPricing>, ...listed: [number, number, number?]) => {
      const modelsDev = readModelsDev({ google: section(["gemini-9-flash", "Gemini 9 Flash", "2026-12-14", ...listed]) });
      return readPricing(gemini, { prices: {}, modelsDev }, published(gemini, { ...before, ...last }));
    };
    expect(after({}, 2, 10, 0.2)).toEqual({ ...PRICING, source: "models-dev" });
    expect(after({ asOf: "2026-12-20" }, 2, 10, 0.2)).toEqual({ ...PRICING, source: "models-dev" });
    const others: [number, number, number?][] = [[4, 10, 0.2], [2, 20, 0.2], [2, 10, 0.4], [2, 10]];
    for (const listed of others) {
      expect(after({}, ...listed)).toEqual({ ...before, asOf: "2026-12-29" });
      expect(after({ asOf: "2026-12-20" }, ...listed)).toEqual({ ...before, asOf: "2026-12-20" });
      // Its own earlier price and a host's follow it.
      const [inputPer1M, outputPer1M, cachedInputPer1M = null] = listed;
      for (const source of ["models-dev", "openrouter"] as const) {
        expect(after({ source }, ...listed)).toEqual({ ...PRICING, inputPer1M, outputPer1M, cachedInputPer1M, source: "models-dev" });
      }
    }
    const peak = { inputPer1M: 4, outputPer1M: 20, cachedInputPer1M: 0.4 };
    expect(after({ peak }, 2, 10, 0.2)).toEqual({ ...before, peak, asOf: "2026-12-29" });
  });

  test("a current price read by hand gives way once LiteLLM has the model", () => {
    const qwen = model("qwen", "qwen4-35b-a3b", "Qwen4-35B-A3B");
    const openRouter = hosts(["qwen/qwen4-35b-a3b", 0.02, 0.1]);
    const read = readPricing(qwen, { prices: {}, openRouter });
    expect(read?.sourceUrl).toBe("https://www.qwencloud.com/models/qwen4-35b-a3b");
    const prices = { "dashscope/qwen4-35b-a3b": lite(0.05, 0.3) };
    expect(readPricing(qwen, { prices, openRouter })).toMatchObject({ inputPer1M: 0.05, source: "litellm", asOf: null });

    // Once LiteLLM drops the model again, the price confirmed last stays.
    const after = (checked: string, last: Partial<ModelPricing> = {}) =>
      readPricing(qwen, { prices: {}, openRouter }, { ...published(qwen, { ...PRICING, ...last }), checkedAt: `${checked}T05:23:00Z` });
    expect(after("2099-01-08")).toEqual({ ...PRICING, asOf: "2099-01-08" });
    expect(after("2099-01-09", { asOf: "2099-01-08" })).toEqual({ ...PRICING, asOf: "2099-01-08" });
    expect(after("2026-12-29")).toEqual(read);
    // models.dev's never outranks the lab's page.
    expect(after("2099-01-08", { source: "models-dev" })).toEqual(read);
  });

  test("an agreeing list cannot bring an older hand-read price back on the next refresh", () => {
    const qwen = model("qwen", "qwen4-35b-a3b", "Qwen4-35B-A3B");
    // Simulate a lab with a usable dollar list on models.dev as well as a hand-read price.
    const modelsDev = readModelsDev({ alibaba: section(["qwen4-35b-a3b", qwen.name, "2026-12-04", 2, 10, 0.2]) });
    const key = "qwen:qwen4-35b-a3b";
    modelsDev.set(key, { ...modelsDev.get(key)!, pricing: { ...PRICING, source: "models-dev" } });
    const newer = { ...PRICING, asOf: "2099-01-08" };
    const check = (last: ModelPricing) => readPricing(qwen, { prices: {}, modelsDev }, published(qwen, last))!;
    expect(check(check(newer))).toEqual(newer);
  });

  test("a price read by hand is published as it was read", () => {
    const read = dataset.releases.filter((r) => r.pricing?.source === "lab");
    expect(read.length).toBeGreaterThanOrEqual(3);
    for (const r of read) expect({ [r.slug]: readPricing(r, { prices: {} }) }).toEqual({ [r.slug]: r.pricing });
  });

  test("DeepSeek's retired builds keep its last published price, whatever a list says", () => {
    const openRouter = hosts(["deepseek/deepseek-v4.1-flash-1017", 0.04, 0.3], ["deepseek/deepseek-v4-flash-0731", 0.06, 0.18]);
    const old = model("deepseek", "deepseek-v4-1-flash-1017", "DeepSeek V4.1 Flash 1017");
    // The name may come back for a newer build.
    const prices = { "deepseek/deepseek-v4.1-flash-1017": lite(0.14, 0.5) };
    const modelsDev = readModelsDev({ deepseek: section(["deepseek-v4.1-flash-1017", "DeepSeek V4.1 Flash 1017", "2026-10-17", 0.13, 0.4, 0.01]) });
    expect(readPricing(old, { prices, modelsDev, openRouter })).toEqual({
      inputPer1M: 0.15,
      outputPer1M: 0.6,
      cachedInputPer1M: 0.003,
      maxInputTokens: 1_000_000,
      peak: { inputPer1M: 0.3, outputPer1M: 1.2, cachedInputPer1M: 0.006 },
      source: "lab",
      sourceUrl: "https://api-docs.deepseek.com/news/news260910",
      asOf: "2026-12-14",
    });

    // OpenRouter had supplied their prices. Losing that entry must not stop a refresh.
    const confirmed = {
      "deepseek-v4-1-flash-1017": "2026-12-14",
      "deepseek-v4-1-flash": "2026-10-17",
      "deepseek-v4-flash-0731": "2026-09-10",
    };
    const slugs = Object.keys(confirmed);
    const host = { ...PRICING, source: "openrouter" } as const;
    const before = withReleases(Object.fromEntries(slugs.map((slug) => [slug, { pricing: host }])));
    const after = withReleases(
      Object.fromEntries(slugs.map((slug) => [slug, { pricing: readPricing(catalog.find(slug)!, { prices: {} }, before) }])),
    );
    for (const [slug, asOf] of Object.entries(confirmed)) {
      const { source, peak, ...rest } = after.releases.find((r) => r.slug === slug)!.pricing!;
      expect({ source, asOf: rest.asOf }).toEqual({ source: "lab", asOf });
      expect(peak!.outputPer1M).toBe(rest.outputPer1M * 2);
    }
    expect(() => validatePublication(after, before)).not.toThrow();
    const lost = withReleases({ "deepseek-v4-1-flash": { pricing: null } });
    expect(() => validatePublication(lost, before)).toThrow("Partial refresh for deepseek-v4-1-flash");
  });
});

describe("a model that leaves every list", () => {
  /** OpenRouter's entry for GLM-9. */
  const host = (more: object = {}) => ({
    data: [{ id: "z-ai/glm-9", name: "GLM-9", pricing: { prompt: "0.0000001", completion: "0.0000002" }, ...more }],
  });
  const raw = (prices: Record<string, unknown>, openRouter: unknown = host(), modelsDev: unknown = {}) => ({
    tb: [],
    epoch: new Map([
      [
        "model_metadata.csv",
        "model_version,organization,model_group,date\nglm-9_high,Z.ai,GLM-9,2026-11-23\ngemma-4-31b-it-qat,Google DeepMind,Gemma 4 31B IT QAT,2026-06-05",
      ],
      ["gpqa_diamond.csv", "Model version,mean_score,stderr,Started at\nglm-9_high,0.8,0.02,2026-11-25T00:00:00Z"],
      ["mirrorcode.csv", "Model version,mean_score"],
      ["frontiermath_tiers_1_3_v2.csv", "Model version,mean_score"],
    ]),
    prices,
    openRouter,
    modelsDev,
  });
  const glm = (ds: ReleaseDataset) => ds.releases.find((r) => r.slug === "glm-9")!.pricing;

  test("GameBench keeps matching a published model after its only catalog listing disappears", () => {
    const row = {
      provider_key: "qwen", model_slug: "qwen-qwen9-flash", reasoning_level: "High",
      ranking_status: "ranked", score: 72, headline_games: Array(8).fill({}),
      codegen_cost_usd: { mean: 0.4, cost_is_complete: true, evidence_basis: "Standard list-price estimate" },
    };
    const gameBench = { public_release_id: "gb2-20261228-123abc", track_id: "full_freedom/mixed", rows: [row] };
    const listing = { id: "qwen/qwen9-flash", name: "Qwen9 Flash", created: Date.parse("2026-12-01") / 1000, is_open_weight: true };
    const inputs = { ...raw({}, { data: [] }), gameBench };
    const before = buildDataset({ ...inputs, openRouter: { data: [listing] } }, "2026-12-29", null);
    const qwen = (ds: ReleaseDataset) => ds.releases.find((r) => r.slug === "qwen9-flash");
    expect(qwen(before)).toMatchObject({ name: listing.name, releaseDate: "2026-12-01", openWeight: true });
    expect(qwen(buildDataset(inputs, "2026-12-30", null))).toBeUndefined();
    const refresh = (rows: typeof row[]) =>
      qwen(buildDataset({ ...inputs, gameBench: { ...gameBench, rows } }, "2026-12-30", before));
    expect(refresh([row])).toEqual(qwen(before));
    expect(refresh([{ ...row, score: 73 }])?.gameBench?.[0]?.score).toBe(73);
    expect(refresh([])).toBeUndefined();
    expect(refresh([{ ...row, provider_key: "google", model_slug: "qwen9-flash" }])).toBeUndefined();
  });

  test("remembered models cannot mask the loss of a whole catalog", () => {
    for (const id of ["openrouter", "models-dev"]) {
      const missing = { ...dataset, sources: dataset.sources.filter((s) => s.id !== id) };
      expect(() => validatePublication(missing, dataset)).toThrow(`Missing source ${id}`);
    }
  });

  test("keeps its price, with the last recorded day it was confirmed", () => {
    const listed = { ...buildDataset(raw({ "zai/glm-9": lite(1.4, 4.4, 0.26) }), "2026-12-28", null), checkedAt: "2026-12-28T05:23:00Z" };
    expect(glm(listed)).toMatchObject({ inputPer1M: 1.4, source: "litellm", asOf: null });

    const gone = buildDataset(raw({}), "2026-12-29", listed);
    expect(glm(gone)).toEqual({ ...glm(listed)!, asOf: "2026-12-28" });
    // The next refresh finds nothing new, and a list that has it again takes over.
    expect(hasDatasetChanges(gone, buildDataset(raw({}), "2026-12-30", { ...gone, checkedAt: "2026-12-29T05:23:00Z" }))).toBe(false);
    expect(glm(buildDataset(raw({ "zai/glm-9": lite(1.2, 4) }), "2026-12-31", gone))).toMatchObject({ inputPer1M: 1.2, asOf: null });

    expect(checkExhaustiveness(raw({}), gone).uncheckedPrices).toEqual(["glm-9, litellm, as of 2026-12-28"]);
    expect(checkExhaustiveness(raw({}), listed).uncheckedPrices).toEqual([]);
  });

  test("falls back to a host's price only when no lab price was ever known", () => {
    const first = buildDataset(raw({}), "2026-12-28", null);
    expect(glm(first)).toMatchObject({ inputPer1M: 0.1, source: "openrouter", asOf: null });
    expect(glm(buildDataset(raw({}), "2026-12-29", first))).toEqual(glm(first));
    expect(checkExhaustiveness(raw({}), first).uncheckedPrices).toEqual(["glm-9, openrouter"]);
  });

  test("is named by the audit, unless its price is final", () => {
    const byHand = (...of: Parameters<typeof model>) =>
      release(of[1], of[2], of[0], "2026-10-17", null, null, { pricing: readPricing(model(...of), { prices: {} }) });
    const releases = [
      byHand("qwen", "qwen4-35b-a3b", "Qwen4-35B-A3B"),
      byHand("deepseek", "deepseek-v4-1-flash-1017", "DeepSeek V4.1 Flash 1017"),
    ];
    expect(releases.map((r) => r.pricing?.source)).toEqual(["lab", "lab"]);
    const { uncheckedPrices } = checkExhaustiveness(raw({}), { ...dataset, releases });
    expect(uncheckedPrices.map((line) => line.split(", ").slice(0, 2))).toEqual([["qwen4-35b-a3b", "lab"]]);
  });

  test("counts as a partial source when three prices go at once", () => {
    const slugs = ["claude-opus-5-6", "gpt-6-3-astra", "gemini-4-neon"];
    const before = withReleases(Object.fromEntries(slugs.map((slug) => [slug, { pricing: PRICING }])));
    const after = (n: number) =>
      withReleases(
        Object.fromEntries(
          slugs.map((slug, i) => [slug, { pricing: i < n ? readPricing(catalog.find(slug)!, { prices: {} }, before) : PRICING }]),
        ),
      );
    expect(() => validatePublication(after(2), before)).not.toThrow();
    expect(() => validatePublication(after(3), before)).toThrow("No list confirms the price of ");
    for (const slug of slugs) expect(() => validatePublication(after(3), before)).toThrow(slug);
    // Once published, or recorded from the lab's page, they pass.
    expect(() => validatePublication(after(3), after(3))).not.toThrow();
  });

  test("keeps its open weights, which a list that still has it can correct", () => {
    const prices = { "zai/glm-9": lite(1.4, 4.4) };
    const zai = (open_weights: boolean) => ({ zai: { models: { "glm-9": { name: "GLM-9", open_weights } } } });
    const says = (is_open_weight: boolean) => host({ is_open_weight });
    const flag = (previous: ReleaseDataset | null, openRouter: unknown, modelsDev?: unknown) =>
      buildDataset(raw(prices, openRouter, modelsDev), "2026-12-30", previous).releases.find((r) => r.slug === "glm-9")!.openWeight;
    const open = buildDataset(raw(prices, says(true)), "2026-12-29", null);
    const closed = buildDataset(raw(prices, says(false)), "2026-12-29", null);
    // A list says nothing once it drops the model or the field.
    for (const silent of [{ data: [] }, host()]) {
      expect([flag(open, silent), flag(closed, silent), flag(null, silent)]).toEqual([true, false, false]);
      expect([flag(open, silent, zai(false)), flag(closed, silent, zai(true))]).toEqual([false, true]);
    }
    expect([flag(open, says(false)), flag(open, says(false), { zai: { models: { "glm-9": {} } } })]).toEqual([false, false]);
    // One list is enough to mark it.
    expect([flag(closed, says(true), zai(false)), flag(closed, says(false), zai(true))]).toEqual([true, true]);
  });

  test("Gemma 4 31B IT QAT has open weights although no list says so", () => {
    const gemma = { id: "google/gemma-4-31b-it-qat", name: "Gemma 4 31B IT QAT", is_open_weight: false };
    for (const openRouter of [host(), { data: [gemma] }]) {
      const built = buildDataset(raw({}, openRouter), "2026-12-30", null);
      expect(built.releases.map((r) => [r.slug, r.openWeight])).toEqual([["glm-9", false], ["gemma-4-31b-it-qat", true]]);
    }
    expect(catalog.find("gemma-4-31b-it-qat")?.openWeight).toBe(true);
  });
});

test("published prices name their source, and one read by hand its page and day", () => {
  const { slug } = dataset.releases.find((r) => r.pricing)!;
  const priced = (pricing: Partial<ModelPricing>) => withReleases({ [slug]: { pricing: { ...PRICING, ...pricing } } });
  const page = { source: "lab", sourceUrl: "https://example.com/pricing", asOf: dataset.snapshotDate } as const;
  for (const good of [{}, { source: "models-dev" }, { source: "openrouter" }, page, { asOf: "2026-12-01" }] as const) {
    expect(() => validateDataset(priced(good))).not.toThrow();
  }
  for (const bad of [
    { ...page, sourceUrl: null },
    { ...page, sourceUrl: "http://example.com" },
    { ...page, asOf: null },
    { asOf: "2099-01-01" },
    { asOf: "December 1" },
    { sourceUrl: page.sourceUrl },
    { source: "someone" as "litellm" },
  ]) {
    expect(() => validateDataset(priced(bad))).toThrow(`Bad price source on ${slug}`);
  }
  expect(() => validateDataset(priced({ peak: { inputPer1M: 0, outputPer1M: 1, cachedInputPer1M: null } }))).toThrow("Bad pricing");
  expect(() => validateDataset({ ...priced({ source: "openrouter" }), sources: dataset.sources.filter((s) => s.id !== "openrouter") }))
    .toThrow("Bad price source");
});

describe("showing a price", () => {
  const peak = { inputPer1M: 4, outputPer1M: 20, cachedInputPer1M: 0.4 };
  const priced = (slug: string, name: string, pricing: Partial<ModelPricing>) =>
    release(slug, name, "deepseek", "2026-12-01", null, null, { pricing: { ...PRICING, ...pricing } });
  const plain = priced("deepseek-v9", "DeepSeek V9", {});
  const retired = priced("deepseek-v9-1201", "DeepSeek V9 1201", {
    peak, source: "lab", sourceUrl: "https://example.com/news", asOf: "2026-12-14",
  });
  const hosted = priced("deepseek-v9-mini", "DeepSeek V9 Mini", { source: "openrouter", cachedInputPer1M: null });
  const answer = (r: ModelRelease) => modelCopy(r, buildCatalog({ ...dataset, releases: [r] })).questions[0]!.a;

  test("a lab's current list price needs no label", () => {
    expect(priceTerms(plain.pricing!)).toBe("");
    expect(priceBasis(plain)).toBe("");
    expect(priceCitation(plain, dataset.sources)).toEqual({
      name: "LiteLLM model prices (MIT)",
      url: "https://github.com/BerriAI/litellm/blob/main/model_prices_and_context_window.json",
    });
    expect(priceOrigins(plain)).toBe("LiteLLM's price list");
    expect(answer(plain)).toStartWith("The API charges $2 per million input tokens and $10 per million output tokens, and $0.20 for cached input. ");
  });

  test("a dated price says when, and a peak price what it is", () => {
    expect(priceTerms(retired.pricing!)).toBe("off-peak, as of Dec 14, 2026");
    expect(priceBasis(retired)).toBe("DeepSeek's list price as of Dec 14, 2026.");
    expect(priceCitation(retired, dataset.sources)).toEqual({
      name: "DeepSeek: DeepSeek V9 1201 price",
      url: "https://example.com/news",
    });
    expect(answer(retired)).toStartWith(
      "As of Dec 14, 2026, the API charged $2 per million input tokens and $10 per million output tokens, and $0.20 for cached input, off-peak. At peak hours it charged $4, $20 and $0.40. ",
    );
    expect(answer({ ...plain, pricing: { ...plain.pricing!, peak: { ...peak, cachedInputPer1M: null } } })).toContain(
      ", off-peak. At peak hours it charges $4 and $20. ",
    );
  });

  test("a host's price never passes for the lab's", () => {
    expect(priceTerms(hosted.pricing!)).toBe("OpenRouter's price");
    expect(priceBasis(hosted)).toBe("No source has DeepSeek's own price. This is the price of the host OpenRouter lists first.");
    expect(priceCitation(hosted, dataset.sources).url).toBe("https://openrouter.ai/models");
    expect(answer(hosted)).toStartWith("OpenRouter charges $2 per million input tokens and $10 per million output tokens. ");
  });

  test("every sentence that quotes a price carries its terms", () => {
    const cat = buildCatalog({ ...dataset, releases: [retired, hosted, plain] });
    expect(modelCopy(retired, cat).lead).toEndWith("Its API price is $2/$10 per million input/output tokens (off-peak, as of Dec 14, 2026).");
    expect(modelCopy(hosted, cat).description).toContain("API price $2/$10 per million tokens (OpenRouter's price).");
    const pair = cat.pairs.find((p) => new Set([p.first.slug, p.second.slug]).isSubsetOf(new Set([retired.slug, plain.slug])))!;
    expect(pairCopy(pair, cat).questions[1]!.a).toContain(
      "DeepSeek V9 1201: $2/$10 per million input/output tokens (off-peak, as of Dec 14, 2026).",
    );
    expect(priceOrigins(plain, plain)).toBe("LiteLLM's price list");
    expect(priceOrigins(retired, hosted)).toBe("DeepSeek's own pages and OpenRouter");
    expect(priceOrigins({ ...plain, pricing: null })).toBe("LiteLLM's price list");
  });
});

describe("pages cite the source of each price", () => {
  const page = async (r: ModelRelease) =>
    renderToStaticMarkup(await ModelPage({ params: Promise.resolve({ slug: r.slug }) })).replaceAll("&#x27;", "'");
  const text = (html: string) => {
    let words = "";
    new HTMLRewriter().onDocument({ text: (chunk) => void (words += chunk.text) }).transform(html);
    return words;
  };

  /** Renders with these prices in place of the last refresh's. */
  async function at(prices: readonly (readonly [ModelRelease, ModelPricing])[], render: () => Promise<string>) {
    const published = prices.map(([r]) => r.pricing);
    try {
      for (const [r, pricing] of prices) Object.assign(r, { pricing });
      return await render();
    } finally {
      prices.forEach(([r], i) => Object.assign(r, { pricing: published[i] }));
    }
  }

  const flash = catalog.find("deepseek-v4-1-flash-1017")!;
  const retired: ModelPricing = {
    inputPer1M: 0.15,
    outputPer1M: 0.6,
    cachedInputPer1M: 0.003,
    maxInputTokens: 1_000_000,
    peak: { inputPer1M: 0.3, outputPer1M: 1.2, cachedInputPer1M: 0.006 },
    source: "lab",
    sourceUrl: "https://example.com/news",
    asOf: "2026-12-14",
  };

  test("on every model page", async () => {
    for (const r of dataset.releases) {
      const html = await page(r);
      const { name, url } = priceCitation(r, dataset.sources);
      expect(html).toContain(`<li id="source-3"><a href="${url}" rel="noopener">${name}</a></li>`);
      expect(html).toContain(`API prices come from ${priceOrigins(r)}.`);
      expect(html.includes("LiteLLM")).toBe(!r.pricing || r.pricing.source === "litellm");
    }
  });

  test("with the peak price and the day on a retired build's page", async () => {
    const seen = text(await at([[flash, retired]], () => page(flash)));
    expect(seen).toContain("per 1M input/output tokens, off-peak, as of Dec 14, 2026");
    expect(seen).toContain("Input$0.15 per million tokens, $0.30 at peak hours");
    expect(seen).toContain("Cached input$0.003 per million tokens, $0.006 at peak hours");
    expect(seen).toContain("Output$0.60 per million tokens, $1.20 at peak hours");
    expect(seen).toContain("DeepSeek's list price as of Dec 14, 2026. Token prices set the rate");
  });

  test("with its terms in the list of models and in the explorer", async () => {
    const { second } = catalog.pairs.find((p) => p.first === flash)!;
    const html = await at([[flash, retired], [second, { ...PRICING, source: "openrouter" }]], async () => renderToStaticMarkup(ModelsPage()));
    const row = (r: ModelRelease) => text(html.split("<tr>").find((tr) => tr.includes(`class="model-link" href="/models/${r.slug}"`))!);
    expect(row(flash)).toContain("$0.15/$0.60Off-peak, as of Dec 14, 2026");
    expect(row(second).replaceAll("&#x27;", "'")).toContain("$2/$10OpenRouter's price");

    const { inputPer1M, outputPer1M } = flash.pricing!;
    const searchParams = Promise.resolve({ bench: "terminal-bench", release: flash.slug });
    expect(text(renderToStaticMarkup(await HomePage({ searchParams })))).toContain(
      `API ${formatPrice(inputPer1M)}/${formatPrice(outputPer1M)} per 1M tokens (${priceTerms(flash.pricing!)})`,
    );
  });

  test("on both sides of a comparison", async () => {
    const pair = catalog.pairs.find((p) => p.first === flash)!;
    const html = await at([[flash, retired], [pair.second, PRICING]], async () =>
      renderToStaticMarkup(
        await ComparePage({ params: Promise.resolve({ pair: pair.slug }), searchParams: Promise.resolve({}) }),
      ).replaceAll("&#x27;", "'"),
    );
    const cited = (label: string) => {
      const row = html.slice(html.indexOf(`>${label}</th>`)).split("</tr>")[0]!;
      return [...row.matchAll(/href="#source-(\d+)"/g)].map(
        ([, n]) => html.match(new RegExp(`<li id="source-${n}"><a href="([^"]+)"`))![1],
      );
    };
    const list = dataset.sources.find((s) => s.id === "litellm")!.url;
    expect(cited("API price")).toEqual(["https://example.com/news", list]);
    // A price announcement may leave out the input limit.
    expect(cited("Longest input")).toEqual([list]);
    expect(html).toContain("API prices come from DeepSeek's own pages and LiteLLM's price list.");
    expect(text(html)).toContain("Per 1M input/output tokens, off-peak, as of Dec 14, 2026");
  });
});
