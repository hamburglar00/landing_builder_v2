import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import type { MktUsernameDelivery } from "./mkt_whatsapp_username.ts";
import { normalizeCurrencyCode } from "./shared.ts";
import { workspaceCapiEnabled } from "./workspace_capi.ts";
import { deliverWhatsappCapi, WHATSAPP_PIXEL_FIELDS, whatsappEventFor } from "./whatsapp_meta_capi_delivery.ts";
import { snapshotLandingMetaMatrix } from "../_shared/landing-meta-matrix.ts";
export type { WhatsappMilestoneMetaEvents } from "./whatsapp_meta_capi_delivery.ts";

async function hash(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function sendMktWhatsAppUsernameMeta(
  db: SupabaseClient,
  lead: MktUsernameDelivery,
  send = fetch,
) {
  if (lead.occurredAt < Math.floor(Date.now() / 1000) - 7 * 86400) return;
  const conversion = await db.from("conversions")
    .select("user_id,landing_id,promo_code,pixel_id,meta_pixel_id,fbc,fbp,from_meta_ads,currency,test_event_code,landing_meta_matrix")
    .eq("id", lead.conversionId).eq("user_id", lead.userId).maybeSingle();
  if (conversion.error) throw conversion.error;
  const source = conversion.data;
  if (!source?.landing_id || source.promo_code?.toLowerCase() !== lead.promo.toLowerCase()) return;
  const pixel = String(source.pixel_id || source.meta_pixel_id || "");
  const validPixel = /^\d{5,25}$/.test(pixel);
  const [pixelResult, workspaceResult] = await Promise.all([
    validPixel ? db.from("conversions_pixel_configs")
      .select(WHATSAPP_PIXEL_FIELDS)
      .eq("user_id", lead.userId).eq("pixel_id", pixel).maybeSingle() : { data: null, error: null },
    db.from("conversions_config").select("capi_workspace_settings,meta_currency")
      .eq("user_id", lead.userId).maybeSingle(),
  ]);
  if (pixelResult.error || workspaceResult.error) throw pixelResult.error ?? workspaceResult.error;
  const settings = pixelResult.data;
  const milestone = lead.milestone ?? "sent";
  const mappingKey = milestone === "first_message" ? "first_message"
    : milestone === "requested" ? "username_requested" : "username_sent";
  const rule = snapshotLandingMetaMatrix(source)?.[mappingKey];
  const event = rule?.event ?? whatsappEventFor(settings, mappingKey);
  let omissionReason: string | null = null;
  if (!validPixel) omissionReason = "pixel_unavailable";
  else if (!settings) omissionReason = "pixel_capi_not_configured";
  else if (!event) omissionReason = "milestone_not_mapped";
  else if (rule && !rule.capi) omissionReason = "landing_capi_disabled";
  else if (!workspaceCapiEnabled(workspaceResult.data ?? {}, source.currency)) omissionReason = "workspace_capi_disabled";
  else if (settings.meta_ads_only_capi && source.from_meta_ads !== true) omissionReason = "origin_filtered";
  else if (!settings.meta_access_token) omissionReason = "pixel_capi_not_configured";

  const eventId = await hash([
    milestone === "sent" ? "whatsapp-mkt-username" : `whatsapp-${milestone}`,
    lead.userId,
    lead.leadId,
  ].join(":"));
  const currency = normalizeCurrencyCode(source.currency, workspaceResult.data?.meta_currency);
  const eventFields = { event_name: event, event_id: eventId, event_time: lead.occurredAt, action_source: "chat",
    ...(event === "Purchase" ? { custom_data: { value: 0, currency } } : {}) };
  const payload = omissionReason ? null : {
    currency,
    fromMetaAds: source.from_meta_ads === true,
    ...(rule ? { frozenLandingRule: true as const } : {}),
    body: JSON.stringify({
      ...(source.test_event_code ? { test_event_code: source.test_event_code } : {}),
      data: [{
        ...eventFields,
        user_data: {
          ph: [await hash(lead.phone)],
          ...(/^fb\.1\.\d{13}\.[A-Za-z0-9_.-]{1,490}$/.test(source.fbc || "") ? { fbc: source.fbc } : {}),
          ...(/^fb\.\d\.\d{13}\.\d{1,24}$/.test(source.fbp || "") ? { fbp: source.fbp } : {}),
        },
      }],
    }),
  };
  const queue = payload ? {
    whatsapp_delivery_payload: payload,
    whatsapp_delivery_due_at: new Date().toISOString(),
  } : {};
  const trace = {
    landing_id: source.landing_id,
    pixel_id: validPixel ? pixel : "", event_name: event, event_time: lead.occurredAt,
    source_milestone: mappingKey,
    input_payload: lead.inputTrace ?? null,
    request_payload: omissionReason ? null : { data: [eventFields] },
  };
  const { data: claim, error } = await db.from("atrio_meta_journey_events").upsert({
    ...trace, ...queue, event_id: eventId, user_id: lead.userId, conversion_id: lead.conversionId,
    ...(omissionReason ? {
      delivery_status: "skipped",
      response_payload: {
        reason: omissionReason,
        currency,
      },
    } : {}),
  }, { onConflict: "event_id", ignoreDuplicates: true }).select("event_id").maybeSingle();
  if (error) throw error;
  if (!payload || !event || !settings) return;
  if (!claim) {
    // A new delivery can become eligible after a configuration change. The
    // status filter makes this transition single-writer across concurrent sends.
    const resumed = await db.from("atrio_meta_journey_events")
      .update({ ...trace, ...queue, delivery_status: "pending", response_payload: null })
      .eq("event_id", eventId).eq("user_id", lead.userId).eq("conversion_id", lead.conversionId)
      .eq("delivery_status", "skipped").eq("whatsapp_delivery_attempts", 0).select("event_id").maybeSingle();
    if (resumed.error) throw resumed.error;
    if (!resumed.data) return;
  }

  await deliverWhatsappCapi(db, {
    event_id: eventId, user_id: lead.userId, conversion_id: lead.conversionId,
    event_name: event, event_time: lead.occurredAt, pixel_id: pixel, source_milestone: mappingKey,
    whatsapp_delivery_payload: payload, whatsapp_delivery_attempts: 0,
  }, send, settings);
}
