import { deliverMetaEvent, META_CAPI_DELIVERY, metaDeliveryLimit, nextMetaDelivery } from "./metaReceipt";
import { metaVisitorId, scopedFbc, visitCookie } from "./metaVisit";
import { createHash } from "node:crypto";
import { getSupabaseServerClient } from "../supabase/server";
import { resolveEffectiveLandingConfig } from "../landing/effectiveLandingConfig";
import { templateNumberForOption, usesAtrioTemplate } from "../landing/template-classification";
import { normalizePublicClientIp } from "./clientIpProof";
import { metaJourneyReceipt } from "./metaJourneyReceipt";

export type AtrioJourneyEvent = "ViewContent" | "InitiateCheckout";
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

export function currentVisitFbc(value: unknown, provenance: unknown, landingId: string, pixelId: string, currency: string) {
  return scopedFbc(value, provenance, landingId, pixelId, currency, false);
}

export async function reserveAtrioMetaJourney(input: {
  request: Request;
  landing: Landing;
  name: AtrioJourneyEvent;
  key: string;
  fbc?: unknown;
  fbp?: unknown;
  provenance?: unknown;
  externalId?: unknown;
}) {
  const { landing, name } = input;
  const raw = resolveEffectiveLandingConfig(landing.config, landing.landing_config);
  const isAtrio = raw.ctaDestination === "atrio";
  const isWhatsApp = raw.ctaDestination === "whatsapp" ||
    (!raw.ctaDestination && !usesAtrioTemplate(templateNumberForOption(String(raw.template))));
  if (name === "ViewContent") {
    if ((!isAtrio && !isWhatsApp) || !sessionIdPattern.test(input.key)) return null;
  } else if (!isAtrio) {
    return null;
  }
  const source = sourceUrl(input.request, landing.name);
  if (!source) return null;
  const sources = landing.landing_config as { tracking?: { pixelId?: string } } | null;
  const pixel = String(landing.pixel_id || sources?.tracking?.pixelId || "").trim();
  if (!/^\d{5,25}$/.test(pixel)) return null;
  const fbc = name === "ViewContent"
    ? currentVisitFbc(input.fbc, input.provenance, landing.id, pixel, landing.workspace_currency)
    : scopedFbc(input.fbc, input.provenance, landing.id, pixel, landing.workspace_currency, true);
  if (name === "ViewContent" && !fbc) return null;
  const browserEnabled = name === "ViewContent" && raw.sendViewContentPixel === true;
  const eventId = createHash("sha256").update([landing.user_id, name, name === "ViewContent" ? landing.id : "", input.key].join(":")).digest("hex");
  const browserEvent = browserEnabled ? { eventId, pixel, browserEnabled, async deliver() {} } : null;
  const db = getSupabaseServerClient();
  const settings = await journeySettings(db, landing.user_id, pixel, landing.workspace_currency, isAtrio, name, Boolean(fbc))
    .catch(error => {
      if (!browserEvent) throw error;
      return null;
    });
  if (!settings) return browserEvent;
  const fbp = visitCookie("fbp", input.fbp);
  const visitor = metaVisitorId(input.externalId);
  const stamp = Math.floor(Date.now() / 1_000);
  const event = { event_name: name, event_time: stamp, event_id: eventId, action_source: "website", event_source_url: source };
  const agent = (input.request.headers.get("user-agent") || "").slice(0, 1000);
  const ip = normalizePublicClientIp(input.request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "");
  const context: WebContext = {
    currency: landing.workspace_currency, atrio: isAtrio,
    user_data: {
      ...(fbc ? { fbc } : {}), ...(fbp ? { fbp } : {}),
      external_id: [createHash("sha256").update(visitor || input.key).digest("hex")],
      ...(agent ? { client_user_agent: agent } : {}), ...(ip ? { client_ip_address: ip } : {}),
    },
  };
  const job = {
    event_id: eventId, user_id: landing.user_id, landing_id: landing.id, pixel_id: pixel, event_name: name, event_time: stamp,
    source_milestone: name === "ViewContent" ? "landing_view" : "account_created",
    ...(name === "ViewContent" ? { view_click_fingerprint: createHash("sha256").update([landing.user_id, landing.id, fbc].join(":")).digest("hex") } : {}),
    input_payload: name === "ViewContent" ? { event_name: "AtrioMetaView", landing_id: landing.id } : { landing_id: landing.id, created: true },
    request_payload: { data: [event] },
    web_delivery_context: context, web_delivery_attempts: 1, web_delivery_due_at: leaseUntil(),
  };
  const { data: claim, error } = await db.from("atrio_meta_journey_events").upsert(
    job, { onConflict: "event_id", ignoreDuplicates: true }).select("event_id").maybeSingle();
  if (error) {
    if (browserEvent) return browserEvent;
    throw Error("Meta journey event could not be reserved");
  }
  return {
    eventId, pixel, browserEnabled,
    async deliver() {
      if (claim) await sendWebJourney(db, job, settings);
    },
  };
}

type Db = ReturnType<typeof getSupabaseServerClient>;
type WebContext = { currency: string; atrio: boolean; user_data: { fbc?: string; external_id: string[] } };
type WebJob = {
  event_id: string; user_id: string; event_time: number; event_name: AtrioJourneyEvent; pixel_id: string;
  request_payload: { data: Array<{ event_id: string; event_name: string; event_time: number }> };
  web_delivery_attempts: number; web_delivery_context: WebContext;
};
const leaseUntil = () => new Date(Date.now() + META_CAPI_DELIVERY.webLeaseMs).toISOString();
const cleanup = { web_delivery_context: null, web_delivery_due_at: null };

async function saveWebResult(db: Db, job: WebJob, fields: Record<string, unknown>) {
  // A response from a previous process cannot overwrite the new owner's result.
  const saved = await db.from("atrio_meta_journey_events").update(fields)
    .eq("event_id", job.event_id).eq("web_delivery_attempts", job.web_delivery_attempts)
    .eq("delivery_status", "pending");
  if (saved.error) throw Error("Meta journey result could not be saved");
}

async function sendWebJourney(db: Db, job: WebJob, settings: {meta_api_version?: string; meta_access_token: string}) {
  const version = /^v\d{1,3}\.\d{1,2}$/.test(settings.meta_api_version || "") ? settings.meta_api_version : "v25.0";
  const body = JSON.stringify({data: [{...job.request_payload.data[0], user_data: job.web_delivery_context.user_data}]});
  const result = await deliverMetaEvent({
    url: "https://graph.facebook.com/" + version + "/" + job.pixel_id + "/events",
    token: settings.meta_access_token, body, name: job.event_name, eventTime: job.event_time,
    claim: job.web_delivery_attempts,
  });
  let reply;
  try { reply = JSON.parse(result.responseText ?? "null"); } catch { reply = null; }
  const receipt = result.reason === "expired" ? { outcome: "retry_expired" }
    : result.httpStatus === null ? { outcome: "transport_error" } : metaJourneyReceipt(reply);
  const due = result.retryable ? nextMetaDelivery(job.event_name, job.event_time, job.web_delivery_attempts) : null;
  await saveWebResult(db, job, {
    delivery_status: result.accepted ? "sent" : due ? "pending" : "failed",
    http_status: result.httpStatus, events_received: typeof reply?.events_received === "number" ? reply.events_received : null,
    response_payload: receipt,
    ...(due ? { web_delivery_due_at: due } : cleanup),
  });
}

const expiryCutoff = (now: number) => Math.floor(now / 1000) - META_CAPI_DELIVERY.webTtlSeconds;
const expired = { ...cleanup, delivery_status: "failed", response_payload: { outcome: "retry_expired" } };

async function recoverWebJourney(db: Db, job: WebJob & { web_delivery_due_at: string }) {
  // Match the selected lease as well as the counter. Another worker may defer
  // this job without incrementing the counter while we read the settings.
  const changeDueJob = (fields: Record<string, unknown>) => db.from("atrio_meta_journey_events").update(fields)
    .eq("event_id", job.event_id).eq("delivery_status", "pending")
    .eq("web_delivery_attempts", job.web_delivery_attempts).eq("web_delivery_due_at", job.web_delivery_due_at);
  const invalid = job.web_delivery_attempts >= metaDeliveryLimit(job.event_name) || job.event_time <= expiryCutoff(Date.now()) ||
    !["ViewContent","InitiateCheckout"].includes(job.event_name) || !job.web_delivery_context?.user_data?.external_id?.length ||
    !/^\d{5,25}$/.test(job.pixel_id) || job.request_payload?.data?.[0]?.event_id !== job.event_id ||
    job.request_payload.data[0].event_name !== job.event_name || job.request_payload.data[0].event_time !== job.event_time;
  if (invalid) {
    const closed = await changeDueJob(expired);
    if (closed.error) throw Error("Meta journey expiration failed");
    return;
  }
  const context = job.web_delivery_context;
  const settings = await journeySettings(db, job.user_id, job.pixel_id, context.currency, context.atrio, job.event_name, Boolean(context.user_data.fbc))
    .catch(async error => {
      await changeDueJob({ web_delivery_due_at: new Date(Date.now() + 60_000).toISOString() });
      throw error;
    });
  if (!settings || job.event_time <= expiryCutoff(Date.now())) {
    const closed = await changeDueJob(settings ? expired : {
      ...cleanup, delivery_status: "failed", response_payload: { outcome: "delivery_disabled" },
    });
    if (closed.error) throw Error("Meta journey closure failed");
    return;
  }
  const next = job.web_delivery_attempts + 1;
  const reserved = await changeDueJob({
    web_delivery_attempts: next, web_delivery_due_at: leaseUntil(),
  }).select("event_id").maybeSingle();
  if (reserved.error) throw Error("Meta recovery reservation failed");
  if (reserved.data?.event_id !== job.event_id) return;
  await sendWebJourney(db, { ...job, web_delivery_attempts: next }, settings);
}

export async function recoverWebJourneys(limit = 50) {
  const db = getSupabaseServerClient();
  const started = Date.now();
  const cutoff = expiryCutoff(started);
  // Expiry applies to all web leases, including future retries. Legacy and
  // WhatsApp-only rows have no web deadline and remain untouched.
  const sweep = await db.from("atrio_meta_journey_events").update(expired)
    .eq("delivery_status", "pending").not("web_delivery_due_at", "is", null).lte("event_time", cutoff);
  if (sweep.error) throw Error("Meta journey expiration failed");

  const budget = Math.min(50, Math.floor(limit));
  let processed = 0;
  let incomplete = false;
  const attempted = new Set<string>();
  while (processed < budget && Date.now() - started < 35_000) {
    const size = Math.min(5, budget - processed);
    const { data, error } = await db.from("atrio_meta_journey_events")
      .select("event_id,user_id,event_name,event_time,pixel_id,request_payload,web_delivery_context,web_delivery_attempts,web_delivery_due_at")
      .eq("delivery_status", "pending").gt("event_time", cutoff).lte("web_delivery_due_at", new Date(started).toISOString())
      .order("web_delivery_due_at").order("event_id").limit(size);
    if (error) throw Error("Meta journey queue unavailable");
    const jobs = (data || []).filter(job => !attempted.has(job.event_id));
    for (const job of jobs) attempted.add(job.event_id);
    const results = await Promise.allSettled(jobs.map(job => recoverWebJourney(db, job)));
    if (results.some(item => item.status === "rejected")) incomplete = true;
    processed += results.length;
    if (results.length < size) break;
  }
  if (incomplete) throw Error("Meta journey recovery incomplete");
  return processed;
}

async function journeySettings(db: Db, userId: string, pixel: string, currency: string, isAtrio: boolean, name: AtrioJourneyEvent, fbc: boolean) {
  const [pixelResult, workspaceResult] = await Promise.all([
    db.from("conversions_pixel_configs").select("meta_access_token,meta_api_version,meta_ads_only_capi,send_atrio_view_content,send_atrio_initiate_checkout,send_whatsapp_view_content")
      .eq("user_id", userId).eq("pixel_id", pixel).maybeSingle(),
    db.from("conversions_config").select("capi_workspace_settings").eq("user_id", userId).maybeSingle(),
  ]);
  if (pixelResult.error || workspaceResult.error) {
    throw Error("Meta journey configuration unavailable");
  }
  const settings = pixelResult.data;
  if (!settings?.meta_access_token || workspaceResult.data?.capi_workspace_settings?.[currency] === false) return null;
  const sendViewContent = isAtrio ? settings.send_atrio_view_content : settings.send_whatsapp_view_content;
  if (name === "ViewContent" ? !sendViewContent
      : !settings.send_atrio_initiate_checkout || settings.meta_ads_only_capi && !fbc) return null;
  return settings;
}
