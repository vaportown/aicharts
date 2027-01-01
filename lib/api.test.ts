import { describe, expect, test } from "bun:test";
import rawDataset from "../data/releases.json";
import { API_OBJECTS, type ApiObject } from "./api";
import { manifest } from "./manifest";
import type { ReleaseDataset } from "./types";

const dataset = rawDataset as unknown as ReleaseDataset;

const documented = (id: ApiObject["id"]) =>
  API_OBJECTS.find((o) => o.id === id)!.fields.map((f) => f.name);

/** Each distinct key order among the objects; keys in `inline` list their children as `parent.child`. */
function keyOrders(objects: readonly object[], inline: readonly string[] = []): string[][] {
  const seen = new Map<string, string[]>();
  for (const value of objects) {
    const names = Object.entries(value).flatMap(([key, child]) =>
      inline.includes(key) ? Object.keys(child as object).map((sub) => `${key}.${sub}`) : [key],
    );
    seen.set(names.join(), names);
  }
  return [...seen.values()];
}

describe("API reference", () => {
  const releases = dataset.releases;
  const cases: readonly (readonly [ApiObject["id"], readonly object[], readonly string[]])[] = [
    ["response", [dataset], []],
    ["release", releases, []],
    ["terminalBench", releases.flatMap((r) => (r.terminalBench ? [r.terminalBench] : [])), ["tokensPerTask"]],
    ["epoch", releases.flatMap((r) => r.epoch), []],
    ["gameBench", releases.flatMap((r) => r.gameBench ?? []), []],
    ["cursorBench", releases.flatMap((r) => r.cursorBench ?? []), []],
    ["pricing", releases.flatMap((r) => (r.pricing ? [r.pricing] : [])), []],
    ["source", dataset.sources, []],
  ];

  for (const [id, objects, inline] of cases) {
    test(`lists every ${id} field in the order the data has them`, () => {
      expect(objects.length).toBeGreaterThan(0);
      for (const order of keyOrders(objects, inline)) {
        const names = documented(id);
        const optional = id === "release" ? ["comparisonModifiedOn", "editorTurnModifiedOn"]
          : id === "cursorBench" ? ["sourceUrl"]
          : id === "pricing" ? ["promotional"] : [];
        expect(order).toEqual(names.filter(name => !optional.includes(name) || order.includes(name)));
      }
    });
  }

  test("documents each object once", () => {
    expect(new Set(API_OBJECTS.map((o) => o.id)).size).toBe(API_OBJECTS.length);
    expect(API_OBJECTS.map((o) => o.id).sort()).toEqual(cases.map(([id]) => id).sort());
  });
});

test("manifest identifies public snapshots and cost basis without collecting task data", () => {
  expect(manifest.explorerSnapshots.map(({ id, models, settings, unit }) => [id, models, settings, unit])).toEqual([
    ["argo-bench",16,60,"task"], ["roboflow",26,52,"sample"], ["ironbee",9,27,"PR"],
  ]);
  expect(manifest.terminalBench.unit).toBe("attempt");
  expect(manifest.releaseCatalog.checkedAt).toBe(dataset.checkedAt);
});
