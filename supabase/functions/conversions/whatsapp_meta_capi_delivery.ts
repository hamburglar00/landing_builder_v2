import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { metaJourneyReceipt } from "../_shared/meta-journey-receipt.ts";
import { META_CAPI_FETCH_TIMEOUT_MS, postMetaCapi } from "./meta_capi_transport.ts";
import { META_CAPI_DELIVERY } from "./meta_receipt.ts";
import { workspaceCapiEnabled } from "./workspace_capi.ts";
import { normalizeMetaFbc, normalizeMetaFbp } from "./meta_cookies.ts";

export type WhatsappMilestoneMetaEvent = "off" | "Lead" | "CompleteRegistration" | "InitiateCheckout";
type EventName = Exclude<WhatsappMilestoneMetaEvent, "off">;
type Milestone = "first_message" | "username_requested" | "username_sent";
export type WhatsappMilestoneMetaEvents = Record<Milestone, WhatsappMilestoneMetaEvent>;

export type WhatsappPixelSettings = {
  meta_access_token?: string;
  meta_api_version?: string;
  meta_ads_only_capi?: boolean;
  whatsapp_username_meta_event?: string;
  whatsapp_milestone_meta_events?: WhatsappMilestoneMetaEvents | null;
};

export type WhatsappCapiPayload = {
  body: string;
  currency: string;
  fromMetaAds: boolean;
};

export type WhatsappCapiDelivery = {
  event_id: string;
  user_id: string;
  conversion_id: string | null;
  event_name: EventName;
  event_time: number;
  pixel_id: string;
  source_milestone: Milestone;
  whatsapp_delivery_payload: WhatsappCapiPayload;
  whatsapp_delivery_attempts: number;
};

export const WHATSAPP_PIXEL_FIELDS =
  "meta_access_token,meta_api_version,meta_ads_only_capi,whatsapp_username_meta_event,whatsapp_milestone_meta_events";
const RETRY_DELAYS_MINUTES = [5, 30, 120, 720, 2880] as const;
const MAX_ATTEMPTS = 1 + RETRY_DELAYS_MINUTES.length;
const MAX_EVENT_AGE_SECONDS = META_CAPI_DELIVERY.standardTtlSeconds;
const LEASE_MS = 60_000;

export function whatsappEventFor(settings: WhatsappPixelSettings | null, milestone: Milestone): EventName | null {
  const configured = settings?.whatsapp_milestone_meta_events
    ? settings.whatsapp_milestone_meta_events[milestone]
    : milestone === "username_sent" ? settings?.whatsapp_username_meta_event : null;
  return configured === "Lead" || configured === "CompleteRegistration" || configured === "InitiateCheckout" ? configured : null;
}

function clearQueue() {
  return { whatsapp_delivery_payload: null, whatsapp_delivery_due_at: null };
}

// A queued click can expire between attempts. Use the captured payload only,
// never the newer cookies of a different visit to the landing.
function retryBody(original: string, now: number) {
  const body = JSON.parse(original);
  let changed = false;
  for (const event of body.data) {
    const user = event.user_data;
    if (!user) continue;
    for (const key of ["fbc", "fbp"] as const) {
      if (!(key in user)) continue;
      const valid = key === "fbc" ? normalizeMetaFbc(user[key], now) : normalizeMetaFbp(user[key], now);
      if (valid && valid === user[key]) continue;
      if (valid) user[key] = valid;
      else delete user[key];
      changed = true;
    }
  }
  return changed ? JSON.stringify(body) : original;
}

export async function deliverWhatsappCapi(
  db: SupabaseClient,
  job: WhatsappCapiDelivery,
  send = fetch,
  initialSettings?: WhatsappPixelSettings,
) {
  const now = Date.now();
  const attempts = job.whatsapp_delivery_attempts;
  const update = (patch: Record<string, unknown>, attempt: number) => db.from("atrio_meta_journey_events")
    .update(patch).eq("event_id", job.event_id).eq("user_id", job.user_id)
    .eq("delivery_status", "pending").eq("whatsapp_delivery_attempts", attempt);

  const expiresAt = (job.event_time + MAX_EVENT_AGE_SECONDS) * 1000;
  const expired = now >= expiresAt;
  if (attempts >= MAX_ATTEMPTS || expired || !job.conversion_id) {
    const result = await update({
      ...clearQueue(), delivery_status: "failed",
      response_payload: { outcome: expired ? "event_expired" : job.conversion_id ? "attempts_exhausted" : "conversion_unavailable" },
    }, attempts).lte("whatsapp_delivery_due_at", new Date(now).toISOString());
    if (result.error) throw result.error;
    return;
  }

  const payload = job.whatsapp_delivery_payload;
  let settings: WhatsappPixelSettings | null = initialSettings ?? null;
  if (!initialSettings) {
    const [pixel, workspace] = await Promise.all([
      db.from("conversions_pixel_configs").select(WHATSAPP_PIXEL_FIELDS)
        .eq("user_id", job.user_id).eq("pixel_id", job.pixel_id).maybeSingle(),
      db.from("conversions_config").select("capi_workspace_settings,meta_currency")
        .eq("user_id", job.user_id).maybeSingle(),
    ]);
    if (pixel.error || workspace.error) throw pixel.error ?? workspace.error;
    settings = pixel.data;
    let reason: string | undefined;
    if (!settings?.meta_access_token) reason = "pixel_capi_not_configured";
    else if (whatsappEventFor(settings, job.source_milestone) !== job.event_name) reason = "milestone_mapping_changed";
    else if (!workspaceCapiEnabled(workspace.data ?? {}, payload.currency)) reason = "workspace_capi_disabled";
    else if (settings.meta_ads_only_capi && !payload.fromMetaAds) reason = "origin_filtered";
    if (reason) {
      const result = await update({
        ...clearQueue(), delivery_status: "failed",
        response_payload: { outcome: "retry_stopped", reason, currency: payload.currency },
      }, attempts).lte("whatsapp_delivery_due_at", new Date(now).toISOString());
      if (result.error) throw result.error;
      return;
    }
  }

  const attempt = attempts + 1;
  const claimAt = Date.now();
  const leaseUntil = new Date(claimAt + LEASE_MS).toISOString();
  const claim = await update({
    whatsapp_delivery_attempts: attempt,
    whatsapp_delivery_due_at: leaseUntil,
  }, attempts).lte("whatsapp_delivery_due_at", new Date(now).toISOString()).select("event_id").maybeSingle();
  if (claim.error) throw claim.error;
  if (!claim.data) return;

  // The database may acknowledge a claim too late to start the request safely.
  // Return the attempt only while this worker still owns the lease.
  const sendAt = Date.now();
  if (sendAt >= expiresAt || sendAt - claimAt >= LEASE_MS - META_CAPI_FETCH_TIMEOUT_MS) {
    const released = await update({
      whatsapp_delivery_attempts: attempts,
      whatsapp_delivery_due_at: new Date(sendAt).toISOString(),
    }, attempt).eq("whatsapp_delivery_due_at", leaseUntil);
    if (released.error) throw released.error;
    return;
  }
  const apiVersion = settings?.meta_api_version ?? "";
  const version = /^v\d{1,3}\.\d{1,2}$/.test(apiVersion) ? apiVersion : "v25.0";
  let httpStatus: number | null = null;
  let accepted: number | null = null;
  let delivered = false;
  let retryable = true;
  let reply: Record<string, unknown> = { outcome: "transport_error" };
  try {
    const body = attempts ? retryBody(payload.body, sendAt) : payload.body;
    const result = await postMetaCapi(`https://graph.facebook.com/${version}/${job.pixel_id}/events`, body, {
      send, accessToken: settings?.meta_access_token, timeoutMs: META_CAPI_FETCH_TIMEOUT_MS, redirect: "error",
    });
    httpStatus = result.response.status;
    delivered = result.receipt.accepted;
    retryable = result.receipt.retryable;
    let parsed: unknown;
    try { parsed = JSON.parse(result.responseText); } catch { /* No structured Meta receipt. */ }
    reply = metaJourneyReceipt(parsed);
    accepted = typeof reply.events_received === "number" ? reply.events_received : null;
  } catch { /* Network failures can be retried with the original event identity. */ }

  const delayMinutes = RETRY_DELAYS_MINUTES[attempt - 1];
  const shouldRetry = retryable && delayMinutes !== undefined;
  const result = await update({
    ...(shouldRetry ? {
      whatsapp_delivery_due_at: new Date(Math.min(Date.now() + delayMinutes * 60_000, expiresAt)).toISOString(),
    } : clearQueue()),
    delivery_status: delivered ? "sent" : shouldRetry ? "pending" : "failed",
    http_status: httpStatus, events_received: accepted, response_payload: reply,
  }, attempt).eq("whatsapp_delivery_due_at", leaseUntil);
  if (result.error) throw result.error;
}

export async function retryWhatsappCapi(db: SupabaseClient, send = fetch): Promise<void> {
  const { data, error } = await db.from("atrio_meta_journey_events")
    .select("event_id,user_id,conversion_id,event_name,event_time,pixel_id,source_milestone,whatsapp_delivery_payload,whatsapp_delivery_attempts")
    .eq("delivery_status", "pending").lte("whatsapp_delivery_due_at", new Date().toISOString())
    .order("whatsapp_delivery_due_at").limit(8);
  if (error) throw error;
  const results = await Promise.allSettled((data as WhatsappCapiDelivery[] ?? []).map(job => deliverWhatsappCapi(db, job, send)));
  const failures = results.filter(result => result.status === "rejected").length;
  if (failures) console.error("[retry-failed-conversions] WhatsApp CAPI rows unavailable", { failures });
}
