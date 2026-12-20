"use client";

import { useEffect, useRef, useState } from "react";
import { measure } from "@/components/article-action";
import { vaporLinks, type Placement } from "@/lib/vapor-links";

type Model = { slug: string; name: string };

export function DecisionLinks({ first, other, placement }: { first: Model; other?: Model; placement: Placement }) {
  const links = vaporLinks(first.slug, other?.slug, placement);
  const container = useRef<HTMLDivElement>(null);
  const seen = useRef(new Set<string>());
  useEffect(() => {
    const el = container.current;
    if (!el || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.intersectionRatio < .5 || document.visibilityState !== "visible") continue;
        const key = entry.target.getAttribute("href")!;
        if (seen.current.has(key)) continue;
        seen.current.add(key);
        measure(entry.target.hasAttribute("data-rates") ? "rates viewed" : "calculator viewed", placement, first.slug, other?.slug);
      }
    }, { threshold: .5 });
    el.querySelectorAll("a").forEach((link) => observer.observe(link));
    return () => observer.disconnect();
  }, [first.slug, other?.slug, placement]);
  if (!links.rates && !links.price) return null;
  return <div className="decision-links" ref={container}>
    <p><strong>What would {other ? "these models" : first.name} cost in your editor?</strong>{" "}
      A cached turn uses a different amount of work than a benchmark attempt.</p>
    {links.rates && <a data-rates href={links.rates} referrerPolicy="origin"
      onClick={() => measure("rates opened", placement, first.slug, other?.slug)}>Compare both rates on Vapor ↗</a>}
    {links.price && <a href={links.price} referrerPolicy="origin"
      onClick={() => measure("calculator opened", placement, first.slug, other?.slug)}>Price {first.name} with your workload ↗</a>}
    {links.price && other && <a href={vaporLinks(other.slug, first.slug, placement).price!} referrerPolicy="origin"
      onClick={() => measure("calculator opened", placement, other.slug, first.slug)}>Price {other.name} with your workload ↗</a>}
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
