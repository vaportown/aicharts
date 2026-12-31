import { ImageResponse } from "next/og";
import { catalog } from "@/lib/catalog";
import { builds, diskGiB, reviewed, vapor } from "@/lib/coding-models";
import { formatPrice } from "@/lib/format";
import { listings } from "@/lib/listings";
import { listingGrade } from "@/lib/model-index";
import { commonScore } from "@/lib/copy";
import { compatible } from "@/lib/evidence";
import { effortName } from "@/lib/measures";
import { pairAnswer } from "@/lib/pair-answer";
import { scenarioFrom, scenarioRates, studyDate } from "@/lib/scenario";
import { study } from "@/lib/study";
import type { ModelRelease } from "@/lib/types";

function preview(release: ModelRelease, shared: ReturnType<typeof commonScore>, index: number) {
  if (shared) {
    const score = index ? shared.y : shared.x;
    return { name: release.name, value: score.score, note: `${shared.meta.label} · ${effortName(score.effort)}` };
  }
  const run = release.terminalBench;
  return {
    name: release.name,
    value: run?.accuracy ?? null,
    note: run ? `${run.agent} · ${effortName(run.effort)} · ${run.successes}/${run.trials}` : "No reviewed Terminal-Bench run",
  };
}

export async function GET(request: Request, { params }: { params: Promise<{ item: string }> }) {
  const { item } = await params;
  if (item === "local") {
    return card("Local coding models for OpenCode", `Vapor ${vapor.version} ${vapor.channel}`, vapor.reviewedOn,
      builds.map(b => ({
        name: b.title, note: `${b.ramLabel} · ${diskGiB(b)} GiB free`, value: reviewed(b) ? "Edit with review" : "Read and search",
      })), "Compare setup estimates for Ollama. Vapor checks the installed build before offering tools.");
  }
  const listing = listings.find(r => r.slug === item);
  if (listing) {
    const run = listingGrade(listing);
    const notes = listing.status === "unconfirmed" ? "Availability is unconfirmed. These are the last recorded prices."
      : run ? `${run.agent} passed ${run.successes} of ${run.trials} trials on Terminal-Bench ${run.version}.`
      : `${listing.contextTokens.toLocaleString("en-US")} context tokens. No reviewed Terminal-Bench result.`;
    return card(listing.name, "OpenRouter prices", listing.asOf, [
      { name: "Input", note: "Per million tokens", value: formatPrice(listing.inputPer1M) },
      { name: "Output", note: "Per million tokens", value: formatPrice(listing.outputPer1M) },
    ], notes);
  }
  if (item === "retry-or-switch") {
    const { state, invalid } = scenarioFrom(new URL(request.url).searchParams);
    if (invalid) return new Response("Unknown study settings", { status: 400 });
    const first = study.find(s => s.slug === state.first)!;
    const other = study.find(s => s.slug === state.other)!;
    const rates = scenarioRates(first, other, state);
    return card(rates.label, "Terminal-Bench 4.1", studyDate,
      [first, other].map((s, i) => ({
        name: i ? rates.rightName : rates.leftName,
        value: (i ? rates.right : rates.left) * 100,
        note: `${s.agent} · ${s.effort}`,
      })),
      rates.conditional
        ? "We paired earlier attempts on the same tasks. Neither setup saw the failure. No live recovery was tested."
        : rates.k === 1 ? "One attempt each on 66 tasks. Without a reliable check, you cannot identify a passing answer."
          : "At least one passing attempt on a task counts. This estimate requires a reliable way to verify each answer.");
  }
  const pair = catalog.findPair(item);
  const release = catalog.find(item);
  if (!pair && !release) return new Response("Unknown result", { status: 404 });
  const rows = pair ? [pair.first, pair.second] : [release!];
  const [a, b] = rows.map((r) => r.terminalBench);
  const common = pair && !(a && b && compatible(a, b)) ? commonScore(pair.first, pair.second) : null;
  const label = common ? `${common.meta.label} · Epoch AI` : a && (!b || compatible(a, b))
    ? `Terminal-Bench ${a.version}` : "Test coverage";
  const answer = pair ? pairAnswer(pair) : null;
  const date = catalog.dataset.snapshotDate;
  const notes = answer?.scenario ? answer.summary : common
    ? "No shared Terminal-Bench grade. These scores test the models outside a coding agent."
    : a && (!pair || b && compatible(a, b)) ? "A setup includes the model, agent, and reasoning effort. Each took five attempts on 66 tasks."
    : "Check which tests were published before comparing the models.";
  const title = rows.map((r) => r.name).join(" vs ");
  return card(title, label, date, rows.map((row, i) => preview(row, common, i)), notes);
}

type CardRow = { name: string; note: string; value: number | string | null };

function card(title: string, label: string, date: string, rows: CardRow[], notes: string) {
  return new ImageResponse(<div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", padding: "54px 64px", backgroundColor: "#f7f8fa", color: "#111827" }}>
    <div style={{display:"flex",justifyContent:"space-between",fontSize:27,color:"#405068"}}><b>aicharts</b><span>{label} · {date}</span></div>
    <div style={{display:"flex",fontSize:title.length > 40 ? 40 : 49,fontWeight:700,marginTop:36,marginBottom:22}}>{title}</div>
    {rows.map((data, i) => {
      return <div key={data.name} style={{display:"flex",flexDirection:"column",marginTop:22}}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between"}}>
          <span style={{fontSize:30,fontWeight:700}}>{data.name}</span>
          <span style={{fontSize:22,color:"#465366"}}>{data.note}</span>
          <span style={{fontSize:35}}>{typeof data.value === "number" ? `${data.value.toFixed(2)}%` : data.value ?? "n/a"}</span>
        </div>
        {typeof data.value === "number" && <div style={{display:"flex",background:"#dcdfe7",height:13,marginTop:9,borderRadius:8}}>
          <div style={{width:`${data.value}%`,background:i ? "#07856c" : "#3058c8",borderRadius:8}} />
        </div>}
      </div>;
    })}
    <div style={{fontSize:26,lineHeight:1.32,marginTop:42,display:"flex",color:"#28394e"}}>{notes}</div>
  </div>, {width:1200,height:630,headers:{"Cache-Control":"public, max-age=300, s-maxage=3600"}});
}
