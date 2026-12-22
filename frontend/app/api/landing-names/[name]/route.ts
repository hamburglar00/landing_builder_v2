import { LANDING_PUBLIC_NAME, builderHasLandingName, nexobetHasLandingName } from "@/lib/landing/landingNames.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

/** Whether a public landing name is taken. Without a scope it answers for Builder (NexoBet asks
 * this before saving a name); with ?scope=nexobet it asks NexoBet (the Builder editor asks this). */
export async function GET(request: Request, context: { params: Promise<{ name: string }> }) {
  const { name } = await context.params;
  if (!LANDING_PUBLIC_NAME.test(name)) return Response.json({ error: "invalid_name" }, { status: 400, headers });
  try {
    const nexobet = new URL(request.url).searchParams.get("scope") === "nexobet";
    return Response.json({ taken: nexobet ? await nexobetHasLandingName(name) : await builderHasLandingName(name) }, { headers });
  } catch {
    return Response.json({ error: "unavailable" }, { status: 503, headers });
  }
}
