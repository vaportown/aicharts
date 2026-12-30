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
import { computeSubscriptionAggregates, formatCompactUsd } from "./aggregate";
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

  test("accepts Trail basis strings with a sha256 digest without leaking the digest", () => {
    const fakeAccount = "b".repeat(64);
    const basisDigest = "c".repeat(64);
    const parsed = parseTrailQuotaWindows({
      basis: `models.dev/2026-12-13/standard-text-v1+sha256:${basisDigest}`,
      reset_drift_secs: 3600,
      windows: [
        {
          provider: "openai",
          account: fakeAccount,
          bucket: "weekly",
          plan: "promax",
          reset: 1_798_500_000,
          first_at: 1_798_000_000,
          first_used: 0,
          last_at: 1_798_200_000,
          last_used: 40,
          readings: 5,
          models: [{ provider: "openai", model: "gpt-6.3-astra", calls: 100, priced_calls: 100, fuel: 50000 }],
          priced_fuel: 50000,
          calls: 100,
          priced_calls: 100,
          unbound_calls: 0,
          complete_spans: 4,
          complete_movement_pp: 40,
          complete_priced_fuel: 50000,
        },
      ],
    });
    const labels = assignHarnessLabels({ schema: HARNESS_LABELS_SCHEMA, harnesses: [] }, parsed);
    const merged = mergeHarnessWindows(EMPTY_HARNESS_WINDOWS, parsed, labels);
    expect(merged.windows[0]?.rates).toBe("2026-12-13");
    expect(JSON.stringify(merged)).not.toContain(basisDigest);
    expect(() => assertAnonymous(merged, labels)).not.toThrow();

    expect(() =>
      parseTrailQuotaWindows({
        basis: "models.dev/2026-12-13/standard-text-v1+sha256:not-a-digest",
        reset_drift_secs: 3600,
        windows: [],
      }),
    ).toThrow("unexpected document");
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

  test("windows with the same reset hour use the latest reading, regardless of input order", () => {
    const first = {
      ...harnessWindowsDataset.windows[0]!, meter: "weekly", superseded: false, open: false,
      start: "2026-12-30", end: "2026-12-30", resetsAt: "2027-01-06T02:00Z",
      firstAt: "2026-12-30T01:46Z", lastAt: "2026-12-30T01:46Z", movementPp: 0, calls: 5, floorUsd: 0.16,
    };
    const last = {
      ...first, firstAt: "2026-12-30T01:50Z", lastAt: "2026-12-30T23:41Z",
      open: true, movementPp: 26, calls: 10294, floorUsd: 659.82,
    };
    for (const windows of [[first, last], [last, first]]) {
      const dataset = { ...EMPTY_HARNESS_WINDOWS, windows };
      expect(latestWeekly(dataset)).toEqual([last]);
      expect(latestMeasuredWeekly(dataset)).toEqual({ rows: [last], fellBackCount: 0 });
    }
    const empty = { ...first, resetsAt: "2027-01-07T02:00Z" };
    const earlier = { ...first, movementPp: 1 };
    expect(latestMeasuredWeekly({ ...EMPTY_HARNESS_WINDOWS, windows: [earlier, last, empty] }))
      .toEqual({ rows: [last], fellBackCount: 1 });
  });

  test("the primary model's percentage includes unpriced calls in the window total", () => {
    const window = {
      ...harnessWindowsDataset.windows[0]!,
      calls: 100,
      pricedCalls: 87,
      models: [
        { model: "gpt-6.3-astra", share: 1, calls: 87 },
        { model: "codex-auto-review", share: 0, calls: 13 },
      ],
    };
    expect(dominantModelParts(window).sharePct).toBe(87);
    const empty = { ...window, calls: 0, pricedCalls: 0, models: [{ model: "gpt-6.3-astra", share: 0, calls: 0 }] };
    expect(dominantModelParts(empty).sharePct).toBeNull();
  });

  test("sample labels and Codex floors follow the windows used in each estimate", () => {
    const window = {
      ...harnessWindowsDataset.windows[0]!,
      superseded: false, start: "2026-12-17", end: "2026-12-21",
      usedStart: 0, usedEnd: 25, cleanMovementPp: 25, cleanUsd: 100, floorUsd: 100,
    };
    const fable = {
      ...window, plan: "Claude Ultra", meter: "fable weekly",
      models: [{ model: "claude-fable-5-2", share: 1, calls: 1 }],
    };
    const codex = {
      ...window, provider: "Codex", plan: "ChatGPT Pro 200", meter: "weekly",
      models: [{ model: "gpt-6.3-astra", share: 1, calls: 1 }],
    };
    const before = computeSubscriptionAggregates({
      ...EMPTY_HARNESS_WINDOWS,
      windows: [{ ...fable, start: "2026-12-07", end: "2026-12-10" }, codex],
    });
    expect(before.find((a) => a.model === "claude-fable-5-2")?.sampleSummary).toBe("Full cap");
    const partial = before.find((a) => a.model === "gpt-6.3-astra")!;
    expect(partial.observedFloorMonthlyUsd).toBeNull();
    expect(partial.detailNote).not.toContain("$");

    const after = computeSubscriptionAggregates({
      ...EMPTY_HARNESS_WINDOWS,
      windows: [fable, { ...codex, usedEnd: 100, floorUsd: 700 }],
    });
    expect(after.find((a) => a.model === "claude-fable-5-2")?.sampleSummary).toBe("2 cycles · 125 pp");
    const full = after.find((a) => a.model === "gpt-6.3-astra")!;
    expect(full.observedFloorMonthlyUsd).toBe(3000);
    expect(full.detailNote).toContain("$3.0k");
  });

  test("aggregates produce clean monthly averages and honest error bars vs SemiAnalysis", () => {
    const aggs = computeSubscriptionAggregates(harnessWindowsDataset);
    expect(aggs.length).toBeGreaterThanOrEqual(6);
    for (const a of aggs) {
      expect(a.monthlyUsd).toBeGreaterThan(0);
      expect(a.lowMonthlyUsd).toBeGreaterThan(0);
      expect(a.lowMonthlyUsd).toBeLessThanOrEqual(a.monthlyUsd);
      expect(a.monthlyUsd).toBeLessThanOrEqual(a.highMonthlyUsd);
      expect(a.multiple).toBeCloseTo(a.monthlyUsd / a.feeUsd, 4);
      if (a.semiAnalysisMonthlyUsd != null) {
        expect(a.ratioToSemiAnalysis).toBeCloseTo(a.monthlyUsd / a.semiAnalysisMonthlyUsd, 4);
      }
    }

    const fable = aggs.find((a) => a.id === "claude-ultra-fable-5-2")!;
    expect(fable.ratioToSemiAnalysis!).toBeGreaterThan(0.8);
    expect(fable.ratioToSemiAnalysis!).toBeLessThan(1.0);

    const opus55 = aggs.find((a) => a.id === "claude-ultra-opus-5-5")!;
    const opus56 = aggs.find((a) => a.id === "claude-ultra-opus-5-6")!;
    // Early small-span Opus 5.6 sample must carry a wider relative error bar than multi-cycle Opus 5.5
    const rel55 = (opus55.highMonthlyUsd - opus55.lowMonthlyUsd) / opus55.monthlyUsd;
    const rel56 = (opus56.highMonthlyUsd - opus56.lowMonthlyUsd) / opus56.monthlyUsd;
    expect(rel56).toBeGreaterThan(rel55);
    expect(opus56.confidence).toBe("early");

    const codex62 = aggs.find((a) => a.id === "chatgpt-pro-200-gpt-6-2-astra")!;
    expect(codex62.ratioToSemiAnalysis!).toBeGreaterThan(2.0);
    expect(formatCompactUsd(23270)).toBe("$23.3k");
  });
});
