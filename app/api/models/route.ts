import { RELEASES_HEADERS } from "@/lib/api";
import { modelIndex } from "@/lib/model-index";

export const dynamic = "force-static";

export function GET() {
  return Response.json(modelIndex, { headers: RELEASES_HEADERS });
}
