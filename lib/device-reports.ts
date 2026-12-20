import { deviceBenchmarks } from "./local-hardware-data";
import { hardwareSlug } from "./vision-bench";
import { tasks, metrics, number, tokforgeMemoryNote, type Suite, type Run } from "./local-hardware-format";
export type DeviceReport = {platform:string;device:string;slug:string;profiles:number; groups:Map<Suite,Run[]>;workloads:Set<string>};
const index=new Map<string,DeviceReport>();
function entry(platform:string,device:string) {
  const slug=hardwareSlug(platform,device);
  const found=index.get(slug);
  if(found && (found.device!==device || found.platform!==platform))throw Error("Ambiguous hardware URL: "+slug);
  const report=found ?? {platform,device,slug,profiles:0,groups:new Map<Suite,Run[]>(),workloads:new Set<string>()};
  index.set(slug,report);return report;
}
for(const suite of deviceBenchmarks.suites as Suite[]) for(const run of suite.runs) {
  const report=entry(run.platform,run.device);
  report.profiles++;
  report.workloads.add(suite.task ?? tasks[suite.id]!);
  if(!report.groups.has(suite))report.groups.set(suite,[]);
  report.groups.get(suite)!.push(run);
}
export const reports=[...index.values()].filter(r=>r.profiles>=4).sort((a,b)=>a.platform.localeCompare(b.platform)||a.device.localeCompare(b.device,"en",{numeric:true}));
export function reportFor(slug:string){return reports.find(report=>report.slug===slug);}

export function sourceFor(suite: Suite, row: Run) {
  return row.source ?? suite.modelSources?.[row.model] ?? suite.source;
}

type DeviceExample = {
  suite: Suite; run: Run; question: string; result: string; conditions: string;
};

// Choose a recorded example per question, never rank models across protocols.
// Prefer repeatable, whole-task timings over individual kernel measurements.
export function deviceAnswers(report: DeviceReport) {
  const answers: DeviceExample[] = [];
  const groups = [...report.groups];
  const series = (id: string) => groups.find(([suite]) => suite.id === id);
  const show = (group: [Suite,Run[]] | undefined, key: string, question: string,
    conditions: string, suffix = "") => {
    if (!group) return;
    const [suite, rows] = group;
    const run = rows.find(r => r.values[key] !== undefined);
    if (!run) return;
    const result = number.format(run.values[key]!) + " " + metrics[key]!.unit + suffix;
    answers.push({ suite, run, question, result, conditions });
  };
  const speech = series("qvac-phone-transcript");
  if (speech) show(speech,"requestMs","Transcribe speech",
    "160 utterances in eight languages. Average of the best three of five runs. Memory used a separate 10 s clip.", " per utterance");
  else if (series("voiceping-s10-recording")) show(series("voiceping-s10-recording"),"latency","Transcribe a recording",
    "30 s of repeated English speech with the model loaded. The test checks for expected words.");
  else show(series("rne-speech-to-text"),"pipelineMedianMs","Run the transcription pipeline",
    "Median for 10 s of synthetic audio with little decoded text. Conversational speech can take longer.");

  const stream = series("pixel-streaming-tts");
  if (stream) show(stream,"firstAudio","Hear the first audio",
    "Approximate tap to first sound for a short opening sentence on CPU with four XNNPACK threads.");
  else if (series("fluid-tts")) show(series("fluid-tts"),"firstAudio","Hear the first audio",
    "PocketTTS returns an 80 ms frame. One-shot models return the whole waveform.");
  else show(series("rne-text-to-speech"),"pipelineMedianMs","Generate speech",
    "Median pipeline time for two English sentences. First audio timing is unavailable.");

  const text = series("edge-llm-short-chat") ?? series("mac-llm-context") ??
    groups.find(([s, rows]) => s.id !== "tokforge-mobile" && (s.task ?? tasks[s.id]) === "Language" &&
      rows.some(row => row.values.generation !== undefined)) ?? series("tokforge-mobile");
  if (text) {
    const row = text[1].find(r => r.values.generation !== undefined);
    const delay = row?.values.firstToken;
    const first = delay !== undefined ? number.format(delay) + " ms to the first token. " : "";
    show(text,"generation","Generate text",first + (text[0].id === "tokforge-mobile"
      ? "Community submission. " + tokforgeMemoryNote
      : "Output speed excludes time spent reading the prompt."));
  }
  return answers;
}
