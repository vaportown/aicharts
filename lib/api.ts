import { SITE_URL } from "./catalog";

/** The release data endpoint. `/api` documents it from the lists below. */
export const RELEASES_PATH = "/api/releases";
export const RELEASES_URL = SITE_URL + RELEASES_PATH;

/** Headers the endpoint sends; the API page quotes them. */
export const RELEASES_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Cache-Control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
} as const;

export type ApiField = Readonly<{ name: string; type: string; about: string }>;

export type ApiObject = Readonly<{
  id: "response" | "release" | "terminalBench" | "epoch" | "gameBench" | "cursorBench" | "pricing" | "source";
  caption: string;
  fields: readonly ApiField[];
}>;

const field = (name: string, type: string, about: string): ApiField => ({ name, type, about });

/**
 * Every field in the response, in the order the JSON lists them. A unit test
 * compares these names with the published data, so a new field fails the
 * check until it is documented here.
 */
export const API_OBJECTS: readonly ApiObject[] = [
  {
    id: "response",
    caption: "The response",
    fields: [
      field(
        "schemaVersion",
        "number",
        "Currently 2. It goes up when a field is renamed, removed or changes meaning; new fields can appear without a change.",
      ),
      field("updatedAt", "string", "When the data last changed, as an ISO 8601 time in UTC."),
      field("checkedAt", "string", "Last recorded successful check of the release sources in UTC. Separate from the board review."),
      field("snapshotDate", "string", "The UTC day of that change, YYYY-MM-DD."),
      field("sources", "array", "Dataset licenses and credits. Direct CursorBench settings carry their own sourceUrl."),
      field("releases", "array", "One item per model, newest release first."),
    ],
  },
  {
    id: "release",
    caption: "Each item in releases",
    fields: [
      field("slug", "string", "Stable id, also the model's page: /models/{slug}."),
      field("name", "string", "Display name, such as Claude Opus 5.5."),
      field("provider", "string", "anthropic, openai, google, deepseek, moonshot, zai, qwen, or xai."),
      field("releaseDate", "string", "Launch day, YYYY-MM-DD."),
      field("modifiedOn", "string", "Last material change to this catalog record, YYYY-MM-DD."),
      field(
        "pageModifiedOn",
        "string",
        "Last change to facts on its model page, YYYY-MM-DD. Changes beyond the displayed precision of coding results move only modifiedOn.",
      ),
      field("comparisonModifiedOn", "optional string", "Last change excluding the cached input rate and coding settings, YYYY-MM-DD. Omitted when it matches pageModifiedOn."),
      field("editorTurnModifiedOn", "optional string", "Date for comparisons that price a cached editor turn, YYYY-MM-DD. Present when later than comparisonModifiedOn."),
      field("deprecated", "boolean", "true once a newer release in the same line has come out."),
      field("supersededOn", "string or null", "The day that newer release came out; null while the model is current."),
      field("openWeight", "boolean", "true when the lab publishes downloadable weights (from OpenRouter, models.dev or the lab's own page)."),
      field("announcementUrl", "string or null", "The lab's launch post or model page."),
      field("pricing", "object or null", "The lab's list API prices, with their source; null when no source has one."),
      field("terminalBench", "object or null", "Its selected Terminal-Bench 4.1 run; null when it has none on the current grade."),
      field("epoch", "array", "Its Epoch AI scores; empty when Epoch has none."),
      field("gameBench", "array", "Its DuelLab GameBench 2 results in effort order; empty when no setting has complete results."),
      field("cursorBench", "array", "Its CursorBench results in effort order. A sourceUrl identifies a setting from Cursor directly."),
    ],
  },
  {
    id: "terminalBench",
    caption: "terminalBench: one run on the Terminal-Bench leaderboard",
    fields: [
      field("version", "string", "The dataset version the trials were graded on, such as 4.1."),
      field("agent", "string", "The coding agent that drove the model, such as Claude Code or Codex."),
      field("agentVersion", "string or null", "The agent's version."),
      field("agentUrl", "string or null", "The agent's home page."),
      field("effort", "string or null", "Reasoning setting: none, minimal, low, medium, high, xhigh or max."),
      field("accuracy", "number", "Percent of trials passed."),
      field("ci95", "number or null", "Half width of the 95% confidence interval, in points."),
      field("trials", "number", "Trials graded: every task, at least five times."),
      field("successes", "number", "Trials passed."),
      field(
        "costPerTaskUsd",
        "number or null",
        "The leaderboard total divided by attempts in US dollars. Null if absent or disputed. Read costStatus before comparing.",
      ),
      field("tokensPerTask.total", "number", "All tokens per trial, input included; 0 when the run reported none."),
      field("tokensPerTask.output", "number", "Output tokens per trial; 0 when the run reported none."),
      field("minutesPerTask", "number or null", "Average wall-clock minutes per trial."),
      field("sourceUrl", "string", "Pinned GitHub submission. Its score can predate the published grade."),
      field("gradeUrl", "string or null", "Official leaderboard entry for reviewed runs; null before board review."),
      field("reviewedOn", "string or null", "Day the board and its public trial tables were compared; null before board review."),
      field("originalVersion", "string", "Original grade. A change in grader does not add new attempts."),
      field("originalSuccesses", "number", "Passes under the original grade."),
      field("pricedTrials", "number", "Trials showing an individual price in the public table."),
      field("reportedCostUsd", "number or null", "Reported total cost. Can differ from the public line items."),
      field("visibleCostUsd", "number", "Sum of visible prices rounded by the publisher. Missing entries are unknown."),
      field("costStatus", "string", "complete, partial, conflict, absent, or unreviewed. Only complete reconciles to all line items within rounding."),
      field("tableSuccesses", "number or null", "Visible passes before any board adjustment; null before board review."),
    ],
  },
  {
    id: "epoch",
    caption: "Each item in epoch: one Epoch AI score",
    fields: [
      field("benchmark", "string", "mirrorCode, gpqaDiamond or frontierMath."),
      field("effort", "string or null", "The setting Epoch ran; null for the default or when Epoch did not record one."),
      field("score", "number", "Percent, 0 to 100."),
      field("stderr", "number or null", "Standard error, in points."),
      field("runOn", "string or null", "The day Epoch started the run, YYYY-MM-DD."),
    ],
  },
  {
    id: "gameBench",
    caption: "Each item in gameBench: one GameBench 2 setting",
    fields: [
      field("effort", "string", "The reasoning setting, such as low, medium, high or xhigh."),
      field("score", "number", "DuelLab's 0–100 score for programs competing against a shared reference field."),
      field("costPerProgramUsd", "number", "Mean cost in US dollars to generate a player program for one game, including retries."),
      field("costBasis", "string", "How DuelLab measured the cost, such as Standard list-price estimate."),
    ],
  },
  {
    id: "cursorBench",
    caption: "Each item in cursorBench: one CursorBench setting",
    fields: [
      field("effort", "string", "The reasoning setting, such as low, medium, high, xhigh or max."),
      field("score", "number", "Pass rate on real multi-file IDE coding sessions, 0 to 100."),
      field("costPerTaskUsd", "number", "Mean API cost per task in US dollars."),
      field("tokensPerTask", "number", "Mean output tokens per task."),
      field("stepsPerTask", "number or null", "Mean agent steps per task."),
      field("sourceUrl", "optional string", "Cursor’s publication for a setting the archive has yet to report."),
    ],
  },
  {
    id: "pricing",
    caption: "pricing: the lab's list API prices",
    fields: [
      field(
        "inputPer1M",
        "number",
        "US dollars per million input tokens. Off-peak when peak is set, and for short inputs when long ones cost more.",
      ),
      field("outputPer1M", "number", "US dollars per million output tokens, on the same terms."),
      field("cachedInputPer1M", "number or null", "US dollars per million cached input tokens, on the same terms."),
      field("maxInputTokens", "number or null", "The longest input the model accepts, in tokens."),
      field(
        "peak",
        "object or null",
        "inputPer1M, outputPer1M and cachedInputPer1M at the lab's peak hours; null when it has one price all day.",
      ),
      field(
        "source",
        "string",
        "litellm, models-dev or openrouter, as in sources, or lab for a price read on the lab's own page. Only openrouter prices aren't the lab's: they belong to the host OpenRouter lists first.",
      ),
      field("sourceUrl", "string or null", "The page a lab price was read from; null for the others."),
      field(
        "asOf",
        "string or null",
        "The last recorded day the price was confirmed, YYYY-MM-DD; null while a source in sources still lists it.",
      ),
      field("promotional", "optional boolean", "True for a temporary beta rate."),
    ],
  },
  {
    id: "source",
    caption: "Each item in sources",
    fields: [
      field("id", "string", "gamebench-2, terminal-bench, epoch-ai, litellm, openrouter or models-dev."),
      field("name", "string", "The source's name."),
      field("url", "string", "The source's page or file."),
      field("license", "string", "SPDX license id, such as CC-BY-4.0."),
      field("licenseUrl", "string", "The license text."),
      field("attribution", "string", "The credit to keep with any copy of the data."),
      field("covers", "string", "What aicharts takes from it."),
    ],
  },
];
