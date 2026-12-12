import type { MetaCapiTrace } from "@/lib/conversionCapiTrace";
import type { ConversionRow } from "@/lib/conversionsDb";

const events = {
  view_content: "ViewContent",
  contact: "Contact",
  lead: "Lead",
  registration: "CompleteRegistration",
  initiate_checkout: "InitiateCheckout",
  purchase: "Purchase",
} as const;

export const currentMetaEventOptions = [
  { value: "ViewContent", label: events.view_content },
  { value: "contact", label: events.contact },
  { value: "lead", label: events.lead },
  { value: "LeadSubmitted", label: "LeadSubmitted" },
  { value: "CompleteRegistration", label: events.registration },
  { value: "InitiateCheckout", label: events.initiate_checkout },
  { value: "purchase", label: events.purchase },
  { value: "Sin evento Meta", label: "Sin evento Meta" },
];

type Prefix = keyof typeof events;
const eventPrefixes = Object.keys(events) as Prefix[];
const eventParts = ["event_id", "event_time", "status_capi", "payload_raw"] as const;
type ColumnPart = (typeof eventParts)[number];
export type CapiColumn = { prefix: Prefix; part: ColumnPart; name: typeof events[Prefix] };
export function capiColumnsFor(prefix: Prefix) {
  return eventParts.map(part => `${prefix}_${part}` as const);
}
const columns = new Map<string, CapiColumn>();
for (const prefix of eventPrefixes) {
  for (const part of eventParts) {
    columns.set(`${prefix}_${part}`, { prefix, part, name: events[prefix] });
  }
}

export function getCapiColumn(key: string) {
  return columns.get(key);
}

type LeadEvidence = Partial<Pick<ConversionRow, "lead_event_id" | "conversation_started_event_id" | "lead_status_capi" | "lead_atrio_id" | "atrio_id" | "source_platform" | "lead_attribution_status">>;

function firstMessageWithoutLegacyLead(row: LeadEvidence) {
  // MKT stores the incoming message in the legacy Lead fields even if the
  // assigned Meta event is off or a different event is handled by the journey sender.
  return Boolean(row.lead_event_id && row.lead_event_id === row.conversation_started_event_id &&
    !row.lead_status_capi && row.lead_attribution_status?.startsWith("promo_") &&
    !row.atrio_id && !row.lead_atrio_id && row.source_platform !== "whatsapp_cloud_api");
}

function skippedByOriginFilter(trace: MetaCapiTrace) {
  const outcome = trace.response_payload;
  return trace.delivery_status === "skipped" && outcome !== null && typeof outcome === "object" &&
    !Array.isArray(outcome) && outcome.reason === "origin_filtered";
}

export function readCapiColumn(row: ConversionRow, { name, part, prefix }: CapiColumn) {
  const legacyPrefix = prefix === "view_content" || prefix === "initiate_checkout" ||
    (prefix === "lead" && firstMessageWithoutLegacyLead(row)) ? null : prefix;
  const legacyStatus = legacyPrefix && row[`${legacyPrefix}_status_capi`];
  const matching = row.capi_traces?.filter(trace => trace.event_name === name) ?? [];
  const attempts = matching.filter(trace => trace.delivery_status !== "skipped");
  const omission = attempts.length === 0 && !legacyStatus ? matching.filter(skippedByOriginFilter).at(-1) : undefined;
  const traces = omission ? [omission] : attempts;
  const latest = traces.at(-1);
  // Keep the original incoming JSON even when the first WhatsApp message was
  // mapped to another event and has no legacy Lead delivery.
  const incoming = prefix === "lead" ? row.lead_payload_raw : legacyPrefix ? row[`${legacyPrefix}_payload_raw`] : null;
  const legacyTime = legacyPrefix ? row[`${legacyPrefix}_event_time`] : null;
  const hasNewerTrace = latest && latest.event_time >= (legacyTime ?? 0);
  const time = hasNewerTrace ? latest.event_time : legacyTime;
  let value = "";
  if (part === "event_id") value = (hasNewerTrace ? latest.event_id : legacyPrefix && row[`${legacyPrefix}_event_id`]) || "";
  if (part === "event_time") value = String(time ?? "");
  if (part === "status_capi") value = (hasNewerTrace ? (omission ? "skipped_not_meta_ads" : latest.delivery_status) : legacyStatus) || "";
  return { value, incoming, traces, time };
}

type StageRow = LeadEvidence & Partial<Pick<ConversionRow,
  | "estado" | "internal_events_version" | "source_platform" | "capi_traces"
  | "contact_event_id" | "contact_event_time" | "lead_event_id" | "lead_event_time"
  | "registration_event_id" | "registration_event_time" | "purchase_event_id" | "contact_status_capi" | "registration_status_capi"
>>;

/** Delivery results and pixel settings may change after the milestone was recorded. */
export function selectedConversionEvent(row: StageRow): string {
  const state = String(row.estado ?? "").trim();
  const latest = row.capi_traces?.filter(trace =>
    trace.event_name && (trace.delivery_status !== "skipped" || skippedByOriginFilter(trace))).at(-1);
  if (row.internal_events_version !== 1 && !latest) return stageLabel(state, row.source_platform);
  if (row.purchase_event_id || (state === "purchase" && row.internal_events_version !== 1)) return "purchase";
  // A landing CTA can persist the same ID for Contact and its selected advertising event.
  // When legacy events share a second, prefer the explicit state, then the later funnel stage.
  const remappedCta = row.contact_event_id && (row.contact_event_id === row.lead_event_id || row.contact_event_id === row.registration_event_id);
  const legacy = [
    { name: "contact", id: row.contact_event_id, time: row.contact_event_time, enabled: !remappedCta && row.contact_status_capi !== "skipped_contact_capi_disabled" },
    { name: "lead", id: row.lead_event_id, time: row.lead_event_time, enabled: !firstMessageWithoutLegacyLead(row) && row.lead_status_capi !== "skipped_lead_capi_disabled" },
    { name: "registration", id: row.registration_event_id, time: row.registration_event_time, enabled: row.registration_status_capi !== "skipped_registration_capi_disabled" },
  ].filter((event) => event.id && event.enabled);
  const current = legacy.reduce<typeof legacy[number] | undefined>((best, event) => {
    if (!best || (event.time ?? 0) > (best.time ?? 0)) return event;
    if ((event.time ?? 0) === (best.time ?? 0) && (event.name === state || best.name !== state)) return event;
    return best;
  }, undefined);
  if (latest?.event_name && (!current || latest.event_time > (current.time ?? 0) ||
    (latest.event_time === (current.time ?? 0) && latest.source_milestone !== "landing_view"))) {
    return latest.event_name === "Lead" ? "lead" : latest.event_name;
  }
  const selected = current?.name ?? (row.internal_events_version === 1 || row.contact_event_id || row.lead_event_id || row.registration_event_id ? "Sin evento Meta" : state);
  return stageLabel(selected, row.source_platform);
}

function stageLabel(selected: string, sourcePlatform?: string) {
  if (selected === "lead" && sourcePlatform?.trim().toLowerCase() === "whatsapp_cloud_api") return "LeadSubmitted";
  return selected === "registration" ? "CompleteRegistration" : selected;
}
