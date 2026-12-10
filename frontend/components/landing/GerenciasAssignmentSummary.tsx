"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import type { LandingGerenciaAssignment } from "@/lib/gerencias/gerenciasDb";
import type { Gerencia } from "@/lib/gerencias/types";
import type { Landing, LandingThemeConfig } from "@/lib/landing/types";
import { formatWhatsAppDisplayPhone } from "@/lib/phoneFormatting";
import { CASINO_NAMES, managerTypeLabel } from "@/lib/atrio/managerDestinations";
import { normalizeTemplate8Cover } from "@/lib/landing/template8";
import type { ManagerDestinationDraft } from "./AtrioManagerDistribution";

type Props = {
  assignments: LandingGerenciaAssignment[];
  gerencias: Gerencia[];
  selectionMode: Landing["gerenciaSelectionMode"];
  atrio?: {
    config: LandingThemeConfig;
    managerDraft: ManagerDestinationDraft | null;
    pageDrafts: Record<string, ManagerDestinationDraft>;
  };
};

const PHONE_KIND_LABEL: Record<LandingGerenciaAssignment["phoneKind"], string> = {
  carga: "Carga",
  ads: "Ads",
  mkt: "Mkt",
  assistant: "Asistente",
};

function formatInterval(assignment: LandingGerenciaAssignment): string | null {
  if (assignment.intervalStartHour === null || assignment.intervalEndHour === null) {
    return null;
  }

  const start = String(assignment.intervalStartHour).padStart(2, "0");
  const end = String(assignment.intervalEndHour).padStart(2, "0");
  return `${start}:00-${end}:00`;
}

export function GerenciasAssignmentSummary({
  assignments,
  gerencias,
  selectionMode,
  atrio,
}: Props) {
  const assignedIds = [...new Set(assignments.map(({ gerencia_id }) => gerencia_id))].sort((a, b) => a - b).join(",");
  const [connections, setConnections] = useState<{ selection: string; phones: ReadonlyMap<string, ReadonlySet<string>> } | null>(null);

  useEffect(() => {
    if (!assignedIds) return;
    const abort = new AbortController();
    async function loadConnectionStatus() {
      const ids = assignedIds.split(",").map(Number);
      const phones = new Map<string, Set<string>>();
      const pageSize = 500;
      for (let start = 0; !abort.signal.aborted; start += pageSize) {
        const { data, error } = await supabase
          .from("gerencia_phones")
          .select("gerencia_id, kind, phone")
          .in("gerencia_id", ids)
          .eq("status", "active")
          .eq("assignment_role", "acquisition")
          .neq("phone", "")
          .or("source_available.is.null,source_available.eq.true")
          .order("id", { ascending: true })
          .range(start, start + pageSize - 1)
          .abortSignal(abort.signal);
        if (abort.signal.aborted) return;
        if (error) throw error;
        for (const row of data) {
          const number = formatWhatsAppDisplayPhone(row.phone);
          if (!number) continue;
          const key = `${row.gerencia_id}:${row.kind}`;
          const numbers = phones.get(key) ?? new Set<string>();
          numbers.add(number);
          phones.set(key, numbers);
        }
        if (data.length < pageSize) {
          setConnections({ selection: assignedIds, phones });
          return;
        }
      }
    }
    void loadConnectionStatus().catch(() => {
      if (!abort.signal.aborted) setConnections(null);
    });
    return () => abort.abort();
  }, [assignedIds]);

  const gerenciaById = new Map(gerencias.map((gerencia) => [gerencia.id, gerencia]));
  const assignedRows = assignments
    .map((assignment) => ({
      assignment,
      gerencia: gerenciaById.get(assignment.gerencia_id),
    }))
    .sort((a, b) => {
      const aName = a.gerencia?.nombre ?? `Gerencia ${a.assignment.gerencia_id}`;
      const bName = b.gerencia?.nombre ?? `Gerencia ${b.assignment.gerencia_id}`;
      return aName.localeCompare(bName, "es", { numeric: true, sensitivity: "base" });
    });
  const atrioCover = atrio?.config.template === "template8" ? normalizeTemplate8Cover(atrio.config.template8Cover) : null;
  const atrioDrafts = !atrio ? [] : atrioCover
    ? [...new Set(atrioCover.cards.slice(0, atrioCover.cardCount).map(card => card.targetProvider))]
      .map(provider => atrio.pageDrafts[provider])
    : [atrio.managerDraft?.provider === (atrio.config.targetProvider || "rey_de_ases") ? atrio.managerDraft : undefined];
  const atrioPending = atrioDrafts.some(draft => !draft?.loaded);
  const atrioBots = atrioDrafts.flatMap(draft => draft?.loaded ? draft.selectedBots : []);
  const count = assignedRows.length + atrioBots.length;

  return (
    <section aria-label="Resumen de redirección" className="mt-3 rounded-xl border border-[var(--color-border-subtle)] bg-zinc-950 p-3">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 className="text-[11px] font-semibold uppercase text-zinc-300">
          Resumen de redirección
        </h3>
        {!atrioPending && (
          <span className="shrink-0 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300">
            {count}
          </span>
        )}
      </div>

      {(atrioPending || count === 0) && (
        <p role={atrioPending ? "status" : undefined} className="rounded-lg border border-dashed border-zinc-800 bg-zinc-950/50 px-3 py-3 text-xs text-zinc-500">
          {atrioPending ? "Destinos de Atrio por confirmar." : atrio ? "Sin destinos de Atrio asignados." : "Sin gerencias asignadas."}
        </p>
      )}
      {count > 0 && (
        <ul className="divide-y divide-zinc-800 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900/65">
          {atrioBots.map(bot => {
            const agency = bot.agency_name || `Gerencia #${bot.agency_id}`;
            const detail = `${bot.advisor_name || bot.advisor_slug} · ${CASINO_NAMES[bot.target_provider]} · ${managerTypeLabel(bot.manager_type)} · Bot #${bot.manager_id}`;
            return (
              <li key={bot.connection_id} className="flex min-w-0 items-center gap-2 whitespace-nowrap px-2.5 py-2 text-[10px] text-zinc-400" title={`${agency} · ${detail}`}>
                <span className="shrink-0 font-semibold text-zinc-200">Atrio</span>
                <span className="min-w-0 max-w-[42%] truncate text-xs font-medium text-zinc-100">{agency}</span>
                <span className="min-w-0 flex-1 truncate">{detail}</span>
              </li>
            );
          })}
          {assignedRows.map(({ assignment, gerencia }) => {
            const externalId = gerencia?.gerencia_id ?? assignment.gerencia_id;
            const interval = formatInterval(assignment);
            const numbers = connections?.selection === assignedIds
              ? [...(connections.phones.get(`${assignment.gerencia_id}:${assignment.phoneKind}`) ?? [])]
              : null;
            const connected = numbers && numbers.length > 0;
            const statusLabel = connected === null ? "Estado de conexión sin confirmar"
              : connected ? "Número publicitario conectado para el tipo asignado" : "Sin números publicitarios conectados para el tipo asignado";
            const statusColor = connected === null ? "bg-zinc-500" : connected ? "bg-emerald-400" : "bg-red-400";
            const weighted = selectionMode === "weighted_random" || selectionMode === "weighted_quota";

            return (
              <li key={assignment.gerencia_id} className="min-w-0 px-2.5 py-2 text-[10px] text-zinc-400">
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <span role="img" aria-label={statusLabel} title={statusLabel} className={`size-2 shrink-0 rounded-full ${statusColor}`} />
                  <span className="min-w-14 flex-1 truncate text-xs font-medium text-zinc-100" title={gerencia?.nombre}>
                    {gerencia?.nombre ?? "Gerencia sin nombre"}
                  </span>
                  <span className="tabular-nums">ID {externalId}</span>
                  <span>{assignment.phoneMode === "fair" ? "Equitativo" : "Aleatorio"}</span>
                  <span>{PHONE_KIND_LABEL[assignment.phoneKind]}</span>
                  {interval && <span className="tabular-nums">{interval}</span>}
                  {weighted && <span>{selectionMode === "weighted_quota" ? "Cuota" : "Peso"} {assignment.weight}</span>}
                </div>
                <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 pl-4 text-[11px]">
                  {numbers === null ? "Números elegibles por confirmar" : numbers.length === 0
                    ? "Sin números elegibles"
                    : <>
                      <span>{numbers.length === 1 ? "Número elegible" : "Números elegibles"}</span>
                      {numbers.slice(0, 2).map((number) => <span key={number} className="whitespace-nowrap font-medium text-zinc-200 tabular-nums">
                        {number}
                      </span>)}
                      {numbers.length > 2 && (
                        <details>
                          <summary className="cursor-pointer text-zinc-200">+{numbers.length - 2} más</summary>
                          <ul className="mt-1 whitespace-nowrap tabular-nums">{numbers.slice(2).map(number => <li key={number}>{number}</li>)}</ul>
                        </details>
                      )}
                    </>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
