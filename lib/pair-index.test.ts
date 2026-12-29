import { describe, expect, test } from "bun:test";
import { catalog, isComparable } from "./catalog";
import { indexPairs, pathsFor } from "./pair-index";

const pairs = catalog.pairs.filter(isComparable);
const index = indexPairs(catalog.releases, pairs);

describe("comparison picker index", () => {
  test("leads to every listed comparison from either model, and to no other page", () => {
    const paths = new Map(catalog.releases.map(({ slug }) => [slug, pathsFor(slug, catalog.releases, index)]));
    for (const { slug, first, second } of pairs) {
      expect(paths.get(first.slug)!.get(second.slug)).toBe(`/compare/${slug}`);
      expect(paths.get(second.slug)!.get(first.slug)).toBe(`/compare/${slug}`);
    }
    expect([...paths.values()].reduce((sum, own) => sum + own.size, 0)).toBe(pairs.length * 2);
  });

  test("offers nothing before a model is chosen", () => {
    expect(pathsFor("", catalog.releases, index).size).toBe(0);
  });

  test("names each page by position alone", () => {
    expect(index.flat()).toHaveLength(pairs.length);
    expect(JSON.stringify(index)).toMatch(/^[\d,[\]]+$/);
  });

  test("refuses a pair whose model is missing from the list", () => {
    expect(() => indexPairs(catalog.releases.slice(1), catalog.pairs)).toThrow("outside the list");
  });
});
