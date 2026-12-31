import { verification } from "@/lib/indexnow";

export async function GET(_: Request, { params }: { params: Promise<{ proof: string }> }) {
  return verification((await params).proof, process.env.AICHARTS_INDEXNOW_KEY);
}
