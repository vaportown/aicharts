"use client";
import { useEffect, useRef, useState } from "react";
import { createAnalytics, type Analytics } from "@hraness/analytics/browser";
import type { ViewResult } from "@/lib/observe-view";

type Action = "scenario viewed" | "scenario changed" | "scenario used" | "task inspected" |
  "evidence opened" | "citation copied" | "counts exported" | "chart exported" |
  "answer helpful" | "answer unhelpful" | "rates viewed" | "rates opened" | "calculator viewed" | "calculator opened";
type Event = "article cta viewed" | Action;
let client: Analytics<Event> | undefined;
const seen = new Set<string>();
function analytics() {
  return (client ??= createAnalytics<Event>({
    token: "phc_xqEpQgmKxZDYda3DvForfnKDuVL6urqD2YTtqDPmUL4u",
    hosts: ["aicharts.io"],
    siteId: "aicharts",
    apiHost: "https://us.i.posthog.com",
    regionUrl: false,
    preset: "app",
    surface: "site",
    landingKind: (path) => path.startsWith("/blog/") ? "product_guide" : "site",
    privacyHref: "/blog#privacy",
    replaySampleRate: 0,
    words: {
      allBody:
        "May aicharts remember your visits on this browser?",
      adsBody: "May aicharts remember your measurement preference?",
      allow: "Allow",
      decline: "Decline",
      privacy: "Privacy",
      on: "Visit measurement is on.",
      off: "Visits are counted without cookies.",
      adsOff: "Your preference is saved.",
    },
  }));
}

// Only use public catalog IDs selected from the rendered options. Personal
// check costs, budgets, form text, and search terms stay in the browser.
export function measure(event: Action, placement: "pair" | "study" | "model" | "effort", first: string, other?: string): ViewResult {
  const api = analytics();
  if (!api.counting() || ("globalPrivacyControl" in navigator && navigator.globalPrivacyControl)) return "blocked";
  const valid = (slug: string) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && slug.length < 64;
  if (!valid(first) || (other !== undefined && !valid(other))) return "blocked";
  const policy = api.policy();
  if (!policy) return "pending";
  if (policy.analytics !== "persistent") return policy.ask === "all" ? "choice" : "blocked";
  api.track(event, {
    placement, first_model: first, ...(other && { other_model: other }),
    snapshot: "2026-12-20", layout: matchMedia("(max-width: 700px)").matches ? "narrow" : "wide",
  });
  return "sent";
}

export function SiteAnalytics() {
  useEffect(() => {
    analytics();
  }, []);
  return null;
}

export function ArticleAction({
  slug,
  href,
  heading,
  description,
  label,
}: {
  slug: string;
  href: string;
  heading: string;
  description: string;
  label: string;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const api = analytics();
    const element = ref.current;
    if (!element || !window.IntersectionObserver || seen.has(slug)) return;
    let visible = false;
    function impression() {
      if (!visible || document.visibilityState !== "visible" || seen.has(slug))
        return;
      seen.add(slug);
      api.track("article cta viewed", {
        article_slug: slug,
        page_kind: "product_guide",
        placement: "article_end",
        cta: "open",
      });
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = !!entry && entry.intersectionRatio >= 0.5;
        impression();
      },
      { threshold: 0.5 },
    );
    observer.observe(element);
    document.addEventListener("visibilitychange", impression);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", impression);
    };
  }, [slug]);
  return (
    <aside
      ref={ref}
      className="article-action"
      data-pj-article-cta
      data-pj-slug={slug}
      data-pj-action="open"
    >
      <h2>{heading}</h2>
      <p>{description}</p>
      <a
        data-pj-cta-link
        href={href}
        onClick={() =>
          analytics().track("cta clicked", {
            article_slug: slug,
            page_kind: "product_guide",
            placement: "article_end",
            cta: "open",
          })
        }
      >
        {label}
        <span aria-hidden="true"> ↗</span>
      </a>
    </aside>
  );
}
export function PrivacyChoices() {
  const [saved, setSaved] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return (
    <>
      <button
        className="privacy-choice"
        disabled={!ready}
        onClick={() => {
          analytics().choose("all", "no");
          setSaved(true);
        }}
      >
        Use cookieless analytics
      </button>
      {saved && (
        <p role="status">
          Your visits will be counted without a cookie on this browser.
        </p>
      )}
    </>
  );
}
