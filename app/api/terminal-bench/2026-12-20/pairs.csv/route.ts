import { RELEASES_HEADERS } from "@/lib/api";
import { pairsCsv } from "@/lib/study-pairs";

export const dynamic = "force-static";

export function GET() {
  return new Response(pairsCsv(), { headers: {
    ...RELEASES_HEADERS,
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": 'attachment; filename="aicharts-tb41-2026-12-20-pairs.csv"',
  } });
}
