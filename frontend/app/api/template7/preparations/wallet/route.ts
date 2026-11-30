import { handleTemplate7PreparationWallet } from "@/lib/reyDeAses/preparation.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function POST(request: Request) {
  return handleTemplate7PreparationWallet(request);
}
