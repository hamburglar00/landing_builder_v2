import "server-only";
import { createClient } from "@supabase/supabase-js";

/** Builder and NexoBet landings share the address /l/<name> on the gateways, so a name is
 * unique across both. Each side answers only whether it holds the name; nothing else. */
export const LANDING_PUBLIC_NAME = /^[a-z0-9]{1,80}$/;
const NEXOBET_ORIGIN = process.env.NEXOBET_PUBLIC_ORIGIN || "https://nexobet.fun";

export async function builderHasLandingName(name: string): Promise<boolean> {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("unavailable");
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const found = await db.from("landings").select("id").eq("name", name).limit(1);
  if (found.error) throw new Error("unavailable");
  return found.data.length > 0;
}

export async function nexobetHasLandingName(name: string, send: typeof fetch = fetch): Promise<boolean> {
  const response = await send(new URL(`/api/external/landing-names/${name}`, NEXOBET_ORIGIN), {
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000),
  });
  const answer = response.ok ? await response.json().catch(() => null) as { taken?: unknown } | null : null;
  if (typeof answer?.taken !== "boolean") throw new Error("unavailable");
  return answer.taken;
}
