import { expect, test } from "bun:test";
import { dataset } from "./catalog";
import { withBenchmarkSnapshots } from "./benchmark-snapshots";
import { explorerQuery, openingRelease, readExplorer } from "./explorer-state";

const data = withBenchmarkSnapshots(dataset);
const read = (q: string) => readExplorer(new URLSearchParams(q), data);
test("lab, context, superseded release, axis, and setting survive reload and Back", () => {
  const initial = read("release=gpt-6-2-astra&lab=openai&ctx=live&view=releases&bench=argo-bench&axis=tokens&effort=medium");
  expect(initial.warning).toBe("");
  expect(initial.state).toEqual({ selectedSlug: "gpt-6-2-astra", providerFilter: "openai", view: "releases",
    contextMode: "live", benchmark: "argo-bench", axis: "tokens", activeEffort: "medium" });
  const q = explorerQuery(initial.state, openingRelease(data.releases, initial.state.benchmark).slug);
  expect(read(q)).toEqual(initial);
  expect(read("axis=tokens").state.benchmark).toBe("terminal-bench");
});
test("invalid values preserve the rest of the selection", () => {
  const { state, warning } = read("lab=openai&release=gone&bench=terminal-bench&effort=impossible");
  expect(warning).toContain("release unavailable");
  expect(warning).toContain("effort");
  expect(state.benchmark).toBe("terminal-bench");
  expect(dataset.releases.find((r) => r.slug === state.selectedSlug)?.provider).toBe("openai");
  expect(read("lab=bad&release=gpt-6-luna").state.selectedSlug).toBe("gpt-6-luna");
  expect(read("lab=bad&lab=google&bench=__proto__").warning).toContain("Duplicate");
});
