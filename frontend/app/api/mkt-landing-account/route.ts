import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { after } from "next/server";
import { publishedLandingMetaMatrix, type LandingMetaRule } from "../../../../supabase/functions/_shared/landing-meta-matrix";
import { WHATSAPP_LANDING_PILOT_OWNER } from "../../../../supabase/functions/_shared/whatsapp-landing-pilot";
import { allowMktLandingCreate, allowMktLandingMilestone, allowBootstrap } from "@/lib/reyDeAses/rateLimit.server";
import { configuredOrigin } from "@/lib/reyDeAses/integrations.server";
import { recordConfirmedAccountRegistration } from "@/lib/reyDeAses/registrationStats.server";
import { landingAccountEventId, reserveAtrioMetaJourney, type LandingAccountMilestone } from "@/lib/tracking/atrioMetaJourney.server";

export const runtime = "nodejs";

type Attempt = {
  id: string; landingId: string; phone: string; phoneId: number; managerId: number;
  agencyId: number; promoCode: string; expires: number; renewUntil: number;
  accountTracking?: { pixel: string; rules: Partial<Record<LandingAccountMilestone, LandingMetaRule>> };
};
const accountMilestones = ["account_created", "whatsapp_click"] as const;
const assignmentTtlMs = 12 * 60 * 60_000;
// Keep the original 24-hour lifetime, within the WhatsApp binding window.
const attemptTtlMs = 24 * 60 * 60_000;
const classicOrigin = "https://landing.panelbotadmin.com";
const pilotOrigin = "https://mkt.panelbotadmin.com";
const digits = (value: unknown) => String(value ?? "").replace(/\D+/g, "");
const positive = (value: unknown) => Number.isSafeInteger(Number(value)) && Number(value) > 0;

function clientOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host = new URL(request.url).origin;
  return origin && (origin === host || (host === pilotOrigin && origin === classicOrigin)) ? origin : null;
}

function reply(origin: string | null, result: unknown, status = 200) {
  return Response.json(result, { status, headers: {
    "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", Vary: "Origin",
    ...(origin ? { "Access-Control-Allow-Origin": origin } : {}),
  } });
}

export function OPTIONS(request: Request) {
  const origin = clientOrigin(request);
  if (!origin) return reply(null, { error: "origin" }, 403);
  return new Response(null, { status: 204, headers: {
    "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Max-Age": "86400", Vary: "Origin",
  } });
}

function seal(attempt: Attempt, secret: string) {
  const value = Buffer.from(JSON.stringify(attempt)).toString("base64url");
  return value + "." + createHmac("sha256", secret).update("t11-assignment:" + value).digest("base64url");
}

function open(token: unknown, secret: string): Attempt | null {
  if (typeof token !== "string" || token.length > 1024 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [value, signature] = token.split(".");
  const expected = createHmac("sha256", secret).update("t11-assignment:" + value).digest();
  const bytes = Buffer.from(signature, "base64url");
  if (bytes.length !== expected.length || !timingSafeEqual(bytes, expected)) return null;
  const attempt = JSON.parse(Buffer.from(value, "base64url").toString()) as Attempt;
  return { ...attempt, renewUntil: attempt.renewUntil ?? attempt.expires };
}

export async function POST(request: Request) {
  const origin = clientOrigin(request);
  if (!origin || request.headers.get("content-type")?.split(";")[0] !== "application/json") return reply(origin, { error: "origin" }, 403);
  const failure = (status: number, error = "account_unavailable") => reply(origin, { error }, status);
  if (Number(request.headers.get("content-length") || 0) > 4096) return failure(413);
  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 4096) return failure(413);
    let input;
    try { input = JSON.parse(raw); } catch { return failure(422); }
    if (typeof input?.slug !== "string" || !/^[a-z\d][a-z\d_-]{0,79}$/i.test(input.slug)) return failure(422);
    const warmup = input.action === "prewarm";
    if (!warmup && input.action !== "create" && input.action !== "milestone") return failure(422);
    if (warmup && !await allowBootstrap(request)) return failure(429);
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SERVICE_ROLE_KEY;
    const supabaseOrigin = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const assignmentSecret = process.env.TEMPLATE11_ASSIGNMENT_HMAC_KEY;
    if (!serviceKey || !supabaseOrigin || !assignmentSecret || assignmentSecret.length < 32 || assignmentSecret === serviceKey) return failure(503);
    const db = createClient(supabaseOrigin, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: landing, error } = await db.from("landings").select("id,name,landing_tag,config,landing_config,user_id,pixel_id,workspace_currency")
      .eq("name", input.slug).eq("user_id", WHATSAPP_LANDING_PILOT_OWNER).maybeSingle();
    if (error) return failure(503);
    if (!landing || landing.config?.template !== "template11" || Number(landing.landing_config?.layout?.template) !== 11) return failure(404);
    const now = Date.now();
    // Existing pre-pilot proofs may be exchanged within their original lifetime.
    // They cannot authorize creation or milestones until re-signed.
    const currentAttempt = open(input.assignment, assignmentSecret);
    const attempt = currentAttempt ?? (warmup ? open(input.assignment, serviceKey) : null);
    if (warmup) {
      if (input.assignment !== undefined && (!attempt || attempt.landingId !== landing.id ||
          attempt.accountTracking || attempt.renewUntil <= now)) return failure(409, "assignment_invalid");
      // Expiration alone says nothing about the previous provider attempt.
      // Renew its proof for the same destination. Only a definitive rejection
      // from API2 causes the browser to ask for a different destination.
      if (attempt && (!currentAttempt || input.refresh !== "destination_changed")) {
        const renewed = { ...attempt, expires: Math.min(now + assignmentTtlMs, attempt.renewUntil) };
        return reply(origin, { phone: renewed.phone, phoneId: renewed.phoneId, promoCode: renewed.promoCode, eventId: renewed.id,
          assignment: seal(renewed, assignmentSecret), expires: renewed.expires });
      }
      const { data: destination, error: selectionError } = await db.rpc("get_phone_for_landing", {
        p_landing_name: landing.name, p_create_reservation: false,
      });
      if (selectionError) return failure(503);
      const phone = digits(destination?.phone);
      const phoneId = Number(destination?.phoneId);
      const agencyId = Number(destination?.gerencia?.externalId);
      if (!/^\d{7,15}$/.test(phone) || !positive(phoneId) || !positive(agencyId) || !positive(destination?.gerencia?.id)) return failure(409);
      const { data: line, error: lineError } = await db.from("gerencia_phones").select("phone,pbadmin_manager_id")
        .eq("id", phoneId).eq("gerencia_id", destination.gerencia.id).eq("status", "active")
        .eq("kind", "mkt").eq("assignment_role", "acquisition").maybeSingle();
      if (lineError) return failure(503);
      if (!line || digits(line.phone) !== phone || !positive(line.pbadmin_manager_id)) return failure(409);
      const tag = String(landing.landing_tag || "lp").toLowerCase().replace(/[^a-z\d]/g, "").slice(0, 40) || "lp";
      const renewUntil = attempt?.renewUntil ?? now + attemptTtlMs;
      const selected: Attempt = {
        id: attempt?.id ?? randomUUID(), landingId: landing.id, phone, phoneId, managerId: Number(line.pbadmin_manager_id),
        agencyId, promoCode: attempt?.promoCode ?? tag + "-" + randomBytes(6).toString("hex"),
        expires: Math.min(now + assignmentTtlMs, renewUntil), renewUntil,
      };
      return reply(origin, { phone, phoneId, gerencia: destination.gerencia, promoCode: selected.promoCode, eventId: selected.id,
        assignment: seal(selected, assignmentSecret), expires: selected.expires });
    }
    if (!attempt || attempt.landingId !== landing.id) return failure(422, "assignment_invalid");
    if (attempt.expires <= now)
      return input.action === "create" ? failure(409, "assignment_expired") : failure(422);
    if (input.action === "create" && attempt.accountTracking) return failure(422, "assignment_invalid");
    if (input.action === "milestone") {
      const milestone = accountMilestones.find(key => key === input.milestone);
      const rule = milestone && attempt.accountTracking?.rules[milestone];
      if (!milestone || !rule?.capi || !attempt.accountTracking) return failure(422);
      const eventTime = Number(input.eventTime);
      if (!Number.isSafeInteger(eventTime) || eventTime <= 0) return failure(422);
      if (!await allowMktLandingMilestone(attempt.id)) return failure(429);
      const publicRequest = new Request(new URL(origin === classicOrigin ? "/" + landing.name : "/l/" + landing.name, origin),
        { headers: request.headers });
      after(async () => {
        try {
          const event = await reserveAtrioMetaJourney({
            request: publicRequest, landing: { ...landing, pixel_id: attempt.accountTracking!.pixel },
            name: "InitiateCheckout", key: attempt.id, accountMilestone: milestone, accountRule: rule,
            eventTime, fbc: input.fbc, fbp: input.fbp, provenance: input.provenance,
          });
          await event?.deliver();
        } catch { /* Account delivery is independent from analytics. */ }
      });
      return reply(origin, { accepted: true }, 202);
    }
    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (!name || name.length > 80 || /[\u0000-\u001f\u007f]/.test(name)) return failure(422);
    if (!await allowMktLandingCreate(request, attempt.agencyId, attempt.id)) return failure(429);
    if (!process.env.API2_API_KEY || !process.env.API2_API_SECRET) return failure(503);
    const formPhone = landing.landing_config?.template7Capture?.whatsapp === true &&
      typeof input.phone === "string" && /^\+?[1-9]\d{6,14}$/.test(input.phone) ? digits(input.phone) : undefined;
    const endpoint = new URL("/api/v1/bot/mkt/landing/managers/" + attempt.managerId + "/accounts", configuredOrigin(process.env.API2_ORIGIN));
    const result = await fetch(endpoint, { method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(26_000),
      headers: { "Content-Type": "application/json", apikey: process.env.API2_API_KEY, apisecret: process.env.API2_API_SECRET },
      body: JSON.stringify({ name, agency_id: attempt.agencyId, destination: attempt.phone, promo_code: attempt.promoCode, attempt_id: attempt.id, form_phone: formPhone }),
    });
    if (result.status === 409) {
      const rejection = await result.json().catch(() => null);
      if (rejection?.code === "landing_destination_unavailable") return failure(409, "destination_changed");
    }
    if (!result.ok) return failure(503);
    const account = await result.json();
    if (typeof account?.username !== "string" || typeof account?.password !== "string" || typeof account?.app_url !== "string") return failure(503);
    recordConfirmedAccountRegistration({ userId: landing.user_id, landingId: landing.id,
      providerAccountId: attempt.id, promoCode: attempt.promoCode, agencyId: attempt.agencyId });
    const pixel = String(landing.pixel_id || landing.landing_config?.tracking?.pixelId || "").trim();
    const matrix = publishedLandingMetaMatrix(landing.user_id, landing.landing_config);
    const rules = { account_created: matrix?.account_created, whatsapp_click: matrix?.whatsapp_click };
    if (!rules.account_created && /^\d{5,25}$/.test(pixel)) {
      const { data: settings } = await db.from("conversions_pixel_configs").select("send_atrio_initiate_checkout")
        .eq("user_id", landing.user_id).eq("pixel_id", pixel).maybeSingle();
      if (settings?.send_atrio_initiate_checkout) rules.account_created = { event: "InitiateCheckout", pixel: false, capi: true };
    }
    const tracking = /^\d{5,25}$/.test(pixel) && (rules.account_created || rules.whatsapp_click) ? {
      assignment: seal({ ...attempt, expires: attempt.renewUntil, accountTracking: { pixel, rules } }, assignmentSecret),
      pixel,
      events: Object.fromEntries(accountMilestones.flatMap(key => {
        const rule = rules[key];
        return rule ? [[key, { ...rule, eventId: landingAccountEventId(landing, key, attempt.id) }]] : [];
      })),
    } : undefined;
    return reply(origin, { username: account.username, password: account.password, url: account.app_url, tracking });
  } catch { return failure(503); }
}
