import snapshot from "@/data/terminal-bench-2026-12-20.json";
import { RELEASES_HEADERS } from "@/lib/api";

export const dynamic = "force-static";

export function GET() {
  return Response.json(snapshot, { headers: RELEASES_HEADERS });
}
