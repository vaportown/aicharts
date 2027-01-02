import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { GET as api } from "@/app/api/models/route";
import { GET as releaseApi } from "@/app/api/releases/route";
import { GET as rss } from "@/app/models/feed.xml/route";
import { GET as llms } from "@/app/llms.txt/route";
import ModelPage, { generateMetadata, generateStaticParams } from "@/app/(catalog)/models/[slug]/page";
import ModelsPage from "@/app/(catalog)/models/page";
import sitemap from "@/app/sitemap";
import { catalog, SITE_URL } from "./catalog";
import { builds, localPath, paidRoute, prereleasePaid, stablePaid, vapor } from "./coding-models";
import { listings } from "./listings";
import { modelIndex, models, indexListing, indexRelease, listingGrade, modelPath } from "./model-index";

test("every model has one static canonical page, evidence, matching dates and a discoverable link", async () => {
  const paths = generateStaticParams().map(({ slug }) => modelPath(slug));
  const dates = new Map(sitemap().map(({ url, lastModified }) => [url, lastModified]));
  expect(new Set(paths).size).toBe(listings.length + catalog.releases.length);
  expect(dates.get(SITE_URL + localPath)).toBe(vapor.reviewedOn);
  const index = renderToStaticMarkup(ModelsPage());
  expect(index).toContain("<code>vapor --version</code>");
  expect(index).toContain("<code>vapor opencode status</code>");
  const feed = await rss().text();
  const answers = await llms().text();
  expect(feed).toBe(await rss().text());
  expect(feed.match(/<item>/g)).toHaveLength(models.length);
  for (const model of models) {
    const path = modelPath(model.slug);
    const params = Promise.resolve({ slug: model.slug });
    const metadata = await generateMetadata({ params });
    const body = renderToStaticMarkup(await ModelPage({ params }));
    const scripts = [...body.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map(m => JSON.parse(m[1]!));
    const page = scripts.filter(s => s["@type"] === "WebPage");
    expect(page).toHaveLength(1);
    expect(page[0]).toMatchObject({ url: model.url, name: model.name, dateModified: model.modifiedOn, description: model.summary });
    expect(metadata.description).toEqual(model.summary);
    expect(metadata.alternates?.canonical).toBe(path);
    expect(model.url).toBe(SITE_URL + path);
    expect(paths).toContain(path);
    expect(index).toContain(`href="${path}"`);
    expect(body).toContain(`dateTime="${model.modifiedOn}"`);
    expect(dates.get(model.url)).toBe(model.status === "unconfirmed" ? undefined : model.modifiedOn);
    expect(feed.split(`<link>${model.url}</link>`)).toHaveLength(2);
    if (model.status === "listed" || model.status === "current") expect(answers).toContain(model.url);
    if (model.terminalBench) expect(body).toContain(`href="${model.terminalBench.source}"`);
    if (model.openCode) expect(body).toContain("<code>vapor --version</code>");
    if (model.kind === "listing") {
      expect(body).toContain(`href="${model.sources.modelsDev}"`);
      expect(body).toContain(`href="${model.sources.openRouter}"`);
      expect(body.includes("no reviewed Terminal-Bench run")).toBe(!model.terminalBench);
      expect(body).not.toContain('href="/compare/');
    } else {
      expect(body.includes('id="cursor-settings"')).toBe(model.settings.cursor.length > 0);
      expect(body.includes('id="game-settings"')).toBe(model.settings.game.length > 0);
    }
  }
}, 20_000);

test("versioned choices link once per revision, and publisher scores stay separate from installed builds", async () => {
  const result = api();
  expect(result.headers.get("Access-Control-Allow-Origin")).toBe("*");
  expect(await result.json()).toEqual(JSON.parse(JSON.stringify(modelIndex)));
  for (const [channel, expected] of [["stable", stablePaid], ["prerelease", prereleasePaid]] as const) {
    const live = models.flatMap(m => m.openCode?.[channel] ? [m.openCode.canonical] : []);
    const withdrawn = listings.filter(r => r.status === "unconfirmed").map(r => r.canonical);
    expect(live.sort()).toEqual(expected.map(m => m.canonical).filter(c => !withdrawn.includes(c)).sort());
  }
  expect(modelIndex.vapor.localOpenCodeRuns).toEqual([]);
  expect(modelIndex.vapor.builds.map(b => b.id)).toEqual(builds.map(b => b.id));
  expect(modelIndex.vapor.builds.filter(b => b.editWithReview).map(b => b.id)).toEqual(["muse-glimmer-1.5:30b"]);
  const legacy = releaseApi();
  const raw = await legacy.text();
  expect(Buffer.byteLength(raw)).toBeLessThan(2 * 1024 * 1024);
  expect(JSON.parse(raw)).toEqual(catalog.dataset);
});

test("a new revision cannot inherit an entry, a paid suggestion, or an unverified score", () => {
  const zero = listings.find(r => r.slug === "inkling")!;
  expect(listingGrade(zero)).toMatchObject({ version: "4.1", successes: 0, accuracy: 0, trials: 330 });
  expect(listingGrade({ ...zero, modelsDevId: "thinkingmachines/inkling-2" })).toBeNull();
  const moved = { ...zero, canonical: "thinkingmachines/inkling-20261230" };
  expect(listingGrade(moved)).toBeNull();
  const routed = listings.find(r => paidRoute(r))!;
  expect(paidRoute(routed)).not.toBeNull();
  expect(paidRoute({ ...routed, canonical: routed.canonical.replace(/\d{8}$/, "20261230") })).toBeNull();
  const archived = indexListing({ ...routed, status: "unconfirmed" });
  expect(archived.openCode).toBeNull();
  expect(archived.summary).toContain("unconfirmed");
  expect(archived.pricing.asOf).toBe(routed.asOf);
  expect(archived.url).toBe(indexRelease({ ...catalog.releases[0]!, slug: routed.slug }).url);
});

test("retiring a Vapor OpenCode route advances the model page, sitemap, and RSS date instead of regressing", async () => {
  const dates = new Map(sitemap().map(({ url, lastModified }) => [url, lastModified]));
  const items = [...(await rss().text()).matchAll(/<item>[\s\S]*?<\/item>/g)].map(m => m[0]);
  for (const slug of ["deepseek-v4-1-flash-1214", "kimi-k3", "inkling", "minimax-m3"]) {
    const model = models.find(m => m.slug === slug)!;
    expect(model.openCode).toBeNull();
    expect(model.modifiedOn >= "2027-01-01").toBe(true);
    expect(dates.get(model.url)).toBe(model.modifiedOn);
    const item = items.find(entry => entry.includes(`<link>${model.url}</link>`));
    expect(item).toContain(`<dc:date>${model.modifiedOn}</dc:date>`);
  }
});
