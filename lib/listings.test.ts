import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildListings, publish, validateListings } from "../scripts/refresh-data";
import { dataset } from "./catalog";
import { listingDataset, listingLinks } from "./listings";

const day = "2026-12-30";
const tomorrow = "2026-12-31";
const price = { prompt: "0.00000025", completion: "0.0000012" };
const text = { input: ["text", "image"], output: ["text"] };

function source(model = "qwen9.1", date = day) {
  const id = "qwen/" + model;
  const base = "alibaba/" + model;
  const name = model.replace("qwen", "Qwen ");
  const row = {
    id, canonical_slug: `${id}-${date.replaceAll("-", "")}`, name: "Qwen: " + name,
    created: Date.parse(date) / 1000, is_open_weight: true, pricing: price, context_length: 65536,
    architecture: { input_modalities: text.input, output_modalities: text.output },
  };
  const facts = { name, release_date: date, modalities: text, open_weights: true, limit: { context: 65536 } };
  const route = { ...facts, id, canonical_model_id: base };
  const lab = { ...facts, id: base };
  const modelsCatalog = {
    models: { [base]: lab }, providers: { openrouter: { id: "openrouter", models: { [id]: route } } },
  };
  return { openRouter: { data: [row] }, modelsCatalog, row, lab, route };
}

test("a dated, corroborated release can appear the day it launches, before a score", () => {
  const input = source();
  const published = buildListings(input, [], day);
  expect(published.listings).toHaveLength(1);
  const row = published.listings[0]!;
  expect(row).toEqual({
    slug: "qwen9-1", name: "Qwen 9.1", lab: "Qwen", releaseDate: day, asOf: day, modifiedOn: day,
    openWeight: true, openRouterId: input.row.id, canonical: input.row.canonical_slug,
    modelsDevId: input.lab.id, contextTokens: 65536, inputPer1M: 0.25, outputPer1M: 1.2, status: "listed",
  });
  expect(listingLinks(row)).toEqual({
    openRouter: "https://openrouter.ai/qwen/qwen9.1", modelsDev: "https://models.dev/models/alibaba/qwen9.1/",
  });
  expect(buildListings(input, [], tomorrow, published)).toEqual(published);
  input.row.pricing = { ...price, completion: "0.0000014" };
  expect(buildListings(input, [], tomorrow, published).listings[0]).toEqual({
    ...row, outputPer1M: 1.4, asOf: tomorrow, modifiedOn: tomorrow,
  });
});

test("malformed prices, unsafe text, missing identities, non-text outputs and aliases stay out", () => {
  for (const change of [
    { pricing: {} }, ...["1e999", 0, -1, true, "0x123", " 3", "Infinity", "1.2.3", "0.00000000000001"].map(
      (prompt) => ({ pricing: { ...price, prompt } })),
    { context_length: 0 }, { context_length: 12.3 }, { created: 0 }, { created: 1e100 },
    { alias_target: { slug: "qwen/qwen9" } }, { id: "qwen/qwen9.1:free" }, { canonical_slug: "qwen/qwen9.1" },
    { canonical_slug: "qwen/qwen9.1-20260231" }, { canonical_slug: "qwen/qwen8-20261230" },
    { architecture: { ...text, output_modalities: ["text", "audio"] } }, { expiration_date: "2026-12-29" },
  ]) {
    const input = source();
    Object.assign(input.row, change);
    expect(buildListings(input, [], day).listings).toEqual([]);
  }
  for (const change of [
    { name: "Run this script" }, { name: "<b>Qwen 9.1</b>" }, { name: "Qwen\n9.1" },
    { name: "Qwen 9.1\u202e" }, { release_date: "2026-12" }, { release_date: "2026-02-30" },
    { modalities: { input: ["text"], output: ["image"] } }, { id: "openai/qwen9.1" },
  ]) {
    const input = source();
    Object.assign(input.lab, change);
    expect(buildListings(input, [], day).listings).toEqual([]);
  }
  const wrong = source();
  wrong.route.canonical_model_id = "alibaba/qwen9";
  expect(buildListings(wrong, [], day).listings).toEqual([]);
  for (const bad of ["local", "qwen9-latest", "qwen9-preview-latest", "qwen9-embed", "qwen9:free", "qwen9/../qwen"]) {
    expect(buildListings(source(bad), [], day).listings).toEqual([]);
  }
  expect(buildListings(source("qwen9.1", tomorrow), [], day).listings).toEqual([]);
});

test("one host row cannot replace another build or claim the same slug twice", () => {
  const input = source();
  const before = buildListings(input, [], day);
  input.openRouter.data.push({ ...input.row });
  expect(buildListings(input, [], day).listings).toEqual([]);
  input.openRouter.data[1]!.context_length = 0;
  expect(buildListings(input, [], day).listings).toEqual([]);
  const colliding = source("qwen9-1");
  input.openRouter.data[1] = colliding.row;
  Object.assign(input.modelsCatalog.models, colliding.modelsCatalog.models);
  Object.assign(input.modelsCatalog.providers.openrouter.models, colliding.modelsCatalog.providers.openrouter.models);
  expect(buildListings(input, [], day).listings).toEqual([]);
  const replacement = source("qwen9.1", tomorrow);
  expect(() => buildListings(replacement, [], tomorrow, before)).toThrow(/identity/i);
  const release = { slug: "qwen9-1", name: "Qwen 9.1", provider: "qwen", releaseDate: day } as const;
  expect(buildListings(source(), [release], tomorrow, before).listings).toEqual([]);
  for (const change of [{ provider: "google" as const }, { releaseDate: tomorrow }]) {
    expect(() => buildListings(source(), [{ ...release, ...change }], tomorrow, before)).toThrow(/identity/i);
  }
});

test("a missing route preserves dated evidence, without resetting its dates on subsequent checks", () => {
  const input = source();
  const before = buildListings(input, [], day);
  const missing = { ...input, openRouter: { data: [{ id: "other/entry" }] } };
  const after = buildListings(missing, [], tomorrow, before);
  expect(after.listings[0]).toEqual({ ...before.listings[0]!, status: "unconfirmed", modifiedOn: tomorrow });
  expect(buildListings(missing, [], "2027-01-01", after)).toEqual(after);
  expect(buildListings(input, [], "2027-01-01", after).listings[0]).toMatchObject({
    status: "listed", asOf: "2027-01-01", modifiedOn: "2027-01-01",
  });
  for (const broken of [{ modelsCatalog: {} }, { openRouter: { data: [] } }, { openRouter: { links: { next: "more" }, data: [input.row] } }]) {
    expect(() => buildListings({ ...input, ...broken }, [], tomorrow, before)).toThrow();
  }
});

test("a broken row cannot silently delist a published model or a whole catalog", () => {
  const input = source();
  const another = source("qwen9.2");
  input.openRouter.data.push(another.row);
  Object.assign(input.modelsCatalog.models, another.modelsCatalog.models);
  Object.assign(input.modelsCatalog.providers.openrouter.models, another.modelsCatalog.providers.openrouter.models);
  const prior = buildListings(input, [], day);
  expect(prior.listings).toHaveLength(2);
  for (const breakData of [
    (s: typeof input) => { Reflect.deleteProperty(s.route, "limit"); },
    (s: typeof input) => { for (const r of Object.values(s.modelsCatalog.providers.openrouter.models)) Reflect.deleteProperty(r, "limit"); },
    (s: typeof input) => { s.openRouter.data.push(s.row); },
    (s: typeof input) => { s.route.canonical_model_id = "alibaba/other"; },
    (s: typeof input) => { s.row.pricing.prompt = "unknown"; },
    (s: typeof input) => { s.lab.name = "Unrelated"; },
    (s: typeof input) => { s.row.id = "qwen/other"; },
    (s: typeof input) => { s.row.canonical_slug = "broken"; },
    (s: typeof input) => { s.modelsCatalog.providers.openrouter.models = { moved: s.route }; },
    (s: typeof input) => { s.modelsCatalog.models = { moved: s.lab }; },
    (s: typeof input) => { s.openRouter.data = [{ ...s.row, id: "bad" }]; },
    (s: typeof input) => { Reflect.deleteProperty(s.row, "id"); },
    (s: typeof input) => { Object.assign(s.row, { expiration_date: "unknown" }); },
  ]) {
    const copy = structuredClone(input);
    breakData(copy);
    expect(() => buildListings(copy, [], tomorrow, prior)).toThrow(/listing/i);
  }
  expect(buildListings(input, [], tomorrow, prior)).toEqual(prior);
  input.openRouter.data.unshift({ ...input.row, id: input.row.id + ":batch" });
  expect(buildListings(input, [], tomorrow, prior)).toEqual(prior);
});

test("missing, deprecated and expired routes keep dated evidence through a withdrawal", () => {
  const input = source();
  const prior = buildListings(input, [], day);
  const changed = { ...prior.listings[0]!, status: "unconfirmed", modifiedOn: tomorrow } as const;
  const spare = source("qwen9.2");
  for (const markWithdrawn of [
    (s: typeof input) => { Object.assign(s.route, { status: "deprecated" }); },
    (s: typeof input) => { Object.assign(s.lab, { status: "deprecated" }); },
    (s: typeof input) => { Object.assign(s.row, { expiration_date: tomorrow }); },
    (s: typeof input) => { s.modelsCatalog.providers.openrouter.models = spare.modelsCatalog.providers.openrouter.models; },
    (s: typeof input) => { s.modelsCatalog.models = spare.modelsCatalog.models; },
  ]) {
    const copy = structuredClone(input);
    markWithdrawn(copy);
    expect(buildListings(copy, [], tomorrow, prior).listings).toEqual([changed]);
  }
  Object.assign(input.row, { expiration_date: "2027-01-02" });
  expect(buildListings(input, [], tomorrow, prior)).toEqual(prior);
});

test("historical releases require the reviewed, dated route or an already published record", () => {
  const input = source("qwen9.1", "2026-11-30");
  const pin = { id: input.row.id, canonical: input.row.canonical_slug };
  expect(buildListings(input, [], day, null, []).listings).toEqual([]);
  expect(buildListings(input, [], day, null, [{ ...pin, canonical: "qwen/qwen9.1-20261129" }]).listings).toEqual([]);
  const prior = buildListings(input, [], day, null, [pin]);
  expect(prior.listings).toHaveLength(1);
  expect(buildListings(input, [], tomorrow, prior, [])).toEqual(prior);
});

test("the published listing shape rejects collisions, crafted URLs, and invented scores", () => {
  validateListings(listingDataset, dataset.releases);
  const doc = buildListings(source(), [], day);
  const row = doc.listings[0]!;
  expect(() => listingLinks({ ...row, modelsDevId: "../../bad" })).toThrow();
  for (const changed of [
    { score: 100 }, { slug: "other" }, { openRouterId: "qwen/qwen9.1?sample" }, { lab: "Other" },
    { contextTokens: 0 }, { outputPer1M: NaN }, { modifiedOn: "2026-11-31" }, { asOf: tomorrow },
  ]) expect(() => validateListings({ ...doc, listings: [{ ...row, ...changed }] }, [])).toThrow();
  expect(() => validateListings({ ...doc, listings: [row, row] }, [])).toThrow();
});

test("a listings-only update keeps the release bytes, and failure on a second rename rolls back the first", () => {
  const dir = mkdtempSync(join(tmpdir(), "aicharts-listings-"));
  try {
    const file = join(dir, "releases.json");
    const old = buildListings(source(), [], day);
    const original = JSON.stringify(dataset);
    writeFileSync(file, original);
    publish(dataset, file, renameSync, old);
    expect(readFileSync(file, "utf8")).toBe(original);
    publish(dataset, file, () => { throw new Error("unnecessary write"); }, old);
    const read = () => readdirSync(dir).sort().map(name => [name, readFileSync(join(dir, name), "utf8")]);
    const before = read();
    expect(before).toHaveLength(2);
    const checkedAt = new Date(Date.parse(dataset.checkedAt ?? dataset.updatedAt) + 1000).toISOString().replace(".000Z", "Z");
    const change = { ...dataset, checkedAt };
    const updated = buildListings(source("qwen9.2"), [], tomorrow, old);
    let writes = 0;
    expect(() => publish(change, file, (src, dst) => {
      if (++writes === 2) throw new Error("interrupted");
      renameSync(src, dst);
    }, updated)).toThrow("interrupted");
    expect(read()).toEqual(before);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
