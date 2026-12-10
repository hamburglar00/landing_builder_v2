import { after, type NextRequest } from "next/server";
import { EARLY_ACCOUNT_HEADER, handleTemplate7Prepare } from "@/lib/reyDeAses/preparation-issue.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 45;

export async function POST(request: NextRequest): Promise<Response> {
  return handleTemplate7Prepare(request, process.env, Date.now(), (token, proof) => {
    after(async () => {
      const { handleTemplate7PreparationAccount } = await import("@/lib/reyDeAses/preparation.server");
      await handleTemplate7PreparationAccount(new Request("https://template7.internal/api/template7/preparations/account", {
        method: "POST",
        headers: { "Content-Type": "application/json", [EARLY_ACCOUNT_HEADER]: proof },
        body: JSON.stringify({ token }),
      }));
    });
  });
}
