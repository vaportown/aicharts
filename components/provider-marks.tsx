import type { ProviderId } from "@/lib/types";
import { ProviderLogo } from "./brand-icon";

/** Draws each lab's mark once, out of sight, for the ProviderMark copies in a long list. */
export function ProviderMarks({ providers }: Readonly<{ providers: readonly ProviderId[] }>) {
  return (
    <svg className="provider-marks" width={0} height={0} aria-hidden="true">
      {[...new Set(providers)].map((provider) => (
        <symbol key={provider} id={`mark-${provider}`} viewBox="0 0 24 24">
          <ProviderLogo provider={provider} size={24} />
        </symbol>
      ))}
    </svg>
  );
}

/** ProviderLogo for a page that renders ProviderMarks: points at the mark instead of repeating its paths. */
export function ProviderMark({ provider, size = 16 }: Readonly<{ provider: ProviderId; size?: number }>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={`provider-icon provider-icon--${provider}`}
    >
      <use href={`#mark-${provider}`} />
    </svg>
  );
}
