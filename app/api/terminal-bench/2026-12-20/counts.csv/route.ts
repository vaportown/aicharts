import { RELEASES_HEADERS } from "@/lib/api";
import { study } from "@/lib/study";
import { countsCsv } from "@/lib/scenario";

export const dynamic = "force-static";

export function GET() {
  return new Response(countsCsv(study), { headers: {
    ...RELEASES_HEADERS,
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": 'attachment; filename="aicharts-tb41-2026-12-20.csv"',
  } });
}
