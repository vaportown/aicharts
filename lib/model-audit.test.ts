import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import inventory from "../data/opencode-models.json";
import { builds, paidChoices, stable, vapor } from "./coding-models";
import { auditModels, checkBuild, checkRoutes, compareVersions, discover, latestTag } from "../scripts/audit-models";

const candidate = {
  open_weights: true, tool_call: true, modalities: { input: ["text"], output: ["text"] },
  limit: { context: 16_384 }, weights: [{ url: "https://huggingface.co/lab/checkpoint" }],
  release_date: "2026-12-01", benchmarks: [{ name: "Terminal-Bench", score: 43, version: "4.1" }],
};
const models = Object.fromEntries(builds.map(b => [b.model, { ...candidate, id: b.model, weights: [{ url: b.weights }] }]));
const paid = () => ({
  total_count: paidChoices.length, links: { next: null },
  data: paidChoices.map(({ id, canonical }) => ({ id, canonical_slug: canonical })),
});
const blob = { size: 99, mediaType: "application/vnd.ollama.image.model", digest: "sha256:" + "c".repeat(64) };
const manifest = { schemaVersion: 2, config: { ...blob, size: 1 }, layers: [blob] };
const bytes = (value: unknown) => Buffer.from(JSON.stringify(value));
const release = (tag: string, prerelease: boolean, date = "2026-12-30") =>
  ({ tag_name: tag, prerelease, draft: false, published_at: date + "T00:00:00Z" });

test("candidate coverage requires publisher weights, text both ways, tools, and at least 16,384 context", () => {
  const changes = [
    {}, { open_weights: false }, { tool_call: false }, { limit: { context: 16_383 } },
    { weights: [] }, { weights: [{ url: "https://huggingface.co.invalid/lab/checkpoint" }] },
    { modalities: { input: ["image"], output: ["text"] } }, { modalities: { input: ["text"], output: ["audio"] } },
  ];
  const incoming = Object.fromEntries(changes.map((extra, i) => {
    const id = "lab/test-" + i;
    return [id, { ...candidate, id, ...extra }];
  }));
  const result = discover(incoming);
  expect(result).toMatchObject({ total: 8, open: 7, text: 5, tools: 4, context: 3, weights: 1, codingEvidence: 1 });
  expect(result.recent).toEqual(["lab/test-0"]);
  expect(result.missing).toHaveLength(builds.length);
  expect(discover(models).missing).toEqual([]);
  expect(() => discover({ "lab/test": { ...candidate, id: "different" } })).toThrow();
  expect(() => discover({})).toThrow();
});

test("a changed byte behind an Ollama tag requires review even when the weights have the same size", () => {
  const raw = bytes(manifest);
  const digest = "sha256:" + createHash("sha256").update(raw).digest("hex");
  const pick = { ...builds[0]!, tools: "review", downloadBytes: 100, digest, reviewDigests: [digest] };
  expect(checkBuild(raw, pick)).toMatchObject({ digest, bytes: 100, status: "reviewed" });
  expect(checkBuild(raw, { ...pick, tools: "read" }).status).toBe("read only");
  expect(checkBuild(Buffer.concat([raw, Buffer.from("\n")]), pick).status).toBe("tag moved");
  expect(checkBuild(raw, { ...pick, downloadBytes: 101 }).status).toBe("size changed");
  for (const bad of [{ remote_host: "cloud" }, { layers: [] }, { layers: [{ ...blob, digest: "x" }] }, { config: { ...blob, size: -1 } }]) {
    expect(() => checkBuild(bytes({ ...manifest, ...bad }), pick)).toThrow();
  }
});

test("routes compare exact provider revisions and reject duplicate and incomplete pages", () => {
  expect(checkRoutes(paid()).changes).toEqual([]);
  const input = paid();
  input.data[0]!.canonical_slug += "-changed";
  expect(checkRoutes(input).changes).toHaveLength(1);
  input.data.shift();
  expect(() => checkRoutes(input)).toThrow();
  input.total_count--;
  expect(checkRoutes(input).changes[0]?.actual).toBeNull();
  expect(() => checkRoutes({ ...paid(), links: { next: "more" } })).toThrow();
  input.data.push(input.data[0]!);
  input.total_count++;
  expect(() => checkRoutes(input)).toThrow();
});

test("the release channels ignore drafts and desktop tags and use publication order", () => {
  const stable = release("v0.5.5", false);
  const pre = release("v0.5.6", true);
  const tags = [{ ...pre, tag_name: "v0.5.7", draft: true }, release("desktop-v0.6.0", true), stable,
    release("v0.5.4", true, "2026-12-01"), pre];
  expect(latestTag(tags, true)).toBe(pre.tag_name);
  expect(latestTag([stable], false)).toBe(stable.tag_name);
  expect(() => latestTag([stable], true)).toThrow();
});

test("a newer release on either channel and moved tags require review even when the fixture matches", async () => {
  const report = await auditModels(async url => {
    if (url.endsWith("/latest")) return Response.json(release("v10.0.0", false));
    if (url.includes("releases?")) return Response.json([release("v" + vapor.version, true)]);
    if (url.endsWith("/fixtures/opencode-models.json")) return Response.json(inventory);
    if (url.includes("models.dev")) return Response.json(models);
    if (url.includes("openrouter.ai")) return Response.json(paid());
    return Response.json(manifest);
  });
  expect(report.status).toBe("review");
  expect(report.review).toContain("Vapor stable");
  expect(report.prerelease?.fixture).toBe("matches");
  expect(report.local.every(r => r?.status === "tag moved")).toBe(true);
});

test("failed sources stay unknown, remaining evidence survives, and nothing private reaches requests or errors", async () => {
  const requests: [string, RequestInit][] = [];
  const report = await auditModels(async (url, init) => {
    requests.push([url, init]);
    if (url.endsWith("/latest")) return Response.json(release("v0.2.0", false));
    if (url.includes("releases?")) return Response.json([release("v9.9.9", true)]);
    if (url.endsWith("/fixtures/opencode-models.json")) return new Response(null, { status: 404 });
    if (url.includes("models.dev")) return Response.json(models);
    if (url.includes("openrouter.ai")) throw new Error("sensitive internal response");
    return Response.json(manifest);
  });
  expect(report.status).toBe("incomplete");
  expect(report.paid).toBeNull();
  expect(report.prerelease).toMatchObject({ tag: "v9.9.9", fixture: "unavailable" });
  expect(report.review).toContain("Vapor " + vapor.channel);
  expect(report.local.filter(Boolean)).toHaveLength(builds.length);
  expect(JSON.stringify(report)).not.toContain("sensitive");
  for (const [url, init] of requests) {
    expect(url.startsWith("https://")).toBe(true);
    expect(init.credentials).toBe("omit");
    expect(init.redirect).toBe("error");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(new Headers(init.headers).has("authorization")).toBe(false);
    expect(init.method ?? "GET").toBe("GET");
  }
});

test("a mismatched public fixture and oversized streams need review without following server-provided links", async () => {
  const report = await auditModels(async url => {
    if (url.endsWith("/latest")) return Response.json(release("v" + vapor.version, false));
    if (url.includes("releases?")) return Response.json([release("v" + vapor.version, true)]);
    if (url.endsWith("/fixtures/opencode-models.json")) return Response.json({ ...inventory, local: [] });
    if (url.includes("models.dev")) return Response.json(models);
    if (url.includes("openrouter.ai")) return Response.json(paid());
    return new Response(new Uint8Array(300_000));
  });
  expect(report.status).toEqual("incomplete");
  expect(report.prerelease?.fixture).toBe("differs");
  expect(report.local.every(r => r === null)).toBe(true);
  expect(report.unavailable.some(v => v.includes("size"))).toBe(true);
});

test("an older prerelease below pinned stable needs no review, while a newer prerelease or differing stable fixture does", async () => {
  expect(compareVersions("v0.8.27", "0.8.28")).toBeLessThan(0);
  expect(compareVersions("v0.8.28", "0.8.28")).toBe(0);
  expect(compareVersions("v0.10.0", "0.8.28")).toBeGreaterThan(0);
  for (const bad of ["v0.8", "v0.8.28-rc.1", "latest", ""]) {
    expect(() => compareVersions(bad, "0.8.28")).toThrow();
  }
  const run = (preTag: string, stableFixture: unknown = inventory, preFixture: unknown = inventory) => auditModels(async url => {
    if (url.endsWith("/latest")) return Response.json(release("v" + stable.version, false));
    if (url.includes("releases?")) return Response.json([release(preTag, true)]);
    if (url.includes(`/${preTag}/fixtures/`)) {
      return preFixture === null ? new Response(null, { status: 404 }) : Response.json(preFixture);
    }
    if (url.endsWith("/fixtures/opencode-models.json")) {
      return stableFixture === null ? new Response(null, { status: 404 }) : Response.json(stableFixture);
    }
    if (url.includes("models.dev")) return Response.json(models);
    if (url.includes("openrouter.ai")) return Response.json(paid());
    return Response.json(manifest);
  });
  const olderPre = await run("v0.8.27");
  expect(olderPre.review.filter(r => r.startsWith("Vapor "))).toEqual([]);
  const olderDriftedPre = await run("v0.8.27", inventory, { ...inventory, local: [] });
  expect(olderDriftedPre.review.filter(r => r.startsWith("Vapor "))).toEqual([]);
  const newerPre = await run("v0.8.29");
  expect(newerPre.review.filter(r => r.startsWith("Vapor "))).toEqual(["Vapor prerelease"]);
  const driftedStable = await run("v0.8.27", { ...inventory, local: [] });
  expect(driftedStable.review.filter(r => r.startsWith("Vapor "))).toEqual(["Vapor stable"]);
  const missingStableFixture = await run("v0.8.27", null);
  expect(missingStableFixture.review.filter(r => r.startsWith("Vapor "))).toEqual(["Vapor stable"]);
});
