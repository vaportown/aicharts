// After a main release, notify participating engines of specific live model changes.
// With no flag, print the candidates and make no requests. https://www.indexnow.org/documentation
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { localPath } from "../lib/coding-models";
import { indexListing, indexRelease, modelIndex } from "../lib/model-index";
import type { ListingDataset } from "../lib/listings";
import type { ReleaseDataset } from "../lib/types";

const origin = "https://aicharts.io";
const directory = origin + "/models";
const chooser = origin + localPath;
const endpoint = "https://api.indexnow.org/indexnow";
const maxChanges = 8;
type Model = typeof modelIndex.models[number];
type Get = (url: string, options: RequestInit) => Promise<Response>;

/** The directory links to every model. A catalog-wide change sends the directory alone. */
export function changedPages(before: readonly Model[], after: readonly Model[], localChanged = false) {
  const old = new Map(before.map(m => [m.url, m]));
  const changed = after.filter(m => !isDeepStrictEqual(old.get(m.url), m));
  if (!localChanged && !changed.length && before.length === after.length) return [];
  const urls = localChanged ? [directory, chooser] : [directory];
  const active = changed.filter(m => m.status !== "unconfirmed");
  if (active.length <= maxChanges) urls.push(...active.map(m => m.url));
  return urls;
}

function candidates() {
  const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  const names = new Set(git("diff", "--name-only", "--no-renames", "HEAD^", "HEAD").trim().split("\n"));
  const first = !git("ls-tree", "--name-only", "HEAD^", "--", "scripts/notify-models.ts").trim();
  const local = first || names.has("data/opencode-models.json") || names.has("lib/coding-models.ts");
  // A manual change to cross-references can affect the whole catalog. Point crawlers to
  // the directory without guessing which records the previous code would have produced.
  const mappings = names.has("lib/model-index.ts") || names.has("lib/board.ts") ||
    [...names].some(name => name.startsWith("data/terminal-bench-"));
  const fallback = mappings ? [directory] : [];
  if (!local && !names.has("data/releases.json") && !names.has("data/listings.json")) return fallback;
  if (first) return [directory, chooser];
  // Only read the parent’s JSON. Never run the parent’s code in the publishing step.
  const releases: ReleaseDataset = JSON.parse(git("show", "HEAD^:data/releases.json"));
  const listings: ListingDataset = JSON.parse(git("show", "HEAD^:data/listings.json"));
  const before = [...releases.releases.map(indexRelease), ...listings.listings.map(indexListing)];
  const urls = changedPages(before, modelIndex.models, local);
  return urls.length ? urls : fallback;
}

export function pageContent(html: string, url: string) {
  const links: string[] = [];
  let text = "";
  let hidden = false;
  new HTMLRewriter()
    .on('link[rel="canonical"]', { element(e) { links.push(e.getAttribute("href") ?? ""); } })
    .on('meta[name="robots"]', { element(e) { if (/noindex|none/i.test(e.getAttribute("content") ?? "")) hidden = true; } })
    .on("main", { text(chunk) { text += chunk.text; } })
    .transform(html);
  if (hidden || !text.trim() || links.length !== 1 || links[0] !== url) throw new Error("Unexpected model page");
  return text.replace(/\s+/g, " ").trim();
}

const build = (url: string) => readFileSync(`.next/server/app${new URL(url).pathname}.html`, "utf8");

export async function notify(urls: string[], key: string | undefined, request: Get = fetch, expected = build) {
  if (!urls.length) return null;
  if (!key || !/^[a-f0-9]{32}$/.test(key)) throw new Error("Missing site verification");
  const allowed = new Set([directory, chooser, ...modelIndex.models.filter(m => m.status !== "unconfirmed").map(m => m.url)]);
  if (urls.length > maxChanges + 2 || new Set(urls).size !== urls.length ||
    urls.some(url => !allowed.has(url) || !/^https:\/\/aicharts\.io\/models(?:\/[a-z0-9-]+)?$/.test(url))) {
    throw new Error("Invalid model URLs");
  }
  // Refuse a stale deployment, redirects, and partial rollouts. Only the fixed API receives a POST.
  const read = async (url: string, type: string, bytes: number) => {
    const r = await request(url, { redirect: "error", credentials: "omit", signal: AbortSignal.timeout(8000) });
    if (r.status !== 200 || r.redirected || !r.headers.get("content-type")?.toLowerCase().startsWith(type) ||
      (type === "text/html" && /noindex|none/i.test(r.headers.get("x-robots-tag") ?? ""))) throw new Error("Unexpected response");
    const reader = r.body?.getReader();
    if (!reader) throw new Error("Empty response");
    const chunks = [];
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) return Buffer.concat(chunks).toString();
        bytes -= part.value.byteLength;
        if (bytes < 0) throw new Error("Response too large");
        chunks.push(part.value);
      }
    } finally {
      await reader.cancel();
    }
  };
  const keyLocation = `${origin}/${key}.txt`;
  if (await read(keyLocation, "text/plain", 128) !== key) throw new Error("Site verification failed");
  await Promise.all(urls.map(async url => {
    const page = await read(url, "text/html", 2 * 1024 * 1024);
    if (pageContent(page, url) !== pageContent(expected(url), url)) throw new Error("Model changes are not live");
  }));
  const response = await request(endpoint, {
    method: "POST", redirect: "error", credentials: "omit", signal: AbortSignal.timeout(8000),
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host: "aicharts.io", key, keyLocation, urlList: urls }),
  });
  await response.body?.cancel();
  return response.status;
}

if (import.meta.main) {
  const urls = candidates();
  console.log("Model discovery:", urls.length ? urls.join(" ") : "no changes");
  if (process.argv[2] === "--send" && urls.length) {
    try {
      const status = await notify(urls, process.env.INDEXNOW_KEY);
      console.log(status === 200 || status === 202 ? `IndexNow received ${urls.length} URLs (HTTP ${status}).`
        : `::warning::IndexNow did not accept the URLs (HTTP ${status}).`);
    } catch {
      // A network error may include the verification URL. Keep it out of the log.
      console.warn("::warning::IndexNow delivery unconfirmed. Check the deployed pages and site verification before retrying.");
    }
  }
}
