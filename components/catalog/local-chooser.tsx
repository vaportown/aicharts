"use client";

import { useState } from "react";
import { CompactPicker } from "@/components/compact-picker";
import { builds, defaultDevice, diskGiB, download, requirements, reviewed, stable, vapor, type Device, type Task } from "@/lib/coding-models";

export function LocalChooser() {
  const [device, setDevice] = useState<Device>(defaultDevice);
  const choices = builds.map((build) => ({ build, missing: requirements(build, device) }));
  const matches = choices.filter((item) => !item.missing.length);
  const first = matches[0]?.build;
  const editable = builds.find(reviewed);
  const smallest = builds.at(-1)!;
  const tasks: [Task, string][] = [["read", "Read code"], ["edit", "Edit and test"]];

  return (
    <section className="local-chooser" aria-label="Compare local builds">
      <div className="local-options">
        <fieldset>
          <legend>Task</legend>
          <div className="local-tasks">
            {tasks.map(([task, label]) => (
              <button type="button" key={task} aria-pressed={task === device.task}
                onClick={() => setDevice({ ...device, task })}>{label}</button>
            ))}
          </div>
        </fieldset>
        <CompactPicker label="Memory" value={String(device.ram)}
          options={[8, 16, 24, 32, 48, 64, 96, 128].map(n => ({ value: String(n), label: `${n} GB` }))}
          onChange={ram => setDevice({ ...device, ram: Number(ram) })} />
        <CompactPicker label="Free disk" value={String(device.disk)}
          options={[6, 8, 11, 16, 24, 32, 48, 64].map(n => ({ value: String(n), label: `${n} GiB` }))}
          onChange={disk => setDevice({ ...device, disk: Number(disk) })} />
      </div>
      <noscript><style>{".local-options,.local-outcome,.local-command,.local-fit{display:none!important}"}</style>
        <p>Compare each build’s memory tier, disk requirement, and tools below. Enable JavaScript to filter the list.</p>
      </noscript>
      <div className="local-outcome" data-empty={!first} role="status" aria-atomic="true">
        <strong>{first ? `${matches.length} ${matches.length === 1 ? "match" : "matches"}` : "No matches"}</strong>
        <span>{first
          ? `Start with ${first.title}. ${device.task === "edit" ? "Vapor asks before edits and commands." : "This is the largest suggested build that fits."}`
          : device.task === "edit"
            ? editable
              ? `Of these builds, only a recognized ${editable.title} can request edits. Allow ${editable.ramLabel} and ${diskGiB(editable)} GiB free.`
              : "None of these builds can request edits. Try Read code."
            : `The smallest setup needs ${smallest.ramLabel} and ${diskGiB(smallest)} GiB free.`}
        </span>
      </div>
      <ul className="local-builds">
        {choices.sort((a, b) => Number(!!a.missing.length) - Number(!!b.missing.length)).map(({ build, missing }) => (
          <li key={build.id} id={build.id}>
            <div className="local-name"><a href={build.registry}>{build.title}</a><code>{build.id}</code></div>
            <div className="local-size">
              <span>{download(build.downloadBytes)} download</span>
              <span className="local-scale" aria-hidden="true">
                <span style={{ width: `${100 * build.downloadBytes / Math.max(...builds.map((b) => b.downloadBytes))}%` }} />
              </span>
            </div>
            <div>
              <span>{reviewed(build) ? "Edit with review" : "Read and search"}</span>
              <small>{build.ramLabel} · {diskGiB(build)} GiB free</small>
            </div>
            <div>
              <span className="local-fit" data-fit={!missing.length}>{missing.length
                ? missing[0] === "Read only" ? "Read only" : `Needs ${missing.join(" and ")}`
                : "Fits"}</span>
              <small><a href={build.weights}>Model card</a></small>
            </div>
          </li>
        ))}
      </ul>
      <p className="local-caveat">Estimates use Vapor’s setup tiers and Ollama’s llama.cpp downloads with an empty cache. Disk space includes a reserve. Other builds can differ in size.</p>
      <details className="local-command">
        <summary>Check your setup in Vapor</summary>
        <p>In a personal terminal on Vapor {vapor.version} {vapor.channel}, check the available space and installed models.
          {vapor.channel !== "stable" && <>{" "}On stable {stable.version}, use <code>vapor opencode --local</code> to choose an installed model.</>}</p>
        <pre><code>vapor local models --json</code></pre>
        {first && <>
          <p>If you’ve installed {first.title}, open the folder you want to work in and run</p>
          <pre><code>vapor opencode --local {first.id}</code></pre>
        </>}
        <p><a href={vapor.setup}>Set up OpenCode in Vapor</a></p>
      </details>
    </section>
  );
}
