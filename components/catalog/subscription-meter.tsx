"use client";

import { useState } from "react";
import { subscriptionStudy } from "@/lib/subscriptions/study";
import { meterFields, readMeter, usd, type MeterFields } from "@/lib/subscriptions/weekly-meter";

const EXAMPLES = [
  ["Google Dec 12–13", subscriptionStudy.google.primary[1]],
  ["Google Dec 9–11", subscriptionStudy.google.primary[0]],
  ["Claude Fable", subscriptionStudy.claude.fable],
  ["Claude mixed", subscriptionStudy.claude.mixed],
] as const;

const INPUTS = [
  ["start", "Start (%)"],
  ["end", "End (%)"],
  ["apiUsd", "API total ($)"],
  ["feeUsd", "Monthly fee ($)"],
] as const;

export function SubscriptionMeter() {
  const [fields, setFields] = useState<MeterFields>(() => meterFields(EXAMPLES[0][1]));
  const [interrupted, setInterrupted] = useState(false);
  const reading = readMeter(fields, interrupted);
  const { result } = reading;

  return (
    <section className="sub-meter" id="weekly-meter" aria-labelledby="weekly-meter-title">
      <div className="sub-meter__head">
        <h3 id="weekly-meter-title">Weekly usage meter calculator</h3>
        <p className="sub-note">Enter percentage used (if 30% remains, enter 70) and the API-equivalent dollars recorded between two readings.</p>
      </div>

      <div className="sub-meter__presets" role="group" aria-label="Load a measured interval">
        {EXAMPLES.map(([label, sample]) => {
          const preset = meterFields(sample);
          const active = !interrupted && INPUTS.every(([field]) => preset[field] === fields[field]);
          return (
            <button
              key={label}
              type="button"
              className={`filter-pill${active ? " is-active" : ""}`}
              aria-pressed={active}
              onClick={() => {
                setFields(preset);
                setInterrupted(false);
              }}
            >
              {label}
            </button>
          );
        })}
      </div>

      <div className="sub-meter__fields">
        {INPUTS.map(([field, label]) => (
          <label key={field} className="sub-field">
            <span>{label}</span>
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={reading.field === field}
              aria-describedby={reading.field === field ? "weekly-meter-feedback" : undefined}
              value={fields[field]}
              onChange={(event) => setFields({ ...fields, [field]: event.target.value })}
            />
          </label>
        ))}
      </div>

      <label className="sub-meter__check">
        <input type="checkbox" checked={interrupted} onChange={(event) => setInterrupted(event.target.checked)} />
        <span>The meter reset or I switched subscriptions or quota groups.</span>
      </label>

      <div className="sub-meter__result" id="weekly-meter-feedback" role="status" aria-atomic="true">
        {result ? (
          <>
            <div className="sub-meter__bar" aria-hidden="true">
              <div style={{ marginLeft: `${reading.sample.start}%`, width: `${result.points}%` }} />
            </div>
            <p className="sub-meter__summary">
              <strong>{result.points.toFixed(2)} percentage points observed.</strong>{" "}
              {result.points === 100
                ? "Full weekly allowance measured; 30-day projection scales by 30 ÷ 7."
                : `Full-meter estimate scales the priced total by ${result.factor.toFixed(2)}×, assuming constant cost per point.`}
            </p>
            <dl className="sub-meter__grid">
              <div>
                <dt>Per point</dt>
                <dd className="mono">{usd(result.perPoint, 2)}</dd>
              </div>
              <div>
                <dt>{result.points === 100 ? "Full meter" : "Week estimate"}</dt>
                <dd className="mono">{usd(result.fullUsd, 2)}</dd>
              </div>
              <div>
                <dt>30-day estimate</dt>
                <dd className="mono">{usd(result.monthUsd, 2)}</dd>
              </div>
              <div>
                <dt>Value ÷ fee</dt>
                <dd className="mono">{result.multiple > 0 && result.multiple < 0.1 ? "<0.1" : result.multiple.toFixed(1)}×</dd>
              </div>
            </dl>
          </>
        ) : (
          <p className="sub-meter__error">{reading.error}</p>
        )}
      </div>
    </section>
  );
}
