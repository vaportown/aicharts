import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import inventory from "../data/opencode-models.json";
import { verify } from "../scripts/sync-vapor";
import { builds, comparisons, defaultDevice, diskGiB, gib, requirements, reviewed, stable, stablePaid, vapor, type Device } from "./coding-models";

const matches = (change: Partial<Device>) => builds
  .filter((build) => !requirements(build, { ...defaultDevice, ...change }).length).map((build) => build.id);

test("setup accounts for tool access, memory, disk, and the pull reserve", () => {
  expect(matches({})).toEqual(["qwen3.5:9b", "qwen3.5:4b"]);
  expect(matches({ ram: 8, disk: 8 })).toEqual(["qwen3.5:4b"]);
  expect(matches({ ram: 64, disk: 7 })).toEqual([]);
  expect(matches({ task: "edit" })).toEqual([]);
  expect(matches({ task: "edit", ram: 32, disk: 23 })).toEqual([]);
  expect(matches({ task: "edit", ram: 32 })).toEqual(["muse-glimmer-1.5:30b"]);
  expect(diskGiB({ ...builds[0]!, downloadBytes: 30 * gib })).toBe(34);
});

test("a tag alone never promises edit access", () => {
  const muse = builds.find(reviewed)!;
  expect(muse.id).toBe("muse-glimmer-1.5:30b");
  const replaced = { ...muse, digest: "sha256:" + "a".repeat(64) };
  expect(reviewed(replaced)).toBe(false);
  expect(requirements(replaced, { ...defaultDevice, ram: 64, task: "edit" })).toEqual(["Read only"]);
  expect(reviewed({ ...muse, reviewDigests: undefined })).toBe(false);
});

test("every build has independent references to its checkpoint and publisher table", () => {
  for (const b of builds) {
    expect(b.digest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(b.minDiskBytes).toBeGreaterThanOrEqual(b.downloadBytes + 4 * gib);
    expect(comparisons.some((c) => c.results.some((r) => r.model === b.model))).toBe(true);
    expect(b).not.toHaveProperty("score");
  }
});

test("Vapor UI v0.1.15 and the reviewed OpenCode export match the pinned bytes", () => {
  verify();
  expect(() => verify(() => Buffer.from("changed"))).toThrow("Review the source");
});

test("the v0.8.28 stable route revisions stay pinned independently of any prerelease", () => {
  const routes: [string, string][] = stablePaid.map(r => [r.id, r.canonical] as [string, string]).sort();
  expect(createHash("sha256").update(JSON.stringify(routes)).digest("hex"))
    .toBe("2cbc48c70ecda8f7178c9caaa99468e8c9fa4a185fb170ad231e525a5fac471f");
  if (vapor.channel === "stable") {
    expect(vapor.version).toBe(stable.version);
    expect(vapor.source).toBe(stable.source);
    expect(routes).toEqual(inventory.paid.map(r => [r.id, r.canonical] as [string, string]).sort());
  }
});
