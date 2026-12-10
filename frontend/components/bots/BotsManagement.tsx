"use client";
import { TrashIcon } from "@/components/ui/TrashIcon";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import {
  createGerencia,
  updateGerencia,
  deleteGerencia,
  fetchGerenciaWorkGroups,
  createGerenciaWorkGroup,
  updateGerenciaWorkGroup,
  deleteGerenciaWorkGroup,
  formatGerenciaError,
} from "@/lib/gerencias/gerenciasDb";
import { createAtrioClient } from "@/lib/atrio/atrioDb";
import type { Gerencia, GerenciaWorkGroup } from "@/lib/gerencias/types";
import type { ReportingCurrency } from "@/lib/currency";
import {
  BotImportError,
  DIRECTORY_UNAVAILABLE,
} from "@/lib/bots/import-errors";
import type { DirectoryBot, ImportDirectory } from "@/lib/bots/directory";
import { formatWhatsAppDisplayPhone } from "@/lib/phoneFormatting";
import { ModalShell } from "@/components/ui/PanelPrimitives";
import { ActionNotice, useActionMessage, useActionFeedback } from "@/components/ui/ActionNotice";
import CustomSelect from "@/components/ui/CustomSelect";
import { useAppConfirm } from "@/components/ui/AppConfirmDialog";
import { GerenciaWorkGroupsPanel } from "@/components/gerencias/GerenciaWorkGroupsPanel";
import { requestBotsWorkspace } from "@/lib/bots/workspaceRequest";
const field =
  "h-10 w-full rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg-0)] px-3 text-sm text-[var(--color-text-strong)] outline-none placeholder:text-zinc-500 focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-soft-bg)] disabled:opacity-50";

const botTypes = new Map([
  ["mkt", "MKT"],
  ["ads", "Ads"],
  ["carga", "Carga"],
  ["load", "Carga"],
  ["assistant", "Asistente"],
]);

function ImportBotList({ bots }: { bots: DirectoryBot[] }) {
  return (
    <ul className="mt-2 divide-y divide-zinc-800">
      {bots.map((bot) => {
        const whatsapp = bot.channel === "whatsapp";
        const label = whatsapp
          ? formatWhatsAppDisplayPhone(bot.phone) || "Sin número vinculado"
          : bot.advisor_slug || bot.name || "Atrio";
        let channel = whatsapp ? "WhatsApp" : "Atrio";
        if (whatsapp && bot.whatsapp_usage === "follow_up") channel = "WhatsApp de ventas";
        if (whatsapp && bot.whatsapp_usage === "acquisition") channel = "WhatsApp publicitario";
        return (
          <li key={`${bot.channel}:${bot.manager_id}`} className="py-2 last:pb-0">
            <span className="block break-words font-medium text-zinc-200">{label}</span>
            <span className="text-zinc-400">
              {channel} · {botTypes.get(bot.role) ?? bot.role}{!bot.active && " · Inactivo"}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function BotsManagement({
  userId,
  workspace,
  gerencias,
  isAdmin,
  canAtrio,
  onChanged,
  onImported,
}: {
  userId: string;
  workspace: ReportingCurrency;
  gerencias: Gerencia[];
  isAdmin: boolean;
  canAtrio: boolean;
  onChanged: () => Promise<void>;
  onImported: (
    gerenciaId?: number,
    refreshInventory?: boolean,
  ) => Promise<void>;
}) {
  const notify = useActionFeedback();
  const [open, setOpen] = useState(false),
    [mode, setMode] = useState("agency"),
    [id, setId] = useState(""),
    [name, setName] = useState(""),
    [slug, setSlug] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError, errorNoticeKey] = useActionMessage(""),
    [preview, setPreview] = useState<ImportDirectory | null>(null),
    [notice, setNotice, noticeNoticeKey] = useActionMessage("");
  const [legacyAgency, setLegacyAgency] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false),
    [groups, setGroups] = useState<GerenciaWorkGroup[]>([]);
  const [managementGerencias,setManagementGerencias]=useState<Gerencia[]>(gerencias);
  const closeLinkModal = useCallback(() => setOpen(false), []);
  const closeGroupsModal = useCallback(() => setGroupOpen(false), []);
  useEffect(() => {
    setOpen(false);
    setLegacyAgency(false);
    setPreview(null);
    setNotice("");
    setGroupOpen(false);
  }, [workspace, userId, setNotice]);
  async function request(action: "preview" | "import") {
    const numericId = Number(id);
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(numericId))
      throw Error("Ingresá un ID entero positivo.");
    const { data } = await supabase.auth.getSession();
    if (!data.session) throw Error("Volvé a iniciar sesión.");
    const response = await fetch("/api/bots/import", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${data.session.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        action,
        kind: mode,
        id: numericId,
        workspaceCurrency: workspace,
      }),
      signal: AbortSignal.timeout(60000),
    });
    const body = await response.json();
    if (!response.ok)
      throw new BotImportError(
        body.error || "No se pudo importar.",
        response.status === 503 ? body.code : undefined,
      );
    return body;
  }
  async function save() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      let legacyAgencyId: number | undefined;
      let importedWhatsAppIds: number[] = [];
      let successMessage = "";
      if (mode === "agency" && legacyAgency) {
        const agencyId = Number(id);
        if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(agencyId))
          throw Error("Ingresá un ID entero positivo.");
        // Restore the original explicit gerencia link, using the caller's RLS session.
        // An existing link in another workspace/client must never be moved or overwritten.
        const lookup=await supabase.from("gerencias").select("id,user_id,source_type,gerencia_id,workspace_currency")
          .eq("user_id",userId).eq("workspace_currency",workspace).eq("source_type","pbadmin").eq("gerencia_id",agencyId).maybeSingle();
        if(lookup.error)throw lookup.error;
        const existing = [lookup.data].filter((row):row is NonNullable<typeof row>=>!!row).find(
          (group) =>
            group.source_type === "pbadmin" &&
            group.gerencia_id === agencyId &&
            (!group.user_id || group.user_id === userId) &&
            (!group.workspace_currency ||
              group.workspace_currency === workspace),
        );
        if (!existing) {
          try {
            await createGerencia(userId, {
              nombre: name.trim() || `Gerencia #${agencyId}`,
              source_type: "pbadmin",
              gerencia_id: agencyId,
              workspace_currency: workspace,
            });
          } catch (error) {
            throw Error(
              formatGerenciaError(error, "No se pudo vincular la gerencia."),
            );
          }
        }
        legacyAgencyId = existing?.id ?? agencyId;
        successMessage =
          "Gerencia vinculada. Se sincronizan sus teléfonos de WhatsApp." +
            (canAtrio
              ? " Los asesores de Atrio se vinculan desde su opción específica."
              : "");
      } else if (mode === "manual") {
        if (!name.trim()) throw Error("Ingresá el nombre de la gerencia.");
        await createGerencia(userId, {
          nombre: name,
          source_type: "manual",
          workspace_currency: workspace,
        });
        successMessage = "Gerencia creada.";
      } else if (mode === "atrio") {
        await createAtrioClient(userId, {
          workspaceCurrency: workspace,
          slug,
          atrioId: id,
        });
        successMessage = "Cliente de Atrio vinculado.";
      } else {
        const result = await request("import");
        importedWhatsAppIds = result.whatsappAgencyIds ?? [];
        successMessage = `${result.gerencias} gerencia(s) y ${result.asesores} asesor(es) agregados. ${result.existentes} vínculo(s) ya existían.${result.warnings.length ? " " + result.warnings.join(" ") : ""}`;
      }
      if (legacyAgencyId !== undefined) await onImported(legacyAgencyId, false);
      else if (importedWhatsAppIds.length) {
        // The import already wrote the authoritative inventory.
        await onImported(importedWhatsAppIds.length === 1 ? importedWhatsAppIds[0] : undefined, false);
      }
      await onChanged();
      setNotice(successMessage);
      setOpen(false);
      setPreview(null);
      setLegacyAgency(false);
      setId("");
      setName("");
      setSlug("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setBusy(false);
    }
  }
  async function groupsChanged(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError("");
    try {
      await action();
      setGroups(await fetchGerenciaWorkGroups(userId, workspace));
      notify(message);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el grupo.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {!isAdmin && (
          <button
            type="button"
            className="ui-button ui-button-secondary"
            onClick={async () => {
              setError("");
              try {
                const metadata=await requestBotsWorkspace<{gerencias:Gerencia[]}>({action:"gerencias",workspace});
                setManagementGerencias(metadata.gerencias);
                setGroups(await fetchGerenciaWorkGroups(userId, workspace));
                setGroupOpen(true);
              } catch (e) {
                setError(
                  e instanceof Error
                    ? e.message
                    : "No se pudieron cargar los grupos.",
                );
              }
            }}
          >
            Grupos de trabajo
          </button>
        )}
        <button
          type="button"
          className="ui-button ui-button-primary"
          onClick={() => {
            setError("");
            setPreview(null);
            setLegacyAgency(false);
            setOpen(true);
          }}
        >
          Vincular Bots
        </button>
      </div>
      <ActionNotice noticeKey={noticeNoticeKey} message={notice} />
      {!open && !groupOpen && <ActionNotice noticeKey={errorNoticeKey} message={error} tone="error" />}
      <ModalShell
        open={open}
        title="Vincular Bots"
        description="Importá los bots de PBAdmin o agregá una gerencia manual."
        onClose={closeLinkModal}
        closeDisabled={busy}
        width="sm"
        footer={
          mode === "manual" || mode === "atrio" || preview || legacyAgency ? (
            <button
              type="button"
              className="ui-button ui-button-primary"
              disabled={busy}
              onClick={() => void save()}
            >
              {busy
                ? "Guardando…"
                : legacyAgency
                  ? "Vincular gerencia"
                  : preview
                    ? "Importar bots"
                    : "Guardar"}
            </button>
          ) : (
            <button
              type="button"
              className="ui-button ui-button-primary"
              disabled={busy || !id}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  setPreview(await request("preview"));
                } catch (e) {
                  if (
                    mode === "agency" &&
                    e instanceof BotImportError &&
                    e.code === DIRECTORY_UNAVAILABLE
                  ) {
                    setLegacyAgency(true);
                  } else
                    setError(
                      e instanceof BotImportError &&
                        e.code === DIRECTORY_UNAVAILABLE
                        ? "La importación por propietario todavía no está disponible. Podés vincular cada gerencia mediante su Agency ID."
                        : e instanceof Error
                          ? e.message
                          : "No se pudo consultar.",
                    );
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "Buscando…" : "Buscar bots"}
            </button>
          )
        }
      >
        <div className="space-y-4">
          <CustomSelect
            id="bots-link-mode"
            label="Vincular mediante"
            disabled={busy}
            portal
            value={mode}
            onChange={(value) => {
              setMode(value);
              setLegacyAgency(false);
              setPreview(null);
              setName("");
              setId("");
              setError("");
            }}
            options={[
              { value: "agency", label: "Agency ID · una gerencia" },
              { value: "owner", label: "Owner ID · todas sus gerencias" },
              { value: "manual", label: "Gerencia manual" },
              ...(canAtrio
                ? [
                    {
                      value: "atrio",
                      label: "Vincular asesor de Atrio existente",
                    },
                  ]
                : []),
            ]}
          />
          {mode !== "manual" && (
            <label className="block space-y-1 text-xs text-zinc-400">
              <span>
                {mode === "owner"
                  ? "Owner ID"
                  : mode === "atrio"
                    ? "ID del asesor de Atrio"
                    : "Agency ID"}
              </span>
              <input
                className={field}
                disabled={busy}
                value={id}
                inputMode={mode === "atrio" ? "text" : "numeric"}
                placeholder={mode === "atrio" ? "UUID del asesor" : "Ej.: 123"}
                onChange={(e) => {
                  setId(e.target.value);
                  setLegacyAgency(false);
                  setPreview(null);
                }}
              />
            </label>
          )}
          {(mode === "manual" || legacyAgency) && (
            <label className="block space-y-1 text-xs text-zinc-400">
              <span>
                {legacyAgency
                  ? "Nombre de la gerencia (opcional)"
                  : "Nombre de la gerencia"}
              </span>
              <input
                className={field}
                disabled={busy}
                value={name}
                placeholder="Nombre de la gerencia"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          )}
          {legacyAgency && (
            <div
              role="status"
              className="rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg-0)] p-3 text-xs leading-relaxed text-[var(--color-text-soft)]"
            >
              Podés vincular esta gerencia y sincronizar sus teléfonos de
              WhatsApp como antes. El detalle completo de bots todavía no está
              disponible.
              {canAtrio &&
                " Para Atrio, elegí «Vincular asesor de Atrio existente»."}
            </div>
          )}
          {mode === "atrio" && (
            <label className="block space-y-1 text-xs text-zinc-400">
              <span>Slug del asesor</span>
              <input
                className={field}
                disabled={busy}
                value={slug}
                placeholder="Ej.: nombre-del-asesor"
                onChange={(e) => setSlug(e.target.value)}
              />
            </label>
          )}
          <ActionNotice noticeKey={errorNoticeKey} message={error} tone="error" />
          {preview && (
            <div className="space-y-3">
              <p className="text-xs text-zinc-300">
                {preview.agencies.length} gerencias ·{" "}
                {preview.agencies.reduce((n, g) => n + g.bots.length, 0) +
                  preview.unassigned.length}{" "}
                bots
              </p>
              {!preview.agencies.length && !preview.unassigned.length && (
                <p className="text-xs text-zinc-400">
                  No se encontraron bots disponibles para importar.
                </p>
              )}
              <div className="max-h-64 space-y-2 overflow-y-auto">
                {preview.agencies.map((group) => (
                  <div
                    key={group.agency_id}
                    className="rounded-lg border border-zinc-800 p-3 text-xs"
                  >
                    <strong className="text-zinc-200">
                      {group.name} · ID {group.agency_id}
                    </strong>
                    <ImportBotList bots={group.bots} />
                  </div>
                ))}
                {preview.unassigned.length > 0 && (
                  <div className="rounded-lg border border-zinc-800 p-3 text-xs">
                    <strong className="text-zinc-200">Bots sin gerencia</strong>
                    <ImportBotList bots={preview.unassigned} />
                  </div>
                )}
              </div>
              {preview.unassigned.length > 0 && (
                <p className="text-xs text-amber-300">
                  {preview.unassigned.length} bot(s) sin gerencia. Se vinculan
                  los asesores de Atrio válidos; los teléfonos sin gerencia
                  requieren configuración en PBAdmin.
                </p>
              )}
            </div>
          )}
        </div>
      </ModalShell>
      <ModalShell
        open={groupOpen}
        title="Grupos de trabajo"
        width="lg"
        onClose={closeGroupsModal}
        closeDisabled={busy}
      >
        <ActionNotice noticeKey={errorNoticeKey} message={error} tone="error" />
        <GerenciaWorkGroupsPanel
          gerencias={managementGerencias}
          groups={groups}
          saving={busy}
          onCreate={(name, ids) =>
            groupsChanged(() =>
              createGerenciaWorkGroup(userId, name, ids, workspace), "Grupo creado.",
            )
          }
          onUpdate={(groupId, name, ids) =>
            groupsChanged(() => updateGerenciaWorkGroup(groupId, name, ids), "Grupo actualizado.")
          }
          onDelete={(groupId) =>
            groupsChanged(() => deleteGerenciaWorkGroup(groupId), "Grupo eliminado.")
          }
        />
      </ModalShell>
    </div>
  );
}

export function GerenciaActions({
  gerencia,
  onChanged,
  menuItem = false,
}: {
  gerencia: Gerencia;
  onChanged: () => Promise<void>;
  menuItem?: boolean;
}) {
  const notify = useActionFeedback();
  const confirm = useAppConfirm(),
    [open, setOpen] = useState(false),
    [name, setName] = useState(""),
    [id, setId] = useState(""),
    [source, setSource] = useState<"pbadmin" | "manual">("pbadmin"),
    [error, setError, errorNoticeKey] = useActionMessage(""),
    [busy, setBusy] = useState(false);
  const closeModal = useCallback(() => setOpen(false), []);
  return (
    <>
      <button
        type="button"
        role={menuItem ? "menuitem" : undefined}
        className={menuItem ? undefined : "ml-auto rounded-lg border border-zinc-700 px-2 py-1 text-xs text-zinc-300"}
        onClick={() => {
          setName(gerencia.nombre);
          setId(String(gerencia.gerencia_id ?? ""));
          setSource(gerencia.source_type ?? "pbadmin");
          setError("");
          setOpen(true);
        }}
      >
        Administrar gerencia
      </button>
      <ModalShell
        open={open}
        title="Administrar gerencia"
        onClose={closeModal}
        closeDisabled={busy}
        footer={
          <div className="flex w-full justify-between gap-3">
            <button
              className="ui-button ui-button-danger inline-flex items-center gap-1.5"
              disabled={busy}
              onClick={async () => {
                if (
                  !(await confirm({
                    title: "Eliminar gerencia",
                    description: `Se elimina ${gerencia.nombre} del constructor y sus teléfonos y asignaciones asociados.`,
                    confirmLabel: "Eliminar",
                    danger: true,
                  }))
                )
                  return;
                setBusy(true);
                try {
                  await deleteGerencia(gerencia.id);
                  await onChanged();
                  setOpen(false);
                  notify("Gerencia eliminada.");
                } catch (e) {
                  setError(formatGerenciaError(e, "No se pudo eliminar."));
                } finally {
                  setBusy(false);
                }
              }}
            >
              <TrashIcon />
              Eliminar gerencia
            </button>
            <button
              className="ui-button ui-button-primary"
              disabled={busy || !name.trim()}
              onClick={async () => {
                if (
                  source === "pbadmin" &&
                  (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))
                ) {
                  setError("Ingresá un Agency ID entero positivo.");
                  return;
                }
                setBusy(true);
                try {
                  await updateGerencia(gerencia.id, {
                    nombre: name,
                    source_type: source,
                    gerencia_id:
                      source === "pbadmin" ? Number(id) : gerencia.gerencia_id,
                  });
                  await onChanged();
                  setOpen(false);
                  notify("Gerencia actualizada.");
                } catch (e) {
                  setError(formatGerenciaError(e, "No se pudo guardar."));
                } finally {
                  setBusy(false);
                }
              }}
            >
              Guardar
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          <label className="block space-y-1 text-xs text-zinc-400">
            <span>Nombre</span>
            <input
              className={field}
              value={name}
              disabled={busy}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <CustomSelect
            id="bots-gerencia-source"
            label="Origen"
            value={source}
            disabled={busy}
            portal
            onChange={(value) => setSource(value as "pbadmin" | "manual")}
            options={[
              { value: "pbadmin", label: "PBAdmin" },
              { value: "manual", label: "Manual" },
            ]}
          />
          {source === "pbadmin" && (
            <label className="block space-y-1 text-xs text-zinc-400">
              <span>Agency ID</span>
              <input
                className={field}
                value={id}
                disabled={busy}
                onChange={(e) => setId(e.target.value)}
              />
            </label>
          )}
          <ActionNotice noticeKey={errorNoticeKey} message={error} tone="error" />
        </div>
      </ModalShell>
    </>
  );
}
