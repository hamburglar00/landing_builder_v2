import type { ConversionRow } from "@/lib/conversionsDb";
import type { StatisticsChannel } from "@/lib/conversionJourneyStats";
import { isAdvertisingCtaStage, projectInternalConversion } from "@/lib/internalConversionEvents";

export const conversionMilestones = {
  cta_clicked_event_time: { key: "cta_clicked", label: "Clic en el CTA", eventLabel: "Clic en el CTA" },
  confirmed_registration_event_time: { key: "account_registered", label: "Cuenta creada", eventLabel: "Creación de cuenta" },
  gateway_entry_event_time: { key: "gateway_visible_entry", label: "Ingresó al gateway", eventLabel: "Ingreso al gateway" },
  conversation_started_event_time: { key: "conversation_started", label: "Conversación iniciada", eventLabel: "Inicio de conversación" },
  mkt_username_requested_at: { key: "username_requested", label: "Pidió usuario", eventLabel: "Pedido de usuario" },
  mkt_username_sent_at: { key: "username_sent", label: "Recibió usuario", eventLabel: "Entrega de usuario" },
  purchase_confirmed_event_time: { key: "purchase_confirmed", label: "Compra confirmada", eventLabel: "Compra confirmada" },
} as const;

export type MilestoneColumn = keyof typeof conversionMilestones;
export const milestoneColumns = Object.keys(conversionMilestones) as MilestoneColumn[];

export function isMilestoneColumn(column: string): column is MilestoneColumn {
  return Object.hasOwn(conversionMilestones, column);
}

const traceMilestone: Partial<Record<MilestoneColumn, string>> = {
  confirmed_registration_event_time: "account_created",
  conversation_started_event_time: "first_message",
  mkt_username_requested_at: "username_requested",
  mkt_username_sent_at: "username_sent",
};

type MilestonePayloadColumn = "contact_payload_raw" | "registration_payload_raw" | "lead_payload_raw" | "purchase_payload_raw";
export const milestonePayloadColumns: Partial<Record<MilestoneColumn, MilestonePayloadColumn>> = {
  cta_clicked_event_time: "contact_payload_raw",
  confirmed_registration_event_time: "registration_payload_raw",
  conversation_started_event_time: "lead_payload_raw",
  purchase_confirmed_event_time: "purchase_payload_raw",
};

function capturedCtaMetaEvent(row: ConversionRow, id: string) {
  try {
    const capture = JSON.parse(row.contact_payload_raw || "{}");
    if (capture?.landing_cta_event_version === 1 && capture.source_platform === "landing" && capture.cta_destination === "atrio" &&
      (capture.contact_event_id || capture.event_id) === id &&
      (capture.landing_cta_meta_event === "Lead" || capture.landing_cta_meta_event === "CompleteRegistration")) {
      return capture.landing_cta_meta_event as "Lead" | "CompleteRegistration";
    }
  } catch { /* A historical row can lack a usable capture. */ }
  return undefined;
}

export function readConversionMilestone(row: ConversionRow, column: MilestoneColumn, channel: StatisticsChannel | null) {
  const projected = projectInternalConversion(row);
  const traceSource = traceMilestone[column];
  const traces = traceSource ? row.capi_traces?.filter(trace => trace.source_milestone === traceSource) ?? [] : [];
  const requestedOrSent = column === "mkt_username_requested_at" || column === "mkt_username_sent_at";
  const notApplicable = (requestedOrSent && channel === "atrio") ||
    (column === "gateway_entry_event_time" && channel === "whatsapp");
  let id: string | null | undefined;
  let time: string | number | null | undefined;
  let incoming: string | null | undefined;
  let event: string | undefined;
  let status: string | undefined;
  switch (column) {
    case "cta_clicked_event_time":
      id = projected.contact_event_id;
      time = projected.contact_event_time;
      incoming = row.contact_payload_raw;
      event = id ? capturedCtaMetaEvent(row, id) : undefined;
      if (event === "Lead" && id === row.lead_event_id) status = row.lead_status_capi;
      else if (event === "CompleteRegistration" && id === row.registration_event_id) status = row.registration_status_capi;
      else if (!event && id && (row.contact_status_capi || row.sendContactPixel)) {
        event = "Contact";
        status = row.contact_status_capi;
      }
      break;
    case "confirmed_registration_event_time":
      id = row.confirmed_registration_event_id;
      time = row.confirmed_registration_event_time;
      if (id && id === row.registration_event_id && !isAdvertisingCtaStage(row, "registration")) {
        incoming = row.registration_payload_raw;
        if (row.registration_status_capi) {
          event = "CompleteRegistration";
          status = row.registration_status_capi;
        }
      }
      break;
    case "gateway_entry_event_time":
      id = row.gateway_entry_event_id;
      time = row.gateway_entry_event_time;
      break;
    case "conversation_started_event_time":
      id = projected.lead_event_id;
      time = projected.lead_event_time;
      if (id) incoming = row.conversation_started_payload_raw;
      if (id && id === row.lead_event_id && !isAdvertisingCtaStage(row, "lead")) {
        incoming ||= row.lead_payload_raw;
        if (row.lead_status_capi) {
          event = row.source_platform?.toLowerCase() === "whatsapp_cloud_api" ? "LeadSubmitted" : "Lead";
          status = row.lead_status_capi;
        }
      }
      break;
    case "mkt_username_requested_at":
    case "mkt_username_sent_at":
      time = row[column];
      break;
    case "purchase_confirmed_event_time":
      id = projected.purchase_event_id;
      time = projected.purchase_event_time;
      if (id && id === row.purchase_event_id) {
        incoming = row.purchase_payload_raw;
        event = "Purchase";
        status = row.purchase_status_capi;
      }
      break;
  }
  const occurred = Boolean(id || time || traces.length);
  const values = traces.length ? [...new Set(traces.map(trace => {
    if (trace.event_name) return trace.delivery_status === "skipped" ? `${trace.event_name} · Omitido` : trace.event_name;
    const reason = trace.response_payload && typeof trace.response_payload === "object" &&
      !Array.isArray(trace.response_payload) ? trace.response_payload.reason : null;
    return reason === "milestone_not_mapped" ? "No aplica" : "Omitido";
  }))] : event ? [status?.startsWith("skipped") ? `${event} · Omitido` : event] : [];
  const messageWasInternal = column === "conversation_started_event_time" && id?.startsWith("atrio-conversation:");
  const unavailable = !occurred && notApplicable ? "No aplica" : "Sin registro";
  const unknownEvent = occurred && traceSource && !row.capi_traces ? "Sin consultar" : unavailable;
  return {
    occurred, time: time ?? traces[0]?.event_time, incoming, traces,
    label: values.join(" / ") || (messageWasInternal ? "No aplica" : unknownEvent),
    unavailable,
  };
}
