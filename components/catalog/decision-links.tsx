"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { measure } from "@/components/article-action";
import { vaporActions, type Placement } from "@/lib/vapor-links";

type Model = { slug: string; name: string };

export function DecisionLinks({ first, other, placement }: { first: Model; other?: Model; placement: Placement }) {
  const actions = useMemo(() => vaporActions(first, other, placement), [first, other, placement]);
  const container = useRef<HTMLDivElement>(null);
  const seen = useRef(new Set<string>());
  useEffect(() => {
    const el = container.current;
    if (!el || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.intersectionRatio < .5 || document.visibilityState !== "visible") continue;
        const action = actions.find(a => a.url === entry.target.getAttribute("href"));
        if (!action || seen.current.has(action.url)) continue;
        seen.current.add(action.url);
        measure(`${action.kind} viewed`, placement, action.first, action.other);
      }
    }, { threshold: .5 });
    el.querySelectorAll("a").forEach((link) => observer.observe(link));
    return () => observer.disconnect();
  }, [actions, placement]);
  if (actions.length === 0) return null;
  return <div className="decision-links" ref={container}>
    <p><strong>What would {other ? "these models" : first.name} cost in your editor?</strong>{" "}
      A cached turn uses a different amount of work than a benchmark attempt.</p>
    {actions.map(action => <a key={action.url} href={action.url}
      data-rates={action.kind === "rates" ? "" : undefined} referrerPolicy="origin"
      onClick={() => measure(`${action.kind} opened`, placement, action.first, action.other)}>
      {action.label}
    </a>)}
  </div>;
}

export function Feedback({ first, other }: { first: string; other: string }) {
  const [done, setDone] = useState(false);
  function answer(yes: boolean) {
    setDone(true);
    measure(yes ? "answer helpful" : "answer unhelpful", "pair", first, other);
  }
  return <div role="group" aria-label="Comparison feedback" className="helpful js-only">
    {done ? <span role="status">Thanks for the feedback.</span> : <>
      Did this help you choose?
      <button type="button" onClick={() => answer(true)}>Yes</button>
      <button type="button" onClick={() => answer(false)}>No</button>
    </>}
  </div>;
}
