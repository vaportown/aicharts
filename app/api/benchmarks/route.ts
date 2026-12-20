import { RELEASES_HEADERS } from "@/lib/api";
import { manifest } from "@/lib/manifest";

export const dynamic = "force-static";

export function GET() {
  return Response.json(manifest, {headers: RELEASES_HEADERS});
}
