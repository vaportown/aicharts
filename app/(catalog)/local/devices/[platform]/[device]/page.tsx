import { notFound } from "next/navigation";
import { reports, reportFor, deviceAnswers, sourceFor } from "@/lib/device-reports";
import { measuredMemory, metrics, number, speedKeys, tasks, tokforgeMemoryNote } from "@/lib/local-hardware-format";
import { MacModelComparison } from "@/components/mac-model-comparison";
import { Breadcrumbs } from "@/components/catalog/breadcrumbs";
import { pageMetadata } from "@/journal/content";
import "../../../local.css";

export const dynamicParams=false;
export function generateStaticParams(){return reports.map(r=>{const [platform,device]=r.slug.split("/");return {platform,device};});}
type Props={params:Promise<{platform:string;device:string}>};
async function selected({params}:Props){const p=await params;return reportFor(p.platform+"/"+p.device) ?? notFound();}
export async function generateMetadata(props:Props){const r=await selected(props);return pageMetadata(r.device+(r.platform==="Apple silicon Macs" && r.workloads.has("Language") ? " LLM Benchmarks | Tokens per Second and Memory" : " local AI benchmarks"),r.profiles.toLocaleString()+" measured configurations for "+r.device+", covering "+[...r.workloads].join(", ")+". See model settings, timings and original sources.","/local/devices/"+r.slug);}
export default async function DevicePage(props:Props){
  const r=await selected(props), path="/local/devices/"+r.slug;
  const answers = deviceAnswers(r);
  const macStudy=[...r.groups].find(([suite])=>suite.id==="mac-llm-context");
  const full="/local?"+new URLSearchParams({platform:r.platform,device:r.device})+"#hardware";
  return <article className="catalog-page"><Breadcrumbs trail={[{name:"Local benchmarks",href:"/local"},{name:"Devices",href:"/local/devices"},{name:r.device,href:path}]}/>
    <header className="page-head"><h1>{r.device} local AI benchmarks</h1>
      <p className="page-meta">{r.profiles.toLocaleString()} configurations · {r.workloads.size} {r.workloads.size === 1 ? "workload" : "workloads"}</p>
    </header>
    {answers.length > 0 && <section aria-labelledby="device-answers">
      <h2 id="device-answers">How long does a task take?</h2>
      <div className="device-answers">{answers.map(({ suite, run, question, result, conditions }) => {
        const measured = measuredMemory(run, suite.id);
        return <div key={suite.id}>
          <h3>{question}</h3>
          <strong>{result}</strong>
          <p>{run.model} · {run.config}</p>
          <p>{conditions}</p>
          {measured && <p>{measured.kind} · {number.format(measured.gib)} GiB</p>}
          <a href={"#suite-" + suite.id}>Test details</a> · <a href={sourceFor(suite, run)}>Source</a>
        </div>;
      })}</div>
      <p>One published example per task. Speed alone cannot establish answer quality or whether a different configuration will fit.</p>
    </section>}
    <nav className="local-options" aria-label="Measured workloads">{[...r.groups].map(([suite]) =>
      <a key={suite.id} href={"#suite-" + suite.id}>{suite.title}</a>)}</nav>
    {!!r.groups.size && <p><a href={full}>Explore all device timings and compare hardware</a></p>}
    {macStudy && <MacModelComparison runs={macStudy[1]}/>}
    {[...r.groups].sort(([a],[b])=>Number(b.task === "Language")-Number(a.task === "Language")).map(([suite,rows])=>{
      const key=speedKeys.find(k=>rows.some(row=>row.values[k]!==undefined));if(!key)return null;
      const available=rows.filter(row=>row.values[key]!==undefined);
      const fastest=available.reduce((a,b)=>((b.values[key]!-a.values[key]!)*(metrics[key]!.lower?1:-1)<0)?b:a);
      const sample=[fastest,...available.filter(row=>row!==fastest)].slice(0,4);
      const hasMemory=sample.some(row=>measuredMemory(row,suite.id) || row.values.inferencePeakHighMB!==undefined);
      return <section key={suite.id} id={"suite-" + suite.id}><h2>{suite.title}</h2>
        <p>{r.device} recorded <strong>{number.format(fastest.values[key]!)} {metrics[key]!.unit}</strong> for {fastest.model} ({fastest.config}). {rows.length} published configuration{rows.length===1?"":"s"} in this suite.</p>
        {suite.id === "tokforge-mobile" && <p>{tokforgeMemoryNote}</p>}
        <table className="vision-table device-samples"><thead><tr><th>{suite.task??tasks[suite.id]} model</th><th>Test settings</th><th>{metrics[key]!.label}</th>{hasMemory && <th>Memory</th>}</tr></thead>
          <tbody>{sample.map(row=>{const mem=measuredMemory(row,suite.id);return <tr key={row.model+row.config}><th scope="row"><a href={sourceFor(suite,row)}>{row.model}</a></th><td data-label="Settings">{row.config}</td><td data-label={metrics[key]!.label}>{number.format(row.values[key]!)} {metrics[key]!.unit}</td>{hasMemory && <td data-label="Memory">{mem ? number.format(mem.gib)+" GiB · "+mem.kind : row.values.inferencePeakHighMB!==undefined ? [row.values.inferencePeakLowMB,row.values.inferencePeakHighMB].filter(v=>v!==undefined).join("–")+" MB · inference estimate" : "—"}</td>}</tr>})}</tbody></table>
        <details><summary>Measurement conditions</summary><p>{suite.description}</p>
          {fastest.protocol && <p>{fastest.protocol}</p>}
          {fastest.note && <p>{fastest.note}</p>}
        </details>
        <a href={sourceFor(suite,fastest)}>Published measurements</a>
      </section>;})}
  </article>;
}
