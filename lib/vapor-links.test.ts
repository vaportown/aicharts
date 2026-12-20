import { expect, test } from "bun:test";
import { catalog } from "./catalog";
import { vaporActions, vaporLinks } from "./vapor-links";

test("no substitution or private input crosses domains", () => {
  const urls = catalog.pairs.map(({ first, second }) => {
    const { rates, price } = vaporLinks(first.slug, second.slug, "pair");
    if (rates) expect(Object.fromEntries(new URL(rates).searchParams)).toEqual({
      model: first.slug, vs: second.slug, metric: "warmTurn", from: "aicharts", placement: "pair",
    });
    if (price) {
      expect(Object.fromEntries(new URL(price).searchParams)).toEqual({
        model: first.slug, from: "aicharts", placement: "pair",
      });
      expect(vaporLinks(second.slug, first.slug, "pair").price).toBeTruthy();
    }
    return { rates, price };
  });
  expect(urls.filter((x) => x.rates).length).toBe(66);
  for (const input of ["unknown", "constructor", "&budget=100", "gemini-3-5-flash-lite"]) {
    expect(vaporLinks("gpt-6-2-sol", input, "pair")).toEqual({ rates: null, price: null });
  }
});

test("each impression and click uses the actual calculator model, including the second link", () => {
  const left = catalog.find("gemini-4-neon")!;
  const right = catalog.find("gpt-6-2-sol")!;
  const actions = vaporActions(left, right, "study");
  expect(actions.map(a => a.kind)).toEqual(["rates", "calculator", "calculator"]);
  for (const action of actions) {
    expect(new URL(action.url).searchParams.get("model")).toBe(action.first);
    expect(action.other).toBe(action.first === left.slug ? right.slug : left.slug);
  }
  expect(actions[2]!.first).toBe(right.slug);
});
