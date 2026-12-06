"use client";

import { useState } from "react";
import { ModalShell } from "@/components/ui/PanelPrimitives";
import type { ConversionRow } from "@/lib/conversionsDb";
import type { MetaCapiTrace } from "@/lib/conversionCapiTrace";
import { type CapiColumn, readCapiColumn } from "./conversionCapiColumns";
import { truncateId, truncateText } from "./conversionPageShared";
import { statusText } from "./ConversionPageUi";

function pretty(value: unknown) {
  if (typeof value !== "string") return JSON.stringify(value, null, 2);
  try { return JSON.stringify(JSON.parse(value), null, 2); } catch { return value; }
}

function PayloadBlock({ label, value }: { label: string; value: unknown }) {
  return (
    <div className="space-y-1">
      <h4 className="text-xs font-semibold text-zinc-300">{label}</h4>
      {value == null || value === "" ? <p className="text-xs text-zinc-500">Sin registro</p> :
        <pre className="overflow-auto whitespace-pre-wrap break-all rounded-lg bg-black/35 p-3 text-xs text-zinc-200">{pretty(value)}</pre>}
    </div>
  );
}

function omissionText(trace: MetaCapiTrace): string {
  const outcome = trace.response_payload;
  if (!outcome || typeof outcome !== "object" || Array.isArray(outcome)) return "Omitido";
  switch (outcome.reason) {
    case "milestone_not_mapped": return "Sin evento CAPI configurado";
    case "workspace_capi_disabled": return `CAPI desactivado en ${outcome.currency ?? "el workspace"}`;
    case "origin_filtered": return "El origen queda fuera del filtro del píxel";
    case "pixel_unavailable": return "El recorrido no tiene un píxel asignado";
    case "pixel_capi_not_configured": return "CAPI sin configurar en el píxel";
    default: return "Omitido";
  }
}

export function WhatsappCapiOmissionCell({ label, value, omissions }: {
  label: string;
  value: string;
  omissions: MetaCapiTrace[];
}) {
  const [open, setOpen] = useState(false);
  const configured = omissions.some(trace => trace.event_name !== null);
  const summary = configured ? "CAPI omitido" : omissions.length === 1 ? omissionText(omissions[0]) : "Ver motivo CAPI";
  return <td className="whitespace-nowrap px-2 py-1.5">
    <button type="button" className={`cursor-pointer text-left underline underline-offset-2 focus-visible:outline ${configured ? "decoration-amber-700" : "decoration-zinc-600"}`}
      aria-label={`Ver detalle de ${label}`} onClick={() => setOpen(true)}>
      <span className="block font-mono text-zinc-400">{value}</span>
      <span className={`text-xs ${configured ? "text-amber-300" : "text-zinc-400"}`}>{summary}</span>
    </button>
    {open && <ModalShell open title={label} width="lg" onClose={() => setOpen(false)}>
      <div className="space-y-4 whitespace-normal">
        {omissions.map(trace => <section key={trace.event_id} className="space-y-3 rounded-xl border border-zinc-800 p-3">
          <p className={`text-sm ${trace.event_name ? "text-amber-300" : "text-zinc-300"}`}>{trace.event_name && `${trace.event_name} · `}{omissionText(trace)}</p>
          <p className="text-xs text-zinc-400">{new Date(trace.event_time * 1000).toLocaleString("es-AR")}</p>
          <PayloadBlock label="Datos técnicos recibidos por Builder" value={trace.input_payload} />
        </section>)}
      </div>
    </ModalShell>}
  </td>;
}

export function ConversionCapiCell({ row, column }: { row: ConversionRow; column: CapiColumn }) {
  const [open, setOpen] = useState(false);
  const { value, incoming, traces } = readCapiColumn(row, column);
  const cell = "px-2 py-1.5 whitespace-nowrap";
  if (column.part === "status_capi") {
    const unread = !value && !row.capi_traces && (column.prefix === "view_content" || column.prefix === "initiate_checkout");
    return <td className={cell} title={unread ? "No se pudo consultar la trazabilidad" : value || undefined}>{unread ? "Sin consultar" : statusText(value)}</td>;
  }
  if (column.part !== "payload_raw") {
    return <td className={`${cell} font-mono text-zinc-400`} title={value || undefined}>
      {column.part === "event_id" && value ? truncateId(value) : value || "-"}
    </td>;
  }
  if (!incoming && traces.length === 0) return <td className={`${cell} text-zinc-500`}>-</td>;
  const isFirstMessage = column.prefix === "lead" && row.lead_event_id && row.lead_event_id === row.conversation_started_event_id;
  return (
    <td className={`${cell} max-w-[220px] truncate`}>
      <button type="button" className="max-w-full cursor-pointer truncate rounded text-left text-cyan-300 underline decoration-cyan-800 underline-offset-2 focus-visible:outline"
        aria-label={`Ver detalle CAPI de ${column.name}`} title={incoming || `Ver detalle CAPI de ${column.name}`} onClick={() => setOpen(true)}>
        {traces.length ? `Ver detalle${traces.length > 1 ? ` (${traces.length})` : ""}` : truncateText(incoming || "", 35)}
      </button>
      {open && <ModalShell open title={`Detalle CAPI de ${column.name}`} width="lg" onClose={() => setOpen(false)}>
        <div className="space-y-5 whitespace-normal">
          {incoming && <PayloadBlock label={isFirstMessage ? "JSON recibido por Builder · Primer mensaje" : "JSON recibido por Builder"} value={incoming} />}
          {traces.map((trace) => (
            <section key={trace.event_id} className="space-y-3 rounded-xl border border-zinc-800 p-3">
              <h3 className="break-all text-sm font-semibold text-zinc-100">{trace.event_id}</h3>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs text-zinc-300">
                <dt>Fecha del evento</dt><dd>{new Date(trace.event_time * 1000).toLocaleString("es-AR")}</dd>
                <dt>Hito de origen</dt><dd>{trace.source_milestone || "Sin registro"}</dd>
                <dt>Estado CAPI</dt><dd>{statusText(trace.delivery_status)}</dd>
                <dt>HTTP</dt><dd>{trace.http_status ?? "Sin registro"}</dd>
                <dt>Eventos recibidos por Meta</dt><dd>{trace.events_received ?? "Sin registro"}</dd>
              </dl>
              <PayloadBlock label="Entrada asociada al envío" value={trace.input_payload} />
              <PayloadBlock label="Solicitud a Meta · campos técnicos sin user_data" value={trace.request_payload} />
              <PayloadBlock label="Respuesta de Meta" value={trace.response_payload} />
            </section>
          ))}
        </div>
      </ModalShell>}
    </td>
  );
}
