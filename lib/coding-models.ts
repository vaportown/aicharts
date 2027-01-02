import inventory from "@/data/opencode-models.json";
import type { ModelRelease } from "./types";
import type { Listing } from "./listings";

export type VaporChannel = "stable" | "prerelease";

// Mirrors Vapor’s versioned setup suggestions. It never grants permission to start a session.
export const vapor: Readonly<{
  version: string;
  channel: VaporChannel;
  reviewedOn: string;
  source: string;
  setup: string;
}> = {
  version: "0.8.28",
  channel: "stable",
  reviewedOn: "2027-01-01",
  source: "https://github.com/vaportown/vapor/releases/tag/v0.8.28",
  setup: "https://vapor.town/docs#opencode",
};

export const localPath = "/models/local";

// Stable v0.8.28 ships the reviewed opencode-models.json export directly.
// Keep stablePaid explicit so a future prerelease edit cannot alter the stable snapshot.
export const stable = {
  version: "0.8.28",
  source: "https://github.com/vaportown/vapor/releases/tag/v0.8.28",
} as const;
export const stablePaid = [
  { id: "mistralai/mistral-5-flash", name: "Mistral 5 Flash", canonical: "mistralai/mistral-5-flash-20261217" },
  { id: "moonshotai/kimi-k3.1-pro", name: "Kimi K3.1 Pro", canonical: "moonshotai/kimi-k3.1-pro-20261023" },
  { id: "z-ai/glm-5.4", name: "GLM 5.4", canonical: "z-ai/glm-5.4-20261202" },
  { id: "qwen/qwen4-35b-a3b", name: "Qwen4 35B A3B", canonical: "qwen/qwen4-35b-a3b-20261203" },
  { id: "z-ai/glm-5.3-flash", name: "GLM 5.3 Flash", canonical: "z-ai/glm-5.3-flash-20260826" },
  { id: "xiaomi/mimo-v2.6-pro", name: "MiMo V2.6 Pro", canonical: "xiaomi/mimo-v2.6-pro-20260921" },
  { id: "meta/muse-glimmer-1.5", name: "Muse Glimmer 1.5", canonical: "meta/muse-glimmer-1.5-20261218" },
] as const;
export const prereleasePaid = vapor.channel === "prerelease" ? inventory.paid : [];
export const paidChoices = [...new Map([...stablePaid, ...prereleasePaid].map(route => [route.canonical, route])).values()];

// These are reviewed cross-references. Lab launch dates can differ from the day
// OpenRouter listed a route. A new canonical route needs its own review.
const releaseRoutes = new Map([
  ["moonshot:kimi-k3-1-pro", "moonshotai/kimi-k3.1-pro-20261023"],
  ["zai:glm-5-4", "z-ai/glm-5.4-20261202"],
  ["zai:glm-5-3-flash", "z-ai/glm-5.3-flash-20260826"],
  ["qwen:qwen4-35b-a3b", "qwen/qwen4-35b-a3b-20261203"],
]);

// Dates when a model stopped appearing in Vapor's OpenCode suggestions so its page date
// advances when that section disappears and never moves backwards.
const retiredRouteDates: Readonly<Record<string, string>> = {
  "deepseek-v4-1-flash-1214": "2027-01-01",
  "kimi-k3": "2027-01-01",
  "inkling": "2027-01-01",
  "minimax-m3": "2027-01-01",
};

export function paidRoute(r: ModelRelease | Listing) {
  const pick = "provider" in r
    ? paidChoices.find(p => p.canonical === releaseRoutes.get(`${r.provider}:${r.slug}`))
    : paidChoices.find(p => r.status === "listed" && p.id === r.openRouterId && p.canonical === r.canonical);
  if (!pick) return null;
  return {
    ...pick,
    stable: stablePaid.some(p => p.canonical === pick.canonical),
    prerelease: prereleasePaid.some(p => p.canonical === pick.canonical),
  };
}

export function paidRouteDate(r: ModelRelease | Listing): string {
  if (paidRoute(r)) return vapor.reviewedOn;
  return retiredRouteDates[r.slug] ?? "";
}
export const gib = 1024 ** 3;
export type Task = "read" | "edit";
export type Device = Readonly<{ task: Task; ram: number; disk: number }>;
export const defaultDevice: Device = { task: "read", ram: 16, disk: 24 };

// The digest names the observed llama.cpp manifest, not every build behind the moving tag.
// Scores belong to publisher comparisons below. No setup inherits a publisher's score.
const checkpoints: Record<string, { model: string; card: string; digest: string }> = {
  "muse-glimmer-1.5:30b": {
    model: "meta/muse-glimmer-1.5", card: "meta-models/Muse-Glimmer-1.5-30B",
    digest: "sha256:3f2693b5ab12fd2daa553a1ea6f1866cde3c0e3687283c31a637ffdff82e2edf",
  },
  "qwen3.5:9b": {
    model: "alibaba/qwen3.5-9b", card: "Qwen/Qwen3.5-9B",
    digest: "sha256:56671c2ab9385f9cfcb404638e32cd62d88e3501d44822208363c010179a3c90",
  },
  "qwen3.5:4b": {
    model: "alibaba/qwen3.5-4b", card: "Qwen/Qwen3.5-4B",
    digest: "sha256:d8b0f5e9760cd1682034f292d7ef72ec46f432149be0df7574bf2d6e92e38c04",
  },
};

export const builds = inventory.local.map((pick) => {
  const card = checkpoints[pick.id];
  if (!card || !/^[a-z0-9.-]+:[a-z0-9.-]+$/.test(pick.id)) throw new Error("Review the new Ollama build");
  return {
    ...pick, model: card.model, digest: card.digest, runner: "llama.cpp",
    weights: `https://huggingface.co/${card.card}`,
    registry: `https://ollama.com/library/${pick.id}`,
  };
});
export type Build = (typeof builds)[number];

export function reviewed(build: Build): boolean {
  return build.tools === "review" && !!build.reviewDigests?.includes(build.digest);
}

export const download = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`;
export const diskGiB = (build: Build) => Math.ceil(Math.max(build.minDiskBytes, build.downloadBytes + 4 * gib) / gib);

export function requirements(build: Build, { task, ram, disk }: Device): string[] {
  const missing = [];
  if (task === "edit" && !reviewed(build)) missing.push("Read only");
  if (ram * gib < build.minRamBytes) missing.push(build.ramLabel);
  if (disk < diskGiB(build)) missing.push(`${diskGiB(build)} GiB free`);
  return missing;
}

export const comparisons = [
  {
    benchmark: "LiveCodeBench", version: "v6", task: "Code generation", publisher: "Qwen",
    source: "https://huggingface.co/Qwen/Qwen3.5-4B/blob/851bf6e806efd8d0a36b00ddf55e13ccb7b8cd0a/README.md#benchmark-results",
    effort: null, agent: null,
    results: [
      { model: "alibaba/qwen3.5-9b", name: "Qwen 3.5 9B", score: 65.6 },
      { model: "alibaba/qwen3.5-4b", name: "Qwen 3.5 4B", score: 55.8 },
    ],
  },
  {
    benchmark: "Terminal-Bench", version: "4.1", task: "Terminal tasks", publisher: "Meta, citing Artificial Analysis",
    source: "https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B/blob/4bc2b4050e6e7ea0d989131dbe55d7eb5b1a72aa/README.md#benchmarks",
    effort: "xhigh", agent: null,
    results: [
      { model: "meta/muse-glimmer-1.5", name: "Muse Glimmer 1.5", score: 34.9 },
      { model: "alibaba/qwen4-35b-a3b", name: "Qwen4 35B A3B", score: 21.2 },
    ],
  },
] as const;
