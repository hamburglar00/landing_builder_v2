import { usesAtrioTemplate } from "../_shared/landing-template.ts";
import { landingMetaPurchaseRule, snapshotLandingMetaMatrix } from "../_shared/landing-meta-matrix.ts";
import { WHATSAPP_LANDING_PILOT_OWNER } from "../_shared/whatsapp-landing-pilot.ts";

type RecordValue = Record<string, unknown>;
const object = (value: unknown): RecordValue => value && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : {};
export type LandingCtaEvent = "Lead" | "CompleteRegistration";

type CaptureRow = {
  user_id?: unknown;
  landing_meta_matrix?: unknown;
  purchase_type?: "first" | "repeat" | null;
  contact_payload_raw?: unknown;
  contact_event_id?: unknown;
  contact_event_time?: unknown;
  atrio_id?: unknown;
  atrio_players_id?: unknown;
  promo_code?: unknown;
  assigned_gerencia_id?: unknown;
  assigned_gerencia_external_id?: unknown;
  assigned_gerencia_name?: unknown;
  assigned_gerencia_label?: unknown;
};

/** Only the resolved, published landing can select the event. Strip browser markers. */
export function freezeLandingCtaEvent(payload: RecordValue, publishedValue: unknown, scope?: { owner: unknown; pixel: unknown }): RecordValue {
  const clean = { ...payload };
  delete clean.landing_cta_meta_event;
  delete clean.landing_cta_channel;
  delete clean.landing_cta_event_version;
  delete clean.landing_cta_browser_config_mismatch;
  delete clean.landing_meta_cta_aligned;
  const published = object(publishedValue), layout = object(published.layout), tracking = object(published.tracking);
  const matrix = snapshotLandingMetaMatrix({ user_id: scope?.owner, landing_meta_matrix: tracking.metaMatrix });
  if (matrix?.landing_cta && payload.source_platform === "landing" && payload.cta_destination === "whatsapp") {
    return { ...clean, ...(Number(layout.template) === 11 ? { landing_cta_channel: "t11" } : {}),
      landing_meta_cta_aligned: payload.landing_meta_cta_event === matrix.landing_cta.event &&
      String(payload.meta_pixel_id || payload.pixel_id || "") === String(scope?.pixel || tracking.pixelId || "") &&
      payload.sendContactPixel === matrix.landing_cta.pixel };
  }
  if (scope?.owner === WHATSAPP_LANDING_PILOT_OWNER && Number(layout.template) === 11 &&
      payload.source_platform === "landing" && payload.cta_destination === "whatsapp" &&
      payload.lead_capture_form === true && String(payload.form_fn ?? "").trim()) {
    const selected = tracking.ctaMetaEvent === "CompleteRegistration" ? "CompleteRegistration" : "Lead";
    return { ...clean, landing_cta_event_version: 1, landing_cta_meta_event: selected, landing_cta_channel: "t11",
      ...(payload.cta_meta_event !== selected ? { landing_cta_browser_config_mismatch: true } : {}) };
  }
  if (!usesAtrioTemplate(Number(layout.template)) || String(payload.source_platform).toLowerCase() !== "landing" ||
    payload.cta_destination !== "atrio" || payload.lead_capture_form !== true || !String(payload.form_fn ?? "").trim()) return clean;
  // An old tab still sends Contact. Do not pair it with another server event.
  if (payload.cta_meta_event !== "Lead" && payload.cta_meta_event !== "CompleteRegistration") return clean;
  const selected = tracking.ctaMetaEvent === "CompleteRegistration" ? "CompleteRegistration" : "Lead";
  return { ...clean, landing_cta_event_version: 1, landing_cta_meta_event: selected,
    ...(payload.cta_meta_event !== selected ? { landing_cta_browser_config_mismatch: true } : {}) };
}

/** Frozen capture is reused by initial CAPI and its existing bounded retries. */
export function frozenLandingCtaEvent(row: CaptureRow): LandingCtaEvent | null {
  try {
    const payload = object(JSON.parse(String(row.contact_payload_raw ?? "")));
    return payload.landing_cta_event_version === 1 && payload.source_platform === "landing" &&
      (payload.cta_destination === "atrio" || row.user_id === WHATSAPP_LANDING_PILOT_OWNER &&
        payload.cta_destination === "whatsapp" && payload.landing_cta_channel === "t11") &&
      String(payload.contact_event_id || payload.event_id || "") === String(row.contact_event_id || "") && Boolean(row.contact_event_id) &&
      (payload.landing_cta_meta_event === "Lead" || payload.landing_cta_meta_event === "CompleteRegistration")
      ? payload.landing_cta_meta_event : null;
  } catch { return null; }
}

/** Keep the captured CTA identity for lineage/deduplication; store its actual Meta milestone separately. */
export function landingCtaStoragePatch(row: CaptureRow): RecordValue {
  const selected = frozenLandingCtaEvent(row);
  if (!selected || isTemplate11Cta(row)) return {};
  const stage = selected === "Lead" ? "lead" : "registration";
  return {
    estado: stage,
    [`${stage}_event_id`]: row.contact_event_id,
    [`${stage}_event_time`]: row.contact_event_time,
    [`${stage}_payload_raw`]: row.contact_payload_raw,
    [`${stage}_atrio_id`]: row.atrio_id || "",
    [`${stage}_atrio_players_id`]: row.atrio_players_id || "",
    [`${stage}_incoming_promo_code`]: row.promo_code || "",
    [`${stage}_agency_id`]: row.assigned_gerencia_external_id ? String(row.assigned_gerencia_external_id) : "",
    [`${stage}_gerencia_id`]: row.assigned_gerencia_id ?? null,
    [`${stage}_gerencia_external_id`]: row.assigned_gerencia_external_id ?? null,
    [`${stage}_gerencia_name`]: row.assigned_gerencia_name || "",
    [`${stage}_gerencia_label`]: row.assigned_gerencia_label || "",
  };
}

function isTemplate11Cta(row: CaptureRow) {
  if (row.user_id !== WHATSAPP_LANDING_PILOT_OWNER) return false;
  try { return object(JSON.parse(String(row.contact_payload_raw ?? ""))).landing_cta_channel === "t11"; }
  catch { return false; }
}

/** Contact retry counters belong to the captured CTA, including a selected CompleteRegistration. */
export function capiEventStorage(eventName: "Contact" | "Lead" | "CompleteRegistration" | "Purchase", row: CaptureRow) {
  const historical = eventName === "Contact" ? frozenLandingCtaEvent(row) || eventName : eventName;
  const stage = historical === "Contact" || eventName === "Contact" && isTemplate11Cta(row) ? "contact" : historical === "Lead" ? "lead"
    : historical === "CompleteRegistration" ? "registration" : "purchase";
  const deliveredEvent = eventName === "Contact" ? snapshotLandingMetaMatrix(row)?.landing_cta?.event ?? historical
    : eventName === "Purchase" && row.purchase_type ? landingMetaPurchaseRule(row, row.purchase_type)?.event ?? eventName
    : historical;
  return { eventName: deliveredEvent, stage, statusField: `${stage}_status_capi` } as const;
}

/** The old raw logger truncates at 4k. Keep a complete frozen envelope for retries. */
export function serializeLandingCtaCapture(payload: RecordValue, legacyRaw: string): string {
  if (payload.landing_cta_event_version !== 1 && typeof payload.landing_meta_cta_aligned !== "boolean") return legacyRaw;
  try { JSON.parse(legacyRaw); return legacyRaw; } catch { /* Preserve a compact valid envelope. */ }
  const compact: RecordValue = {};
  for (const key of ['landing_cta_event_version', 'landing_cta_meta_event', 'landing_cta_browser_config_mismatch',
    'landing_cta_channel', 'landing_meta_cta_aligned',
    'source_platform', 'cta_destination', 'contact_event_id', 'event_id', 'landing_id', 'external_id', 'fbp', 'fbc', 'event_source_url']) {
    const value = payload[key], max = key === 'event_source_url' ? 1800 : 256;
    if (typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string' && value.length <= max) compact[key] = value;
  }
  compact.raw_payload_truncated = true;
  return JSON.stringify(compact);
}

export function landingCtaCapiEnabled(config: { send_contact_capi?: boolean; send_lead_capi?: boolean; send_complete_registration_capi?: boolean },
  eventName: string, row: CaptureRow): boolean {
  if (eventName === "Contact") {
    try {
      const payload = object(JSON.parse(String(row.contact_payload_raw ?? "")));
      const rule = snapshotLandingMetaMatrix(row)?.landing_cta;
      if (rule) return rule.capi && payload.landing_meta_cta_aligned === true;
      if (payload.landing_cta_event_version === 1 && (!frozenLandingCtaEvent(row) || payload.landing_cta_browser_config_mismatch === true)) return false;
    }
    catch { if (snapshotLandingMetaMatrix(row)?.landing_cta) return false; }
  }
  const selected = eventName === "Contact" ? frozenLandingCtaEvent(row) : null;
  return selected === "Lead" ? config.send_lead_capi !== false
    : selected === "CompleteRegistration" ? config.send_complete_registration_capi === true
    : eventName === "Contact" ? config.send_contact_capi !== false : true;
}
