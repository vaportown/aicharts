"use client";

import { useState } from "react";
import { CompactPicker } from "@/components/compact-picker";
import { pathsFor, type PairIndex } from "@/lib/pair-index";

export function ChooseModelPair({ models, pairs, initial }: {
  initial?: { first: string; second: string; path: string };
  models: { slug: string; name: string; group?: string }[];
  /** Positions in `models`, from indexPairs. */
  pairs: PairIndex;
}) {
  const [first, setFirst] = useState(initial?.first ?? "");
  const [second, setSecond] = useState(initial?.second ?? "");
  const choices = models.map(({ slug, name, group }) => ({ value: slug, label: name, group }));
  const compatible = pathsFor(first, models, pairs);
  const path = compatible.get(second);
  return <section className="choose-model-pair" aria-label="Choose a model comparison">
    <CompactPicker label="First model" value={first}
      options={[{ value: "", label: "Choose first model" }, ...choices]}
      onChange={value => {
        setFirst(value);
        if (!pathsFor(value, models, pairs).has(second)) setSecond("");
      }} />
    <CompactPicker label="Second model" value={second} disabled={!first}
      options={[{ value: "", label: "Choose second model" }, ...choices.filter(choice => compatible.has(choice.value))]}
      onChange={setSecond} />
    {path && path !== initial?.path && <a href={path}>Open side-by-side comparison</a>}
  </section>;
}
