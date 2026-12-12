import { createHash } from "node:crypto";
import { getSupabaseServerClient } from "../supabase/server";
import { resolveEffectiveLandingConfig } from "../landing/effectiveLandingConfig";
import { templateNumberForOption, usesAtrioTemplate } from "../landing/template-classification";
import { normalizePublicClientIp } from "./clientIpProof";
import { metaJourneyReceipt } from "./metaJourneyReceipt";
import { publishedLandingMetaMatrix, type LandingMetaRule } from "./landingMetaMatrix";

export type AtrioJourneyEvent = "ViewContent" | "InitiateCheckout";
export type LandingAccountMilestone = "account_created" | "whatsapp_click";
type Landing = { id: string; name: string; user_id: string; workspace_currency: string; pixel_id?: string | null; config: unknown; landing_config: unknown };
const allowedOrigins = new Set(["https://mkt.panelbotadmin.com", "https://landing.panelbotadmin.com"]);
const sessionIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

function sourceUrl(request: Request, slug: string) {
  const origin = new URL(request.url).origin;
  if (!allowedOrigins.has(origin)) {
    const scopedUrl = request.headers.get("x-builder-verified-landing-source");
    if (!scopedUrl) return null;
    try {
      const gateway = new URL(scopedUrl);
      if (gateway.origin === origin && gateway.protocol === "https:") return gateway.origin + gateway.pathname;
    } catch { /* No verified route supplied. */ }
    return null;
  }
  const candidate = request.headers.get("referer");
  try {
    const url = new URL(candidate || "", origin);
    if (url.origin === origin && ["/" + slug, "/l/" + slug].includes(url.pathname.replace(/\/$/, ""))) return url.origin + url.pathname;
  } catch { /* Canonical public URL remains available. */ }
  return new URL(origin.includes("mkt.") ? "/l/" + slug : "/" + slug, origin).toString();
}

function normalizeFbc(value: unknown) {
  if (typeof value !== "string" || !/^fb\.1\.\d{13}\.[A-Za-z0-9_-]{1,450}(?:\.[A-Za-z0-9_-]{1,40})?$/.test(value)) return "";
  const time = Number(value.split(".")[2]);
  return time >= Date.now() - 90 * 86400_000 && time <= Date.now() + 60_000 ? value : "";
}

export function currentVisitFbc(value: unknown, provenance: unknown, landingId: string, pixelId: string, currency: string) {
  if (!provenance || typeof provenance !== "object") return "";
  const p = provenance as Record<string, unknown>;
  const fbc = normalizeFbc(value);
  const captured = Number(p.captured_at);
  if (!fbc || p.version !== 2 || p.landing_id !== landingId || p.pixel_id !== pixelId ||
      p.workspace_currency !== currency || p.entry_source !== p.fbc_source ||
      !["url", "referrer", "sdk_fresh"].includes(String(p.entry_source)) ||
      captured !== Number(fbc.split(".")[2]) || captured < Date.now() - 30 * 60_000) return "";
  return fbc;
}

export function landingAccountEventId(landing: Pick<Landing, "user_id" | "id">, milestone: LandingAccountMilestone, key: string) {
  return createHash("sha256").update([landing.user_id, milestone, landing.id, key].join(":")).digest("hex");
}

export async function reserveAtrioMetaJourney(input: {
  request: Request;
  landing: Landing;
  name: AtrioJourneyEvent;
  key: string;
  fbc?: unknown;
  fbp?: unknown;
  provenance?: unknown;
  accountMilestone?: LandingAccountMilestone;
  accountRule?: LandingMetaRule;
  eventTime?: number;
}) {
  const { landing, name, accountMilestone } = input;
  const raw = resolveEffectiveLandingConfig(landing.config, landing.landing_config);
  const isAtrio = raw.ctaDestination === "atrio";
  const isWhatsApp = raw.ctaDestination === "whatsapp" ||
    (!raw.ctaDestination && !usesAtrioTemplate(templateNumberForOption(String(raw.template))));
  if (name === "ViewContent") {
    if ((!isAtrio && !isWhatsApp) || !sessionIdPattern.test(input.key)) return null;
  } else if (accountMilestone ? !isWhatsApp || raw.template !== "template11" || !sessionIdPattern.test(input.key) : !isAtrio) {
    return null;
  }
  const source = sourceUrl(input.request, landing.name);
  if (!source) return null;
  const sources = landing.landing_config as { tracking?: { pixelId?: string } } | null;
  const pixel = String(landing.pixel_id || sources?.tracking?.pixelId || "").trim();
  if (!/^\d{5,25}$/.test(pixel)) return null;
  const fbc = name === "ViewContent" || accountMilestone
    ? currentVisitFbc(input.fbc, input.provenance, landing.id, pixel, landing.workspace_currency)
    : normalizeFbc(input.fbc);
  if (name === "ViewContent" && !fbc) return null;
  const viewRule = name === "ViewContent" ? publishedLandingMetaMatrix(landing.user_id, landing.landing_config)?.landing_view : undefined;
  const rule = accountMilestone ? input.accountRule : viewRule;
  if (rule && !rule.pixel && !rule.capi) return null;
  const eventName = rule?.event ?? name;
  const browserEnabled = rule?.pixel ?? (name === "ViewContent" && raw.sendViewContentPixel === true);
  const eventId = accountMilestone ? landingAccountEventId(landing, accountMilestone, input.key)
    : createHash("sha256").update([landing.user_id, name, name === "ViewContent" ? landing.id : "", input.key].join(":")).digest("hex");
  const browserEvent = browserEnabled ? { eventId, eventName, pixel, browserEnabled, async deliver() {} } : null;
  if (rule?.capi === false) return browserEvent;
  const db = getSupabaseServerClient();
  const [pixelResult, workspaceResult] = await Promise.all([
    db.from("conversions_pixel_configs").select("meta_access_token,meta_api_version,meta_ads_only_capi,send_atrio_view_content,send_atrio_initiate_checkout,send_whatsapp_view_content")
      .eq("user_id", landing.user_id).eq("pixel_id", pixel).maybeSingle(),
    db.from("conversions_config").select("capi_workspace_settings").eq("user_id", landing.user_id).maybeSingle(),
  ]);
  if (pixelResult.error || workspaceResult.error) {
    if (browserEvent) return browserEvent;
    throw Error("Meta journey configuration unavailable");
  }
  const settings = pixelResult.data;
  if (!settings?.meta_access_token || workspaceResult.data?.capi_workspace_settings?.[landing.workspace_currency] === false) return browserEvent;
  const sendViewContent = isAtrio ? settings.send_atrio_view_content : settings.send_whatsapp_view_content;
  const legacyEnabled = name === "ViewContent" ? sendViewContent : accountMilestone !== "whatsapp_click" && settings.send_atrio_initiate_checkout;
  if (!(rule?.capi ?? legacyEnabled) || (name !== "ViewContent" && settings.meta_ads_only_capi && !fbc)) return browserEvent;
  const fbp = typeof input.fbp === "string" && /^fb\.\d\.\d{13}\.\d{1,24}$/.test(input.fbp) ? input.fbp : "";
  const now = Math.floor(Date.now() / 1000);
  const stamp = input.eventTime && input.eventTime >= now - 300 && input.eventTime <= now + 10 ? input.eventTime : now;
  const event = { event_name: eventName, event_time: stamp, event_id: eventId, action_source: "website", event_source_url: source,
    ...(eventName === "Purchase" ? { custom_data: { value: 0, currency: landing.workspace_currency } } : {}) };
  const conversion = accountMilestone ? await db.from("conversions").select("id").eq("user_id", landing.user_id)
    .eq("landing_id", landing.id).eq("contact_event_id", input.key).maybeSingle() : null;
  if (conversion?.error) throw Error("Landing conversion lookup unavailable");
  const { data: claim, error } = await db.from("atrio_meta_journey_events").upsert({
    event_id: eventId, user_id: landing.user_id, landing_id: landing.id, pixel_id: pixel, event_name: eventName, event_time: stamp,
    source_milestone: accountMilestone ?? (name === "ViewContent" ? "landing_view" : "account_created"),
    ...(conversion?.data ? { conversion_id: conversion.data.id } : {}),
    ...(name === "ViewContent" ? { view_click_fingerprint: createHash("sha256").update([landing.user_id, landing.id, fbc].join(":")).digest("hex") } : {}),
    input_payload: name === "ViewContent" ? { event_name: "AtrioMetaView", landing_id: landing.id } : { landing_id: landing.id, created: true },
    request_payload: { data: [event] },
  }, { onConflict: "event_id", ignoreDuplicates: true }).select("event_id").maybeSingle();
  if (error) {
    if (browserEvent) return browserEvent;
    throw Error("Meta journey event could not be reserved");
  }
  const version = /^v\d{1,3}\.\d{1,2}$/.test(settings.meta_api_version || "") ? settings.meta_api_version : "v25.0";
  return {
    eventId,
    eventName,
    pixel,
    browserEnabled,
    async deliver() {
      if (!claim) return;
      let status = "failed";
      let httpStatus: number | null = null;
      let accepted: number | null = null;
      let receipt: Record<string, unknown> = { outcome: "transport_error" };
      const agent = (input.request.headers.get("user-agent") || "").slice(0, 1000);
      const ip = normalizePublicClientIp(input.request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "");
      try {
        const response = await fetch("https://graph.facebook.com/" + version + "/" + pixel + "/events", {
          method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000),
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + settings.meta_access_token },
          body: JSON.stringify({ data: [{
            ...event,
            user_data: {
              ...(fbc ? { fbc } : {}), ...(fbp ? { fbp } : {}),
              external_id: [createHash("sha256").update(input.key).digest("hex")],
              ...(agent ? { client_user_agent: agent } : {}), ...(ip ? { client_ip_address: ip } : {}),
            },
          }] }),
        });
        httpStatus = response.status;
        const reply = await response.json().catch(() => null);
        receipt = metaJourneyReceipt(reply);
        accepted = typeof reply?.events_received === "number" ? reply.events_received : null;
        if (response.ok && !reply?.error && accepted === 1) status = "sent";
      } catch { /* The transport status is recorded without leaking a token. */ }
      const saved = await db.from("atrio_meta_journey_events").update({
        delivery_status: status, http_status: httpStatus, events_received: accepted, response_payload: receipt,
      }).eq("event_id", eventId);
      if (saved.error) throw Error("Meta journey result could not be saved");
    },
  };
}
