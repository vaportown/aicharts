import { expect, test } from "bun:test";
import { verification } from "./indexnow";
import { changedPages, notify, pageContent } from "../scripts/notify-models";
import { catalog } from "./catalog";
import { indexRelease, modelIndex } from "./model-index";

const models = modelIndex.models;
const a = models.find(m => m.kind === "listing" && m.status === "listed")!;
const directory = modelIndex.url;
const chooser = modelIndex.vapor.local;
const key = "a1".repeat(16);
const proof = "https://aicharts.io/" + key + ".txt";
const html = (url: string, cost = "$2") => `<link rel="canonical" href="${url}"><main><h1>Model</h1><p>${cost}</p></main>`;
const page = (body: string) => new Response(body, { headers: { "Content-Type": "text/html; charset=utf-8" } });

test("the domain proof reveals the value only at its exact public location", async () => {
  for (const [query, value] of [[key, undefined], [key, "f".repeat(32)], ["", ""], ["bad", "bad"], [key.toUpperCase(), key]]) {
    const unknown = verification(query!, value);
    expect(unknown.status).toBe(404);
    expect(await unknown.text()).toBe("");
  }
  const right = verification(key, key);
  expect(right.headers.get("cache-control")).toBe("no-store");
  expect(right.headers.get("x-robots-tag")).toBe("noindex");
  expect(right.status).toBe(200);
  expect(await right.text()).toBe(key);
});

test("launches and same-day changes are distinct from a reorder, a withdrawal, or an unchanged check", () => {
  expect(changedPages(models, [...models].reverse())).toEqual([]);
  expect(changedPages(models, models, true)).toEqual([directory, chooser]);
  expect(changedPages([], [a])).toEqual([directory, a.url]);
  expect(changedPages([a], [{ ...a, summary: "A lower price" }])).toEqual([directory, a.url]);
  expect(changedPages([a], [])).toEqual([directory]);
  expect(changedPages([a], [{ ...a, status: "unconfirmed" }])).toEqual([directory]);
  expect(changedPages([], models)).toEqual([directory]);
  expect(changedPages([], models, true)).toEqual([directory, chooser]);
});

test("the index and feed distinguish same-day updates in the detailed benchmark tables", () => {
  for (const release of catalog.releases) {
    const before = indexRelease(release);
    const update = (after: typeof before) => {
      expect(after.modifiedOn).toBe(before.modifiedOn);
      expect(changedPages([before], [after])).toEqual([directory, before.url]);
      // The feed uses the serialized model as its revision.
      expect(JSON.stringify(after)).not.toBe(JSON.stringify(before));
    };
    for (const run of release.epoch) {
      const epoch = release.epoch.map(row => row === run ? { ...row, score: row.score > 5 ? row.score - 4 : row.score + 4 } : row);
      update(indexRelease({ ...release, epoch }));
    }
    const run = release.terminalBench;
    if (run) {
      update(indexRelease({ ...release, terminalBench: { ...run, minutesPerTask: (run.minutesPerTask ?? 0) + 2 } }));
      const reviewed = indexRelease({ ...release, terminalBench: { ...run, reviewedOn: "2099-12-31" } });
      expect(changedPages([before], [reviewed])).toEqual([]);
    }
  }
});

test("only canonical, indexable, deployed pages from the build can be announced", async () => {
  const urls = [directory, a.url];
  const calls: string[] = [];
  const result = await notify(urls, key, async (url, init) => {
    calls.push(url);
    expect(init.redirect).toBe("error");
    expect(init.credentials).toBe("omit");
    if (url === proof) return verification(key, key);
    if (urls.includes(url)) return page(html(url));
    expect(url).toBe("https://api.indexnow.org/indexnow");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ host: "aicharts.io", key, keyLocation: proof, urlList: urls });
    return new Response(null, { status: 202 });
  }, html);
  expect(result).toBe(202);
  expect(calls).toEqual([proof, ...urls, "https://api.indexnow.org/indexnow"]);
  expect(pageContent(html(a.url), a.url)).toContain("$2");
  expect(() => pageContent(html(a.url) + html(a.url), a.url)).toThrow();
});

test("malformed candidates and empty changes never reach the network", async () => {
  let calls = 0;
  const record = async () => { calls++; return page(""); };
  expect(await notify([], key, record, html)).toBeNull();
  for (const urls of [[directory, directory], [a.url + "?q=1"], [a.url + "#frag"], [directory + "/made-up"],
    ["https://aicharts.io.evil.test/models"], ["https://aicharts.io/compare/b"], models.map(m=>m.url)]) {
    await expect(notify(urls, key, record, html)).rejects.toThrow("Invalid model URLs");
  }
  await expect(notify([directory], "x", record, html)).rejects.toThrow();
  expect(calls).toBe(0);
});

test("failed verification, an old price, and partial deploys never result in a POST", async () => {
  for (const wrong of [
    () => new Response("unknown"),
    () => new Response("", { status: 302 }),
    () => new Response("", { status: 500 }),
    () => page(html(a.url, "$3")),
    () => page(html(directory)),
    () => page('<meta name="robots" content="noindex">' + html(a.url)),
    () => page(html(a.url) + " ".repeat(2 * 1024 * 1024)),
    () => { throw new Error("source offline"); },
  ]) {
    let posts = 0;
    await expect(notify([directory, a.url], key, async (url, options) => {
      if (options.method === "POST") posts++;
      if (url === proof) return verification(key, key);
      return url === directory ? page(html(url)) : wrong();
    }, html)).rejects.toThrow();
    expect(posts).toBe(0);
  }
  let gets = 0;
  await expect(notify([a.url], key, async () => { gets++; return new Response("incorrect"); }, html)).rejects.toThrow();
  expect(gets).toBe(1);
});

test("the sender never retries an ambiguous or rate-limited POST", async () => {
  let posts = 0;
  const result = await notify([a.url], key, async (url, options) => {
    if (options.method === "POST") { posts++; return new Response(null, { status: 429 }); }
    return url === proof ? verification(key, key) : page(html(url));
  }, html);
  expect(result).toBe(429);
  expect(posts).toBe(1);
});
