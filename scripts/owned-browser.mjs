import { readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { chromium } from "playwright-core";

const core = dirname(createRequire(import.meta.url).resolve("playwright-core/package.json"));

export function browserPath(path, resolved) {
  // Only the full pinned Playwright build. Reject overrides that resolve through symlinks.
  if (resolve(path) !== resolved || !/\/chromium-\d+\/(?:chrome-linux(?:64)?\/chrome|chrome-mac-(?:arm64|x64)\/Google Chrome for Testing\.app\/Contents\/MacOS\/Google Chrome for Testing)$/.test(resolved)) {
    throw new Error("Install the pinned Chromium with bunx --no-install playwright-core install chromium");
  }
  return resolved;
}

// Chromium honors the last feature switch. Replace Playwright's switch with one merged list.
export function browserOptions(bundle) {
  const lists = [...bundle.matchAll(/\bdisabledFeatures = \[([^\]]*)\]\.filter\(Boolean\);/g)];
  if (lists.length !== 1 || bundle.split('"--disable-features="').length !== 2 ||
      !bundle.includes('"--disable-features=" + disabledFeatures.join(",")')) throw new Error("Review Playwright's feature switches");
  const raw = lists[0][1].replace(/\/\/[^\n]*/g, "").trim().replace(/,$/, "");
  const names = JSON.parse("[" + raw + "]");
  if (!names.length || !names.every(s => typeof s === "string" && /^[A-Za-z0-9_]+$/.test(s))) throw new Error("Unexpected Chromium feature list");
  const flags = new Set([...names, "PaintHolding", "MacAppCodeSignClone"]);
  return {
    headless: true,
    ignoreDefaultArgs: [`--disable-features=${names.join(",")}`],
    args: ["--mute-audio", `--disable-features=${[...flags].join(",")}`],
  };
}

export async function launchBrowser() {
  const path = chromium.executablePath();
  const executablePath = browserPath(path, realpathSync(path));
  const options = browserOptions(readFileSync(join(core, "lib/coreBundle.js"), "utf8"));
  const browser = await chromium.launch({ ...options, executablePath });
  console.log("Using", executablePath, "Chromium", browser.version());
  return browser;
}
