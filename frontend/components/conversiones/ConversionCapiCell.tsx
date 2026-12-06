"use client";

import { useState } from "react";
import { ModalShell } from "@/components/ui/PanelPrimitives";
import type { ConversionRow } from "@/lib/conversionsDb";
import type { MetaCapiTrace } from "@/lib/conversionCapiTrace";
import type { StatisticsChannel } from "@/lib/conversionJourneyStats";
import { type CapiColumn, readCapiColumn } from "./conversionCapiColumns";
import { conversionMilestones, isMilestoneColumn, milestonePayloadColumns, readConversionMilestone, type MilestoneColumn } from "./conversionMilestones";
import { formatInternalConversionStage, internalColumnValue, truncateId, truncateText, type ConversionColumnKey, type ConversionTableView, type prepareConversionTableRow } from "./conversionPageShared";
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
    case "milestone_mapping_changed": return "Cambió el evento CAPI asignado al hito";
    case "workspace_capi_disabled": return `CAPI desactivado en ${outcome.currency ?? "el workspace"}`;
    case "origin_filtered": return "El origen queda fuera del filtro del píxel";
    case "pixel_unavailable": return "El recorrido no tiene un píxel asignado";
    case "pixel_capi_not_configured": return "CAPI sin configurar en el píxel";
    default: return "Omitido";
  }
}

function capiResponseLabel(trace: MetaCapiTrace): string {
  const outcome = trace.response_payload;
  return outcome && typeof outcome === "object" && !Array.isArray(outcome) && outcome.outcome === "retry_stopped"
    ? "Motivo por el que se detuvo el reintento" : "Respuesta de Meta";
}

function ConversionMilestoneCells({ milestone, column, current, showPayload }: {
  milestone: ReturnType<typeof readConversionMilestone>;
  column: MilestoneColumn;
  current: boolean;
  showPayload: boolean;
}) {
  const [detail, setDetail] = useState<"payload" | "omission" | null>(null);
  const { label } = conversionMilestones[column];
  const date = milestone.time ? new Date(typeof milestone.time === "number" ? milestone.time * 1000 : milestone.time) : null;
  const title = date && Number.isFinite(date.getTime()) ? date.toLocaleString("es-AR", { dateStyle: "full", timeStyle: "long" }) : undefined;
  const value = date && title ? date.toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" })
    : milestone.occurred ? "Registrado" : milestone.unavailable;
  const omissions = milestone.traces.filter(trace => trace.delivery_status === "skipped");
  const hasPayload = showPayload && Boolean(milestone.incoming || milestone.traces.some(trace => trace.input_payload));
  const payloadOpen = detail === "payload" && hasPayload;
  const detailTraces = payloadOpen ? milestone.traces : omissions;
  const detailButtonClass = "rounded-sm underline decoration-zinc-500 underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300";
  return <>
    <td className={`whitespace-nowrap px-2 py-1.5 ${current ? "bg-cyan-950/80 font-semibold text-cyan-100" : "text-zinc-400"}`}
      aria-current={current ? "step" : undefined} title={title}>
      {hasPayload ? <button type="button" className={detailButtonClass} aria-haspopup="dialog"
        aria-label={`Ver detalle de ${label}`} onClick={() => setDetail("payload")}>{value}</button> : value}
    </td>
    <td className="whitespace-nowrap px-2 py-1.5 text-zinc-300">
      {omissions.length ? <button type="button" className={detailButtonClass} aria-haspopup="dialog"
        title={omissions.map(omissionText).join(" · ")} onClick={() => setDetail("omission")}>{milestone.label}</button> : milestone.label}
      {detail && <ModalShell open title={payloadOpen ? label : `Motivo de omisión · ${label}`} width="lg" onClose={() => setDetail(null)}>
        <div className="space-y-4 whitespace-normal">
          {payloadOpen && milestone.incoming && <PayloadBlock label="JSON recibido por Builder" value={milestone.incoming} />}
          {detailTraces.map(trace => (
            (trace.delivery_status === "skipped" || payloadOpen && trace.input_payload) &&
              <section key={trace.event_id} className="space-y-2 rounded-xl border border-zinc-800 p-3">
                {trace.delivery_status === "skipped" && <p className="text-sm text-zinc-300">{trace.event_name && `${trace.event_name} · `}{omissionText(trace)}</p>}
                {payloadOpen && trace.input_payload && <PayloadBlock label="Resumen técnico recibido" value={trace.input_payload} />}
              </section>
          ))}
        </div>
      </ModalShell>}
    </td>
  </>;
}

export function renderInternalConversionCell(row: ConversionRow, column: ConversionColumnKey, className: string) {
  const value = internalColumnValue(row, column);
  return value === undefined ? null : <td key={column} className={className} title={value}>{value}</td>;
}

export function renderConversionJourneyCell(row: ConversionRow, column: ConversionColumnKey, enabledColumns: ReadonlySet<ConversionColumnKey>,
  view: ConversionTableView, channel: StatisticsChannel | null, journey: ReturnType<typeof prepareConversionTableRow>) {
  if (column === "internal_event") {
    return <td key={column} className="whitespace-nowrap px-2 py-1.5">{formatInternalConversionStage(journey.currentMilestone, view === "technical")}</td>;
  }
  if (isMilestoneColumn(column)) {
    const payloadColumn = milestonePayloadColumns[column];
    const showPayload = view === "technical" && (!payloadColumn || enabledColumns.has(payloadColumn));
    const milestone = readConversionMilestone(row, column, channel, journey.projected);
    return <ConversionMilestoneCells key={column} milestone={milestone} column={column}
      current={milestone.occurred && journey.currentMilestone === conversionMilestones[column].key} showPayload={showPayload} />;
  }
  if (column === "lead_attribution_status" || column === "purchase_attribution_status") {
    return <ConversionAttributionCell key={column} row={row} stage={column === "lead_attribution_status" ? "lead" : "purchase"}
      enabledColumns={enabledColumns} />;
  }
  return null;
}

type AttributionDetailProps = { row: ConversionRow; stage: "lead" | "purchase"; enabledColumns: ReadonlySet<ConversionColumnKey> };

export function ConversionAttributionDetails({ row, stage, enabledColumns }: AttributionDetailProps) {
  const gerencia = `${stage}_gerencia_label` as const;
  const reference = `${stage}_attribution_conversion_id` as const;
  return <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 whitespace-normal text-sm text-zinc-200">
    <dt>Cómo se resolvió</dt><dd className="break-all font-mono">{row[`${stage}_attribution_status`]}</dd>
    {enabledColumns.has(gerencia) && <><dt>Gerencia resuelta</dt><dd>{row[gerencia] || "Sin registro"}</dd></>}
    {enabledColumns.has(reference) && <><dt>Fila de referencia</dt><dd className="break-all font-mono">{row[reference] || "Sin registro"}</dd></>}
  </dl>;
}

function ConversionAttributionCell({ row, stage, enabledColumns }: AttributionDetailProps) {
  const [open, setOpen] = useState(false);
  const value = row[`${stage}_attribution_status`];
  const title = stage === "lead" ? "Atribución de la conversación" : "Atribución de la compra";
  return <td className="whitespace-nowrap px-2 py-1.5 font-mono text-zinc-400">
    {value ? <button type="button" title={value} aria-label={`Ver detalle de ${title.toLowerCase()}`}
      className="rounded-sm underline decoration-zinc-500 underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300"
      onClick={() => setOpen(true)}>{truncateText(value, 32)}</button> : "-"}
    {open && <ModalShell open title={title} width="lg" onClose={() => setOpen(false)}>
      <ConversionAttributionDetails row={row} stage={stage} enabledColumns={enabledColumns} />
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
  const detailTitle = isFirstMessage ? "Conversación iniciada" : `Detalle CAPI de ${column.name}`;
  return (
    <td className={`${cell} max-w-[220px] truncate`}>
      <button type="button" className="max-w-full cursor-pointer truncate rounded text-left text-cyan-300 underline decoration-cyan-800 underline-offset-2 focus-visible:outline"
        aria-label={`Ver ${detailTitle.toLowerCase()}`} title={detailTitle} onClick={() => setOpen(true)}>
        {traces.length ? `Ver detalle${traces.length > 1 ? ` (${traces.length})` : ""}` : truncateText(incoming || "", 35)}
      </button>
      {open && <ModalShell open title={detailTitle} width="lg" onClose={() => setOpen(false)}>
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
              <PayloadBlock label={capiResponseLabel(trace)} value={trace.response_payload} />
            </section>
          ))}
        </div>
      </ModalShell>}
    </td>
  );
}
