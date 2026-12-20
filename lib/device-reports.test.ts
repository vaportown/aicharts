import { expect, test } from "bun:test";
import { deviceAnswers, reportFor, reports, sourceFor } from "./device-reports";
import { measuredMemory } from "./local-hardware-format";

test("Galaxy S26 Ultra separates app-reported fields, process memory, and working set", () => {
  const answers = deviceAnswers(reportFor("android/samsung-galaxy-s26-ultra")!);
  const [speech, synthesis, text] = answers;
  expect(speech?.result).toBe("633 ms per utterance");
  expect(speech?.conditions).toContain("160 utterances");
  expect(synthesis?.conditions).toContain("First audio timing is unavailable");
  expect(text?.result).toBe("13.85 tok/s");
  expect(text?.conditions).toContain("1,327 ms");
  expect(text?.run.values.memoryMB).toBe(42);
  expect(measuredMemory(text!.run, text!.suite.id)).toBeNull();
  expect(measuredMemory(synthesis!.run, synthesis!.suite.id)?.kind).toBe("Peak process PSS");
});

test("each task example cites a run on this device and keeps missing timings out", () => {
  for (const report of reports) {
    for (const { run, suite, result, conditions, question } of deviceAnswers(report)) {
      expect(report.groups.get(suite)).toContain(run);
      expect(sourceFor(suite,run)).toMatch(/^https?:/);
      expect(result + conditions).not.toMatch(/undefined|NaN/);
      if (question === "Hear the first audio") expect(run.values.firstAudio).toBeDefined();
      if (suite.id === "tokforge-mobile") expect(measuredMemory(run, suite.id)).toBeNull();
    }
  }
});
