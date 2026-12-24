import { NextResponse } from "next/server";
import { RELEASES_HEADERS } from "@/lib/api";
import { computeSubscriptionAggregates } from "@/lib/subscriptions/aggregate";
import { harnessWindowsDataset, subscriptionCheckedAt } from "@/lib/subscriptions/report";
import { SEMIANALYSIS_BENCHMARKS, subscriptionStudy } from "@/lib/subscriptions/study";

export const dynamic = "force-static";

export function GET() {
  return NextResponse.json(
    {
      schema: harnessWindowsDataset.schema,
      asOf: harnessWindowsDataset.asOf,
      checkedAt: subscriptionCheckedAt(harnessWindowsDataset),
      qualifyingMovementPp: harnessWindowsDataset.qualifyingMovementPp,
      aggregates: computeSubscriptionAggregates(harnessWindowsDataset),
      semianalysis: {
        asOf: subscriptionStudy.benchmark.asOf,
        source: subscriptionStudy.benchmark.source,
        units: subscriptionStudy.benchmark.units,
        rows: SEMIANALYSIS_BENCHMARKS,
      },
      study: subscriptionStudy,
      windows: harnessWindowsDataset.windows,
      weeks: harnessWindowsDataset.weeks,
    },
    { headers: RELEASES_HEADERS },
  );
}
