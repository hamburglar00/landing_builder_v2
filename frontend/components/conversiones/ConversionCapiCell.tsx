"use client";

import { useState } from "react";
import { ModalShell } from "@/components/ui/PanelPrimitives";
import type { ConversionRow } from "@/lib/conversionsDb";
import { capiTraceReason, type MetaCapiTrace } from "@/lib/conversionCapiTrace";
import type { StatisticsChannel } from "@/lib/conversionJourneyStats";
import { getCapiColumn, type CapiColumn, readCapiColumn } from "./conversionCapiColumns";
import { conversionMilestones, isMilestoneColumn, milestoneColumns, milestonePayloadColumns, originFilterOmission, readConversionMilestone, traceOmission, type MilestoneColumn } from "./conversionMilestones";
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

function capiResponseLabel(trace: MetaCapiTrace): string {
  if (trace.delivery_status === "skipped") return "Motivo de omisión";
  const outcome = trace.response_payload;
  return outcome && typeof outcome === "object" && !Array.isArray(outcome) && outcome.outcome === "retry_stopped"
    ? "Motivo por el que se detuvo el reintento" : "Respuesta de Meta";
}

function eventDateLabel(value: number | string | null | undefined) {
  if (!value) return undefined;
  const date = new Date(typeof value === "number" ? value * 1000 : value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString("es-AR", { dateStyle: "full", timeStyle: "long" }) : undefined;
}

const detailButtonClass = "underline decoration-zinc-500 underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300";

function ConversionMilestoneCells({ milestone, column, current, showPayload }: {
  milestone: ReturnType<typeof readConversionMilestone>;
  column: MilestoneColumn;
  current: boolean;
  showPayload: boolean;
}) {
  const [detail, setDetail] = useState<"payload" | "omission" | null>(null);
  const { label } = conversionMilestones[column];
  const date = eventDateLabel(milestone.time);
  const { omissions } = milestone;
  const hasPayload = showPayload && Boolean(milestone.incoming || milestone.traces.some(trace => trace.input_payload));
  const payloadOpen = detail === "payload" && hasPayload;
  const omissionOpen = detail === "omission" && omissions.length > 0;
  const eventMissing = ["No aplica", "Sin registro", "Sin consultar"].includes(milestone.label);
  const eventLabel = eventMissing ? "-" : milestone.label;
  const milestoneChip = `inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${
    current ? "bg-emerald-800 text-white" : "bg-zinc-800 text-zinc-300"
  }`;
  return <>
    <td className="whitespace-nowrap px-2 py-1.5 text-zinc-400"
      aria-current={current ? "step" : undefined} title={date ?? (milestone.occurred ? undefined : milestone.unavailable)}>
      {hasPayload ? <button type="button" className={`${milestoneChip} ${detailButtonClass} hover:decoration-current`} aria-haspopup="dialog"
        aria-label={`Ver detalle de ${label}`} onClick={() => setDetail("payload")}>{label}</button>
        : milestone.occurred || current ? <span className={milestoneChip}>{label}</span> : "-"}
    </td>
    <td className="whitespace-nowrap px-2 py-1.5 text-zinc-300" title={eventMissing && omissions.length === 0 ? milestone.label : undefined}>
      {omissions.length ? <button type="button" className={detailButtonClass} aria-haspopup="dialog"
        aria-label={eventMissing ? `Ver motivo de omisión de ${label}` : undefined}
        title={omissions.map(omission => omission.message).join(" · ")} onClick={() => setDetail("omission")}>{eventLabel}</button> : eventLabel}
      {(payloadOpen || omissionOpen) && <ModalShell open title={payloadOpen ? label : `Motivo de omisión · ${label}`} width="lg" onClose={() => setDetail(null)}>
        <div className="space-y-4 whitespace-normal">
          {payloadOpen && date && <p className="text-xs text-zinc-400">{date}</p>}
          {payloadOpen && milestone.incoming && <PayloadBlock label="JSON recibido por Builder" value={milestone.incoming} />}
          {omissions.map(omission => {
            const input = payloadOpen ? milestone.traces.find(trace => trace.event_id === omission.id)?.input_payload : null;
            return <section key={omission.id} className="space-y-2 rounded-xl border border-zinc-800 p-3">
              <p className="text-sm text-zinc-300">{omission.eventName && `${omission.eventName} · `}{omission.message}</p>
              {input && <PayloadBlock label="Resumen técnico recibido" value={input} />}
            </section>;
          })}
          {payloadOpen && milestone.traces.map(trace => trace.delivery_status !== "skipped" && trace.input_payload && (
            <PayloadBlock key={trace.event_id} label="Resumen técnico recibido" value={trace.input_payload} />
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
    return <td key={column} className="whitespace-nowrap px-2 py-1.5">{journey.currentMilestone ? formatInternalConversionStage(journey.currentMilestone, view === "technical") : "-"}</td>;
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

function CapiDeliveryDetails({ traces }: { traces: MetaCapiTrace[] }) {
  return traces.map(trace => (
    <section key={trace.event_id} className="space-y-3 rounded-xl border border-zinc-800 p-3">
      <h3 className="break-all text-sm font-semibold text-zinc-100">{trace.event_id}</h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs text-zinc-300">
        <dt>Fecha del evento</dt><dd>{new Date(trace.event_time * 1000).toLocaleString("es-AR")}</dd>
        <dt>Hito de origen</dt><dd>{trace.source_milestone || "Sin registro"}</dd>
        <dt>Estado CAPI</dt><dd>{statusText(trace.delivery_status)}</dd>
        {trace.delivery_status === "skipped" && <><dt>Motivo</dt><dd title={capiTraceReason(trace)}>{traceOmission(trace)}</dd></>}
        <dt>HTTP</dt><dd>{trace.http_status ?? "Sin registro"}</dd>
        <dt>Eventos recibidos por Meta</dt><dd>{trace.events_received ?? "Sin registro"}</dd>
      </dl>
      <PayloadBlock label="Entrada asociada al envío" value={trace.input_payload} />
      <PayloadBlock label="Solicitud a Meta · campos técnicos sin user_data" value={trace.request_payload} />
      <PayloadBlock label={capiResponseLabel(trace)} value={trace.response_payload} />
    </section>
  ));
}

/** Primera columna: solo el identificador. El acceso a los datos adicionales va en la última (ConversionRowDetailCell). */
export function ConversionRowIdCell({ id }: { id: number }) {
  return <td className="whitespace-nowrap px-2 py-1.5 font-mono text-zinc-500">{id}</td>;
}

/** Última columna de la vista técnica: abre los datos adicionales del registro cuando existen. */
export function ConversionRowDetailCell({ id, row, enabledColumns, view, channel, journey }: {
  id: number; row: ConversionRow; enabledColumns: ReadonlySet<ConversionColumnKey>;
  view: ConversionTableView; channel: StatisticsChannel | null; journey: ReturnType<typeof prepareConversionTableRow>;
}) {
  const [open, setOpen] = useState(false);
  const details = [];
  if (view === "technical") {
    for (const column of milestoneColumns) {
      const payloadColumn = milestonePayloadColumns[column];
      if (!payloadColumn) continue;
      const capiColumn = getCapiColumn(payloadColumn);
      if (!capiColumn) continue;
      const allowPayload = enabledColumns.has(payloadColumn);
      const milestoneVisible = enabledColumns.has(column);
      if (!allowPayload && !milestoneVisible) continue;
      const { incoming, traces, time } = readCapiColumn(row, capiColumn);
      if (!time && !incoming && !traces.length) continue;
      const milestone = milestoneVisible ? readConversionMilestone(row, column, channel, journey.projected) : null;
      const historicalInput = allowPayload && incoming !== milestone?.incoming ? incoming : null;
      const eventDate = time !== milestone?.time ? eventDateLabel(time) : undefined;
      const deliveryTraces = allowPayload ? traces : [];
      if (historicalInput || eventDate || deliveryTraces.length) {
        details.push({ label: capiColumn.name, historicalInput, eventDate, traces: deliveryTraces });
      }
    }
  }

  return <td className="whitespace-nowrap px-2 py-1.5 text-zinc-500">
    {details.length === 0 && "-"}
    {details.length > 0 && <button type="button" className={`font-sans text-cyan-300 ${detailButtonClass}`}
      aria-label={`Ver datos adicionales del registro ${id}`} aria-haspopup="dialog" onClick={() => setOpen(true)}>Detalle</button>}
    {open && details.length > 0 && <ModalShell open title={`Detalle del registro ${id}`} width="lg" onClose={() => setOpen(false)}>
      <div className="space-y-5 whitespace-normal font-sans">
        {details.map(({ label, historicalInput, eventDate, traces }) => <section key={label} className="space-y-2">
          <h3 className="text-sm font-semibold text-zinc-100">{label}</h3>
          {eventDate && <p className="text-xs text-zinc-400">Hora del evento · {eventDate}</p>}
          {historicalInput && <PayloadBlock label="JSON histórico recibido por Builder" value={historicalInput} />}
          <CapiDeliveryDetails traces={traces} />
        </section>)}
      </div>
    </ModalShell>}
  </td>;
}

export function ConversionCapiCell({ row, column }: { row: ConversionRow; column: CapiColumn }) {
  const [open, setOpen] = useState(false);
  const { value, incoming, traces, omission } = readCapiColumn(row, column);
  const cell = "px-2 py-1.5 whitespace-nowrap";
  if (column.part === "status_capi") {
    const unread = !value && !row.capi_traces && (column.prefix === "view_content" || column.prefix === "initiate_checkout");
    const message = omission ? traceOmission(omission) : value === "skipped_not_meta_ads" ? originFilterOmission : undefined;
    const label = message ? <span className="text-zinc-400">omitido · {message}</span> : statusText(value);
    const title = omission ? capiTraceReason(omission) : value || undefined;
    return <td className={cell} title={unread ? "No se pudo consultar la trazabilidad" : title}>{label}</td>;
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
          <CapiDeliveryDetails traces={traces} />
        </div>
      </ModalShell>}
    </td>
  );
}
