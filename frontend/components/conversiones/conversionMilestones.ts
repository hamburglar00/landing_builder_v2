import type { ConversionRow } from "@/lib/conversionsDb";
import type { MetaCapiTrace } from "@/lib/conversionCapiTrace";
import type { StatisticsChannel } from "@/lib/conversionJourneyStats";
import { isAdvertisingCtaStage, projectInternalConversion } from "@/lib/internalConversionEvents";

export const conversionMilestones = {
  cta_clicked_event_time: { key: "cta_clicked", label: "Clic en el CTA", eventLabel: "Clic en el CTA" },
  confirmed_registration_event_time: { key: "account_registered", label: "Cuenta creada", eventLabel: "Creación de cuenta" },
  gateway_entry_event_time: { key: "gateway_visible_entry", label: "Ingresó al gateway", eventLabel: "Ingreso al gateway" },
  conversation_started_event_time: { key: "conversation_started", label: "Conversación iniciada", eventLabel: "Inicio de conversación" },
  mkt_username_requested_at: { key: "username_requested", label: "El jugador solicitó usuario", eventLabel: "Pedido de usuario" },
  mkt_username_sent_at: { key: "username_sent", label: "Usuario enviado", eventLabel: "Entrega de usuario" },
  purchase_confirmed_event_time: { key: "purchase_confirmed", label: "El usuario cargó", eventLabel: "Compra confirmada" },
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

const unspecifiedOmission = "Builder registró la omisión sin un motivo disponible.";
const rowOmissionReasons: Record<string, string> = {
  skipped_contact_capi_disabled: "El envío de Contact está desactivado.",
  skipped_lead_capi_disabled: "El envío de Lead está desactivado.",
  skipped_registration_capi_disabled: "El envío de CompleteRegistration está desactivado.",
  skipped_purchase_capi_disabled: "El envío de Purchase está desactivado.",
  skipped_first_purchase_capi_disabled: "El envío de primeras compras está desactivado.",
  skipped_repeat_purchase_capi_disabled: "El envío de recompras está desactivado.",
  skipped_purchase_below_min_amount: "La compra quedó por debajo del importe mínimo configurado.",
  skipped_repeat_purchase_before_first: "La fecha de esta carga es anterior a la primera compra registrada.",
  skipped_repeat_purchase_outside_window: "La recompra quedó fuera del plazo configurado para CAPI.",
  skipped_repeat_purchase_invalid_timezone: "El píxel tiene una zona horaria inválida. Revisá su configuración.",
  skipped_workspace_capi_disabled: "CAPI está desactivado en el workspace.",
  skipped_workspace_conflict: "El workspace informado en el evento no coincide con el del recorrido.",
  skipped_chatrace_capi_disabled: "El envío CAPI está desactivado para Chatrace.",
  skipped_whatsapp_cloud_api_contact: "El circuito de WhatsApp Cloud API omite el envío de Contact.",
  skipped_meta_crawler: "La visita se identificó como una solicitud automatizada de Meta.",
  skipped_missing_ctwa_clid: "Faltó el identificador del clic del anuncio de WhatsApp (ctwa_clid).",
  skipped_no_trusted_pixel: "Builder no pudo verificar un píxel para este recorrido.",
  skipped_not_meta_ads: "El origen queda fuera del filtro de anuncios de Meta.",
  skipped_old_event_time: "El evento quedó fuera del plazo aceptado para el envío.",
};

type MilestoneOmission = { id: string; eventName: string | null; message: string };

function traceOmission(trace: MetaCapiTrace) {
  const outcome = trace.response_payload;
  const detail = outcome && typeof outcome === "object" && !Array.isArray(outcome) ? outcome : null;
  switch (detail?.reason) {
    case "milestone_not_mapped": return "Sin evento CAPI configurado";
    case "milestone_mapping_changed": return "Cambió el evento CAPI asignado al hito";
    case "workspace_capi_disabled": return `CAPI desactivado en ${typeof detail.currency === "string" ? detail.currency : "el workspace"}`;
    case "origin_filtered": return "El origen queda fuera del filtro del píxel";
    case "pixel_unavailable": return "El recorrido no tiene un píxel asignado";
    case "pixel_capi_not_configured": return "CAPI sin configurar en el píxel";
    default: return unspecifiedOmission;
  }
}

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

export function readConversionMilestone(row: ConversionRow, column: MilestoneColumn, channel: StatisticsChannel | null,
  projected = projectInternalConversion(row)) {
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
  const omissions: MilestoneOmission[] = [];
  const omittedStatus = traces.length === 0 && status?.startsWith("skipped") ? status : undefined;
  const values = traces.length ? [...new Set(traces.map(trace => {
    if (trace.delivery_status === "skipped") {
      omissions.push({ id: trace.event_id, eventName: trace.event_name, message: traceOmission(trace) });
    }
    if (trace.event_name) return trace.delivery_status === "skipped" ? `${trace.event_name} · Omitido` : trace.event_name;
    const reason = trace.response_payload && typeof trace.response_payload === "object" &&
      !Array.isArray(trace.response_payload) ? trace.response_payload.reason : null;
    return reason === "milestone_not_mapped" ? "No aplica" : "Omitido";
  }))] : event ? [omittedStatus ? `${event} · Omitido` : event] : [];
  if (event && omittedStatus) {
    omissions.push({ id: omittedStatus, eventName: event, message: rowOmissionReasons[omittedStatus] ?? unspecifiedOmission });
  }
  const messageWasInternal = column === "conversation_started_event_time" && id?.startsWith("atrio-conversation:");
  const unavailable = !occurred && notApplicable ? "No aplica" : "Sin registro";
  const unknownEvent = occurred && traceSource && !row.capi_traces ? "Sin consultar" : unavailable;
  return {
    occurred, time: time ?? traces[0]?.event_time, incoming, traces, omissions,
    label: values.join(" / ") || (messageWasInternal ? "No aplica" : unknownEvent),
    unavailable,
  };
}
