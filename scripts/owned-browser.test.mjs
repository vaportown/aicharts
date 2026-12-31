import { expect, test } from "bun:test";
import { browserPath, browserOptions } from "./owned-browser.mjs";

test("owned runs reject the installed Chrome and symlinks, and keep Playwright's default features", () => {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const test = "/cache/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
  const linux = "/cache/chromium-1243/chrome-linux64/chrome";
  for (const path of [test, linux]) expect(browserPath(path, path)).toBe(path);
  for (const [path, actual] of [[chrome, chrome], [test, chrome], [linux, "/usr/bin/chrome"]])
    expect(() => browserPath(path, actual)).toThrow();
  const source = 'disabledFeatures = ["Existing","PaintHolding"].filter(Boolean); "--disable-features=" + disabledFeatures.join(",")';
  expect(browserOptions(source)).toEqual({
    headless: true, ignoreDefaultArgs: ["--disable-features=Existing,PaintHolding"],
    args: ["--mute-audio", "--disable-features=Existing,PaintHolding,MacAppCodeSignClone"],
  });
  for (const invalid of ["", source + source, source.replace('"Existing"', "dynamic()")])
    expect(() => browserOptions(invalid)).toThrow();
});
