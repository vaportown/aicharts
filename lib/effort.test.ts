import { expect, test } from "bun:test";
import { effortSets } from "./effort-data";
import { effortUrl, requestedStep, steps, stepPrice } from "./effort";

test("each comparison stays within one benchmark, one model, and two tested settings", () => {
  expect(effortSets.map((s) => s.benchmark)).toEqual([
    "cursor-bench",
    "argo-bench",
    "game-bench",
    "roboflow",
    "ironbee",
  ]);
  for (const set of effortSets) {
    expect(set.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const model of set.models) {
      for (const step of steps(model)) {
        const url = new URL(effortUrl(set.benchmark, model.slug, step.id), "https://aicharts.io");
        expect(requestedStep(effortSets, url.searchParams)).toMatchObject({ set, model, step, invalid: false });
      }
    }
  }
  const defaultChoice = requestedStep(effortSets, new URLSearchParams());
  expect(defaultChoice.set.benchmark).toBe("cursor-bench");
  expect(defaultChoice.set.models.length).toBeGreaterThanOrEqual(12);
  const { step, set } = requestedStep(effortSets, new URLSearchParams("bench=argo-bench"));
  expect(step.points.toFixed(2)).toBe("3.62");
  expect(stepPrice(step.dollars)).toBe("$3.65");
  const argo = set.models.flatMap(steps);
  expect(argo.length).toBe(44);
  expect(argo.filter((s) => s.points < 0 && s.dollars > 0)).toHaveLength(4);
  const missing = requestedStep(effortSets, new URLSearchParams("bench=ironbee&release=gemini-4-neon&step=high-max"));
  expect(missing.invalid).toBe(true);
  expect(missing.set.benchmark).toBe("ironbee");
});
