import type { NextConfig } from "next";
// Relative import: the config is compiled before the "@/" path alias exists.
import { agentPairs } from "./lib/agents";
import { catalog } from "./lib/catalog";

type Redirect = Readonly<{ source: string; destination: string; permanent: true }>;

const modelPath = (slug: string) => (catalog.find(slug) ? `/models/${slug}` : "/models");

/** Posts from the earlier aicharts.io (hraness/aicharts-legacy) that search engines still list. */
const LEGACY_POSTS: Readonly<Record<string, string>> = {
  "introducing-ai-charts": "/blog/introducing-aicharts",
  "gemini-4-argon-coding-agent-index": modelPath("gemini-4-argon"),
  "gpt-6-1-sol-coding-agent-index": modelPath("gpt-6-1-sol"),
  "gpt-6-sol-coding-agent-index": modelPath("gpt-6-sol"),
  "opus-5-5-coding-agent-index": modelPath("claude-opus-5-5"),
  "opus-5-5-intelligence-index": modelPath("claude-opus-5-5"),
  "sonnet-5-5-coding-agent-index": modelPath("claude-sonnet-5-5"),
  "haiku-5-5-intelligence-index": modelPath("claude-haiku-5-5"),
  "muse-wonder-intelligence-index": "/blog",
  "kimi-k3-1-pro-intelligence-index": "/blog",
  "grok-4-7-coding-agent-index": "/blog",
  "mimo-v2-6-pro-cost-frontier": "/blog",
  "harness-design-coding-agents": "/agents",
  "harnesstax-coding-agent-harness": "/agents",
  "real-swe-private-enterprise-benchmark": "/blog",
  "devin-fusion-cost-saving": "/blog",
  "terminal-bench-science": "/blog",
  "small-models-have-arrived": "/blog",
  "coding-agent-score-holdouts": "/blog",
  "open-models-coding-agent-benchmarks": "/blog",
  "aa-index-cost-coding-agents": "/agents",
  "mirrorcode-coding-agent-benchmark": "/blog",
};

const permanent = (source: string, destination: string): Redirect => ({
  source,
  destination,
  permanent: true,
});

export function siteRedirects(): Redirect[] {
  return [
    // Coding agent matchups: the other order and Gemini CLI's old name point to one page.
    // Model comparison reverse slugs redirect dynamically in app/(catalog)/compare/[pair]/page.tsx
    // to stay well under Next.js / Vercel's 1,000 custom-route ceiling as the catalog grows.
    ...agentPairs().flatMap((pair) =>
      pair.aliases.map((alias) => permanent(`/agents/${alias}`, `/agents/${pair.slug}`)),
    ),
    // Legacy model profiles: /models/<lab>/<model>/<profile>.
    ...catalog.releases.map((release) =>
      permanent(`/models/:creator/${release.slug}/:profile*`, `/models/${release.slug}`),
    ),
    permanent("/models/:creator/:model/:rest*", "/models"),
    ...Object.entries(LEGACY_POSTS).map(([slug, to]) => permanent(`/blog/${slug}`, to)),
    permanent("/blog/feed.xml", "/blog"),
    permanent("/local", "/"),
    permanent("/local/:path*", "/"),
    permanent("/benchmarks", "/"),
    permanent("/coding", "/"),
    permanent("/preview", "/"),
    permanent("/gpt-subsidy", "/subscriptions"),
    permanent("/gpt-subsidy/:path*", "/subscriptions"),
    permanent("/usage", "/calculator"),
    permanent("/usage/:path*", "/calculator"),
    permanent("/effort/:step+", "/effort"),
    permanent("/data", "/api/releases"),
    permanent("/data/:path*", "/api/releases"),
    permanent("/api/markdown/:path*", "/llms.txt"),
  ];
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async rewrites() {
    // The public proof belongs at the site root. Keep its value out of build logs and route manifests.
    return [{ source: "/:proof([0-9a-f]{32}).txt", destination: "/api/indexnow/:proof" }];
  },
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "codingchart.com" }],
        destination: "https://aicharts.io/:path*",
        permanent: true,
      },
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.codingchart.com" }],
        destination: "https://aicharts.io/:path*",
        permanent: true,
      },
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.aicharts.io" }],
        destination: "https://aicharts.io/:path*",
        permanent: true,
      },
      ...["oh.computer", "www.oh.computer", "ohputer.com", "www.ohputer.com"].flatMap((host) => {
        const has = [{ type: "host" as const, value: host }];
        return [
          { source: "/compare", has, destination: "https://vapor.town/compare", permanent: true },
          { source: "/compare/:path*", has, destination: "https://vapor.town/compare", permanent: true },
          { source: "/docs/cli", has, destination: "https://vapor.town/harness", permanent: true },
          { source: "/router", has, destination: "https://vapor.town/harness", permanent: true },
          { source: "/router/:path*", has, destination: "https://vapor.town/harness", permanent: true },
          { source: "/docs", has, destination: "https://vapor.town/docs", permanent: true },
          { source: "/docs/:path*", has, destination: "https://vapor.town/docs", permanent: true },
          { source: "/spec", has, destination: "https://vapor.town/studio", permanent: true },
          { source: "/spec/:path*", has, destination: "https://vapor.town/studio", permanent: true },
          { source: "/blog", has, destination: "https://vapor.town/blog", permanent: true },
          { source: "/blog/:path*", has, destination: "https://vapor.town/blog", permanent: true },
          { source: "/privacy", has, destination: "https://vapor.town/privacy", permanent: true },
          { source: "/privacy/:path*", has, destination: "https://vapor.town/privacy", permanent: true },
          { source: "/terms", has, destination: "https://vapor.town/terms", permanent: true },
          { source: "/terms/:path*", has, destination: "https://vapor.town/terms", permanent: true },
          { source: "/:path*", has, destination: "https://vapor.town", permanent: true },
        ];
      }),
      ...["ohrouter.com", "www.ohrouter.com"].map((host) => ({
        source: "/:path*",
        has: [{ type: "host" as const, value: host }],
        destination: "https://vapor.town/harness",
        permanent: true,
      })),
      ...["oompa.app", "www.oompa.app", "app.oompa.app"].flatMap((host) => {
        const has = [{ type: "host" as const, value: host }];
        return [
          { source: "/docs", has, destination: "https://vapor.town/docs", permanent: true },
          { source: "/docs/:path*", has, destination: "https://vapor.town/docs", permanent: true },
          { source: "/privacy", has, destination: "https://vapor.town/privacy", permanent: true },
          { source: "/privacy/:path*", has, destination: "https://vapor.town/privacy", permanent: true },
          { source: "/:path*", has, destination: "https://vapor.town", permanent: true },
        ];
      }),
      ...["xcb.dev", "www.xcb.dev"].map((host) => ({
        source: "/:path*",
        has: [{ type: "host" as const, value: host }],
        destination: "https://vapor.town",
        permanent: true,
      })),
      ...siteRedirects(),
    ];
  },
};

export default nextConfig;
