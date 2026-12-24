import { issueWebPreparation } from "@/lib/reyDeAses/web-preparation.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 45;

export async function POST(request: Request): Promise<Response> {
  return issueWebPreparation(request);
}
