import { expect, test } from "bun:test";
import { catalog, pairSlug } from "./catalog";
import { compatible } from "./evidence";
import { editorTurnUsd, showsEditorTurn } from "./editor-turn";
import { studySlugs } from "./scenario";
import { PRICING } from "./test-fixtures";

const price = { ...PRICING, cachedInputPer1M: 0.075, inputPer1M: 1.5, outputPer1M: 7.5, maxInputTokens: 100_000 };

test("one cached turn charges only fresh tokens at the full input rate", () => {
  expect(editorTurnUsd(price)).toBeCloseTo(0.00675 + 0.015 + 0.0075, 8);
  expect(editorTurnUsd({ ...price, cachedInputPer1M: 0 })).toBeCloseTo(0.0225, 8);
  expect(editorTurnUsd({ ...price, cachedInputPer1M: null })).toBeNull();
  expect(editorTurnUsd({ ...price, maxInputTokens: 99_999 })).toBeNull();
  expect(editorTurnUsd({ ...price, maxInputTokens: null })).toBeNull();
  expect(editorTurnUsd(null)).toBeNull();
});

test("all study selections in either order reach an existing comparison with a turn example", () => {
  for (const first of studySlugs) for (const other of studySlugs) {
    if (first === other) continue;
    const pair = catalog.findPair(pairSlug(catalog.find(first)!, catalog.find(other)!))!;
    expect(compatible(pair.first.terminalBench!, pair.second.terminalBench!)).toBe(true);
    expect(showsEditorTurn(pair.first.slug, pair.second.slug)).toBe(true);
  }
  expect(showsEditorTurn("gpt-6-2-astra", "gpt-6-2-sol")).toBe(true);
  expect(showsEditorTurn("gpt-6-2-astra")).toBe(true);
  expect(showsEditorTurn("gemini-4-hydrogen", "gemini-3-5-flash-lite")).toBe(false);
  expect(showsEditorTurn("gpt-6-2-sol", "gpt-6-2-sol")).toBe(false);
});
