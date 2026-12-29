import { ProviderLogo } from "../brand-icon";
import { ProviderMark } from "../provider-marks";
import type { ReleasePair } from "@/lib/catalog";
import type { ModelRelease } from "@/lib/types";

/** Links to comparison pages, marked with the other model's lab. */
export function PairList({
  title,
  pairs,
  from,
  sharedMarks = false,
}: Readonly<{
  title: string;
  pairs: readonly ReleasePair[];
  from?: ModelRelease;
  /** Set on a page that renders ProviderMarks, so hundreds of links don't each carry a full logo. */
  sharedMarks?: boolean;
}>) {
  const Mark = sharedMarks ? ProviderMark : ProviderLogo;
  return (
    <div className="pair-group">
      <h3>{title}</h3>
      <ul className="pair-links">
        {pairs.map((pair) => {
          // Beside one model's page, mark the rival's lab; in a plain list, both.
          const marks = from
            ? [pair.first.slug === from.slug ? pair.second : pair.first]
            : pair.first.provider === pair.second.provider
              ? [pair.first]
              : [pair.first, pair.second];
          return (
            <li key={pair.slug}>
              <a href={`/compare/${pair.slug}`}>
                <span className="pair-links__marks">
                  {marks.map((r) => (
                    <Mark key={r.slug} provider={r.provider} size={14} />
                  ))}
                </span>
                <span>
                  {pair.first.name} vs {pair.second.name}
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
