import { describe, expect, test } from "bun:test";
import {
  EMPTY_HARNESS_WINDOWS,
  HARNESS_LABELS_SCHEMA,
  assertAnonymous,
  assignHarnessLabels,
  harnessLetter,
  mergeHarnessWindows,
  parseTrailQuotaWindows,
  publicModelName,
} from "./harness-windows";
import { dominantModelParts, harnessWindowsDataset, latestMeasuredWeekly, latestWeekly, providerSummaryCards } from "./report";
import { meterFields, readMeter, thirtyDays, usd, weeklyProjection } from "./weekly-meter";

describe("subscription weekly meter calculator", () => {
  test("projects full weekly meter and 30-day API value accurately", () => {
    const p = weeklyProjection({ start: 0.08, end: 4.28, apiUsd: 82.96, feeUsd: 200 });
    expect(p.points).toBe(4.2);
    expect(p.perPoint).toBeCloseTo(19.75238, 4);
    expect(p.monthUsd).toBeCloseTo(thirtyDays(p.fullUsd), 6);
    expect(usd(p.perPoint, 2)).toBe("$19.75");
  });

  test("rejects interrupted, reversed, or out-of-range meter inputs", () => {
    const valid = meterFields({ start: 0, end: 100, apiUsd: 2076, feeUsd: 200 });
    expect(readMeter(valid, false).result?.fullUsd).toBe(2076);
    expect(readMeter(valid, true).error).toContain("same weekly window");
    expect(readMeter({ ...valid, start: "80", end: "40" }, false).field).toBe("end");
    expect(readMeter({ ...valid, feeUsd: "0" }, false).field).toBe("feeUsd");
  });
});

describe("harness windows anonymization and dataset invariants", () => {
  test("scrubs arbitrary model strings and never leaks 64-hex account digests", () => {
    expect(publicModelName("claude-opus-5-6")).toBe("claude-opus-5-6");
    expect(publicModelName("gpt-6.3-astra")).toBe("gpt-6.3-astra");
    expect(publicModelName("arn:aws:bedrock:us-east-1:123456789012:inference-profile/x")).toBe("other");
    expect(harnessLetter(0)).toBe("A");
    expect(harnessLetter(26)).toBe("AA");

    const fakeHash = "a".repeat(64);
    const parsed = parseTrailQuotaWindows({
      basis: "models.dev/2026-12-23/v1",
      reset_drift_secs: 3600,
      windows: [
        {
          provider: "anthropic",
          account: fakeHash,
          bucket: "weekly",
          plan: "max_20x",
          reset: 1_798_500_000,
          first_at: 1_798_000_000,
          first_used: 0,
          last_at: 1_798_200_000,
          last_used: 60,
          readings: 12,
          models: [{ provider: "anthropic", model: "claude-opus-5-6", calls: 500, priced_calls: 500, fuel: 120000 }],
          priced_fuel: 120000,
          calls: 500,
          priced_calls: 500,
          unbound_calls: 0,
          complete_spans: 11,
          complete_movement_pp: 60,
          complete_priced_fuel: 120000,
        },
      ],
    });
    const labels = assignHarnessLabels({ schema: HARNESS_LABELS_SCHEMA, harnesses: [] }, parsed);
    expect(labels.harnesses[0]?.label).toBe("Claude A");
    const merged = mergeHarnessWindows(EMPTY_HARNESS_WINDOWS, parsed, labels);
    expect(() => assertAnonymous(merged, labels)).not.toThrow();
    expect(merged.windows[0]?.estimate).toBe("qualifies");
    expect(merged.windows[0]?.estimateUsd).toBe(2000);
  });

  test("committed harness-windows dataset validates cleanly and powers all 3 provider cards", () => {
    expect(() => assertAnonymous(harnessWindowsDataset)).not.toThrow();
    expect(harnessWindowsDataset.windows.length).toBeGreaterThan(0);
    expect(latestWeekly(harnessWindowsDataset).length).toBeGreaterThan(0);
    const measured = latestMeasuredWeekly(harnessWindowsDataset);
    expect(measured.rows.length).toBeGreaterThan(0);
    for (const row of measured.rows) {
      expect(row.movementPp).toBeGreaterThan(0);
      expect(row.calls).toBeGreaterThan(0);
      expect(row.floorUsd ?? 0).toBeGreaterThan(0);
    }
    const model = dominantModelParts(measured.rows[0]!);
    expect(model.label).not.toBe("—");
    expect(providerSummaryCards(harnessWindowsDataset).map((c) => c.meta.slug)).toEqual([
      "claude",
      "codex",
      "antigravity",
    ]);
  });
});
