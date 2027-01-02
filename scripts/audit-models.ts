// bun run models:audit reads public metadata only. No model calls, downloads of weights, or writes.
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import inventory from "../data/opencode-models.json";
import { builds, paidChoices, reviewed, stable as stablePin, vapor, type Build } from "../lib/coding-models";

type Request = (url: string, init: RequestInit) => Promise<Response>;
class Incomplete extends Error {}

function requireData(condition: unknown, reason = "invalid response"): asserts condition {
  if (!condition) throw new Incomplete(reason);
}

function record(value: unknown): Record<string, unknown> {
  requireData(value && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}

/** Bound decoded bytes as well as elapsed time. No remote link controls the next request. */
async function read(get: Request, url: string, limit: number, optional = false) {
  const response = await get(url, {
    headers: { "User-Agent": "aicharts-public-model-audit/1.0" }, credentials: "omit", redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    if (optional && response.status === 404) return null;
    throw new Incomplete(`HTTP ${response.status}`);
  }
  requireData(response.body);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) return Buffer.concat(chunks);
      size += part.value.byteLength;
      requireData(size <= limit, "size limit exceeded");
      chunks.push(part.value);
    }
  } finally {
    await reader.cancel();
  }
}

const id = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}\/[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const weight = /^https:\/\/huggingface\.co\/[a-zA-Z0-9][\w.-]*\/[a-zA-Z0-9][\w.-]*\/?$/;
const coding = /^(?:Terminal[- ]Bench(?: [\d.]+)?|SWE-Bench (?:Pro|Verified)|DeepSWE|LiveCodeBench(?: V6)?|Aider Polyglot|Artificial Analysis Coding Agent Index)$/i;

/** These are counts of published metadata. No score or recommendation passes from a model to a build. */
export function discover(raw: unknown) {
  const entries = Object.entries(record(raw));
  requireData(entries.length, "empty catalog");
  const counts = { total: entries.length, open: 0, text: 0, tools: 0, context: 0, weights: 0, codingEvidence: 0 };
  const candidates = new Map<string, string[]>();
  const dates: { model: string; day: string }[] = [];
  for (const [key, item] of entries) {
    const model = record(item);
    requireData(key === model.id && id.test(key) && typeof model.open_weights === "boolean");
    if (!model.open_weights) continue;
    counts.open++;
    const { input, output } = record(model.modalities);
    requireData(Array.isArray(input) && Array.isArray(output) && typeof model.tool_call === "boolean");
    if (!input.includes("text") || !output.includes("text")) continue;
    counts.text++;
    if (!model.tool_call) continue;
    counts.tools++;
    const context = record(model.limit).context;
    requireData(typeof context === "number" && Number.isSafeInteger(context));
    if (context < 16_384) continue;
    counts.context++;
    const weights = model.weights ?? [];
    requireData(Array.isArray(weights));
    const urls = weights.map(entry => record(entry).url).filter((u): u is string => typeof u === "string" && weight.test(u));
    if (!urls.length) continue;
    candidates.set(key, urls);
    counts.weights++;
    const scores = model.benchmarks ?? [];
    requireData(Array.isArray(scores));
    if (scores.some(score => {
      const { name, score: value } = record(score);
      return typeof name === "string" && coding.test(name) && typeof value === "number" && value >= 0 && value <= 100;
    })) counts.codingEvidence++;
    const day = model.release_date;
    if (typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) &&
        new Date(day).toISOString().slice(0, 10) === day && !builds.some(b => b.model === key)) {
      dates.push({ model: key, day });
    }
  }
  const missing = builds.filter(b => !candidates.get(b.model)?.includes(b.weights)).map(b => b.model);
  const recent = dates.sort((a, b) => b.day.localeCompare(a.day) || a.model.localeCompare(b.model)).slice(0, 8).map(d => d.model);
  return { ...counts, missing, recent };
}

export function checkRoutes(raw: unknown) {
  const page = record(raw);
  requireData(Array.isArray(page.data) && page.data.length && page.total_count === page.data.length &&
    record(page.links).next === null, "partial OpenRouter catalog");
  const routes = new Map<string, Record<string, unknown>>();
  for (const item of page.data) {
    const row = record(item);
    requireData(typeof row.id === "string" && row.id.length && !routes.has(row.id), "missing or duplicate route");
    routes.set(row.id, row);
  }
  const changes = paidChoices.flatMap(({ id: route, canonical }) => {
    const row = routes.get(route);
    const actual = row?.canonical_slug ?? null;
    requireData(!row || (typeof actual === "string" && id.test(actual)), "invalid route revision");
    return actual === canonical && !row?.alias_target ? [] : [{ id: route, expected: canonical, actual, alias: !!row?.alias_target }];
  });
  return { matched: paidChoices.length - changes.length, total: paidChoices.length, changes };
}

export function checkBuild(raw: Buffer, build: Build) {
  const doc = record(JSON.parse(raw.toString("utf8")));
  requireData(doc.schemaVersion === 2 && !doc.remote_host && !doc.remote_model && Array.isArray(doc.layers) &&
    doc.layers.some(layer => record(layer).mediaType === "application/vnd.ollama.image.model"), "missing offline weights");
  let bytes = 0;
  for (const descriptor of [doc.config, ...doc.layers]) {
    const { size, digest } = record(descriptor);
    requireData(typeof size === "number" && Number.isSafeInteger(size) && size > 0 &&
      typeof digest === "string" && /^sha256:[a-f0-9]{64}$/.test(digest), "invalid manifest entry");
    bytes += size;
    requireData(Number.isSafeInteger(bytes));
  }
  const digest = "sha256:" + createHash("sha256").update(raw).digest("hex");
  const status = digest !== build.digest ? "tag moved" : bytes !== build.downloadBytes ? "size changed" :
    reviewed(build) ? "reviewed" : "read only";
  return { tag: build.id, digest, bytes, status };
}

const semver = /^v?\d+\.\d+\.\d+$/;

export function compareVersions(a: string, b: string) {
  requireData(semver.test(a) && semver.test(b), "invalid release version");
  const pa = a.replace(/^v/, "").split(".").map(Number);
  const pb = b.replace(/^v/, "").split(".").map(Number);
  for (let i = 0; i < 3; i++) if (pa[i]! !== pb[i]!) return pa[i]! - pb[i]!;
  return 0;
}

/** Desktop and other product tags can appear between Vapor releases. */
export function latestTag(raw: unknown, prerelease: boolean) {
  requireData(Array.isArray(raw));
  let tag = "", published = 0;
  for (const item of raw) {
    const r = record(item);
    if (r.draft !== false || r.prerelease !== prerelease || typeof r.tag_name !== "string" ||
        !/^v\d+\.\d+\.\d+$/.test(r.tag_name)) continue;
    const time = typeof r.published_at === "string" ? Date.parse(r.published_at) : NaN;
    requireData(Number.isFinite(time));
    if (time > published) { tag = r.tag_name; published = time; }
  }
  requireData(tag, "no matching tag in the release window");
  return tag;
}

export async function auditModels(get: Request = fetch) {
  const unavailable: string[] = [];
  const review: string[] = [];
  async function observe<T>(source: string, inspect: () => Promise<T>) {
    try {
      return await inspect();
    } catch (error) {
      // Network and parsing exceptions can contain response bodies or host configuration.
      const problem = error instanceof Incomplete ? error.message : "request or decoding failed";
      unavailable.push(`${source} (${problem})`);
      return null;
    }
  }
  const json = async (url: string): Promise<unknown> => JSON.parse((await read(get, url, 4_000_000))!.toString("utf8"));
  async function channel(name: "stable" | "prerelease") {
    const pre = name === "prerelease";
    const tag = await observe(`Vapor ${name}`, async () => {
      const releases = await json("https://api.github.com/repos/vaportown/vapor/releases" + (pre ? "?per_page=100" : "/latest"));
      return latestTag(pre ? releases : [releases], pre);
    });
    if (!tag) return null;
    const url = `https://raw.githubusercontent.com/vaportown/vapor/${tag}/fixtures/opencode-models.json`;
    const fixture = await observe(`Vapor ${tag} fixture`, async () => {
      const raw = await read(get, url, 128_000, true);
      if (raw === null) return "unavailable";
      const data = record(JSON.parse(raw.toString("utf8")));
      requireData(data.schemaVersion === 1 && Array.isArray(data.local) && Array.isArray(data.paid));
      return isDeepStrictEqual(data, inventory) ? "matches" : "differs";
    });
    const fixtureMismatch = fixture !== null && fixture !== "matches";
    const changed = pre
      ? vapor.channel === "prerelease"
        ? tag !== "v" + vapor.version || fixtureMismatch
        : compareVersions(tag, stablePin.version) > 0 ||
          (compareVersions(tag, stablePin.version) === 0 && fixtureMismatch)
      : tag !== "v" + stablePin.version || (vapor.channel === "stable" && fixtureMismatch);
    if (changed) review.push("Vapor " + name);
    return { tag, fixture };
  }
  const [stable, prerelease, modelsDev, paid, local] = await Promise.all([
    channel("stable"), channel("prerelease"),
    observe("models.dev", async () => discover(await json("https://models.dev/models.json"))),
    observe("OpenRouter", async () => checkRoutes(await json("https://openrouter.ai/api/v1/models"))),
    Promise.all(builds.map(build => observe(build.id, async () => {
      requireData(/^[a-z0-9][a-z0-9.-]*:[a-z0-9][a-z0-9.-]*$/.test(build.id) && !build.id.includes("cloud"));
      const path = build.id.replace(":", "/manifests/");
      const raw = await read(get, "https://registry.ollama.ai/v2/library/" + path, 256_000);
      return checkBuild(raw!, build);
    }))),
  ]);
  for (const item of local) if (item && (item.status === "tag moved" || item.status === "size changed")) review.push(item.tag);
  for (const item of paid?.changes ?? []) review.push(item.id);
  for (const model of modelsDev?.missing ?? []) review.push(model);
  return {
    status: unavailable.length ? "incomplete" : review.length ? "review" : "observed",
    pin: `${vapor.channel} v${vapor.version}`, stable, prerelease, paid, local, modelsDev,
    review: review.sort(), unavailable: unavailable.sort(),
  };
}

if (import.meta.main) {
  const report = await auditModels();
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.status === "incomplete" ? 2 : report.status === "review" ? 1 : 0;
}
