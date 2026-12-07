"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import type { LandingGerenciaAssignment } from "@/lib/gerencias/gerenciasDb";
import type { Gerencia } from "@/lib/gerencias/types";
import type { Landing } from "@/lib/landing/types";

type Props = {
  assignments: LandingGerenciaAssignment[];
  gerencias: Gerencia[];
  selectionMode: Landing["gerenciaSelectionMode"];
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
}: Props) {
  const assignedIds = [...new Set(assignments.map(({ gerencia_id }) => gerencia_id))].sort((a, b) => a - b).join(",");
  const [connections, setConnections] = useState<{ selection: string; connected: ReadonlySet<string> } | null>(null);

  useEffect(() => {
    if (!assignedIds) return;
    const abort = new AbortController();
    async function loadConnectionStatus() {
      const ids = assignedIds.split(",").map(Number);
      const connected = new Set<string>();
      const pageSize = 500;
      for (let start = 0; !abort.signal.aborted; start += pageSize) {
        const { data, error } = await supabase
          .from("gerencia_phones")
          .select("gerencia_id, kind")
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
        for (const row of data) connected.add(`${row.gerencia_id}:${row.kind}`);
        if (data.length < pageSize) {
          setConnections({ selection: assignedIds, connected });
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

  return (
    <section className="mt-3 rounded-xl border border-[var(--color-border-subtle)] bg-zinc-950 p-3">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 className="text-[11px] font-semibold uppercase text-zinc-300">
          Resumen de redirección
        </h3>
        <span className="shrink-0 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300">
          {assignedRows.length}
        </span>
      </div>

      {assignedRows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-zinc-800 bg-zinc-950/50 px-3 py-3 text-xs text-zinc-500">
          Sin gerencias asignadas.
        </p>
      ) : (
        <ul className="divide-y divide-zinc-800 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900/65">
          {assignedRows.map(({ assignment, gerencia }) => {
            const externalId = gerencia?.gerencia_id ?? assignment.gerencia_id;
            const interval = formatInterval(assignment);
            const connected = connections?.selection === assignedIds
              ? connections.connected.has(`${assignment.gerencia_id}:${assignment.phoneKind}`)
              : null;
            const statusLabel = connected === null ? "Estado de conexión sin confirmar"
              : connected ? "Número publicitario conectado para el tipo asignado" : "Sin números publicitarios conectados para el tipo asignado";
            const statusColor = connected === null ? "bg-zinc-500" : connected ? "bg-emerald-400" : "bg-red-400";
            const weighted = selectionMode === "weighted_random" || selectionMode === "weighted_quota";

            return (
              <li key={assignment.gerencia_id} className="flex min-w-0 items-center gap-2 overflow-x-auto whitespace-nowrap px-2.5 py-2 text-[10px] text-zinc-400">
                <span role="img" aria-label={statusLabel} title={statusLabel} className={`size-2 shrink-0 rounded-full ${statusColor}`} />
                <span className="min-w-14 flex-1 truncate text-xs font-medium text-zinc-100" title={gerencia?.nombre}>
                  {gerencia?.nombre ?? "Gerencia sin nombre"}
                </span>
                <span className="tabular-nums">ID {externalId}</span>
                <span>{assignment.phoneMode === "fair" ? "Equitativo" : "Aleatorio"}</span>
                <span>{PHONE_KIND_LABEL[assignment.phoneKind]}</span>
                {interval && <span className="tabular-nums">{interval}</span>}
                {weighted && <span>{selectionMode === "weighted_quota" ? "Cuota" : "Peso"} {assignment.weight}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
