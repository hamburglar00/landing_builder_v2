"use client";

import { useActionMessage, ActionNotice, useActionFeedback } from "@/components/ui/ActionNotice";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { invokeFunction } from "@/lib/supabaseFunctions";
import { supabase } from "@/lib/supabaseClient";
import { PageHeader } from "@/components/ui/PanelPrimitives";
import { ATTRIBUTION_DETAIL_COLUMNS, CONFIGURABLE_COLUMNS, type ConversionColumnKey } from "@/components/conversiones/conversionPageShared";
import { ConversionColumnCheckbox, ConversionMilestonePayloadPermissions } from "@/components/conversiones/ConversionColumnCheckbox";
import { ClientModulePermissionsFields } from "@/components/clients/ClientModulePermissions";
import { DEFAULT_CLIENT_MODULE_PERMISSIONS } from "@/lib/clientModules";

type ColKey = ConversionColumnKey;

const DEFAULT_VISIBLE_COLUMNS: ColKey[] = [
  "phone",
  "email",
  "fn",
  "ln",
  "ct",
  "st",
  "from_meta_ads",
  "meta_pixel_id",
  "timestamp",
  "estado",
  "valor",
  "currency",
  "workspace_resolution_source",
  "test_event_code",
  "utm_campaign",
  "landing",
  "landing_resolution",
  "campana",
  "conjunto",
  "anuncio",
  "telefono_asignado",
  "promo_code",
];

export default function NuevoClientePage() {
  const router = useRouter();
  const [nombre, setNombre] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showLogs, setShowLogs] = useState(false);
  const [showAiAssistant, setShowAiAssistant] = useState(false);
  const [showPromotions, setShowPromotions] = useState(false);
  const [moduleVisibility, setModuleVisibility] = useState(DEFAULT_CLIENT_MODULE_PERMISSIONS);
  const [visibleCols, setVisibleCols] = useState<Set<ColKey>>(new Set(DEFAULT_VISIBLE_COLUMNS));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError, errorNoticeKey] = useActionMessage<string | null>(null);
  const notify = useActionFeedback();

  const toggleColumn = (col: ColKey) => {
    setVisibleCols((prev) => {
      const next = new Set(prev);
      if (next.has(col)) next.delete(col);
      else next.add(col);
      return next;
    });
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const normalizedName = nombre.trim().toLowerCase();
    if (!/^[a-z0-9]+$/.test(normalizedName)) {
      setError("Nombre invalido. Solo letras y numeros, sin espacios.");
      return;
    }
    setIsSubmitting(true);

    const { data, error: invokeError } = await invokeFunction<{ id?: string }>(
      supabase,
      "create-client",
      {
        body: {
          nombre: normalizedName,
          email,
          password,
          visibleColumns: [...visibleCols],
          showLogs,
          showAiAssistant,
          showPromotions,
          moduleVisibility,
        },
      },
    );

    setIsSubmitting(false);

    if (invokeError) {
      setError(invokeError.message);
      return;
    }

    if (data?.id) {
      notify("Cliente creado.");
      router.push("/admin/clientes");
    } else {
      setError("No se pudo confirmar la creación del cliente.");
    }
  };

  return (
    <div className="flex flex-col gap-6 sm:gap-8">
      <PageHeader
        title="Crear cliente"
        description="Creá un usuario de acceso con rol de cliente y configurá sus permisos iniciales."
        actions={
        <Link
          href="/admin/clientes"
          className="ui-button ui-button-secondary w-fit"
        >
          Volver al listado
        </Link>
        }
      />

      <section className="ui-card w-full max-w-2xl p-4 sm:p-6">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <label
              htmlFor="new-client-nombre"
              className="block text-xs font-medium text-zinc-200"
            >
              Nombre <span className="text-red-400">*</span>
            </label>
            <input
              id="new-client-nombre"
              type="text"
              required
              autoComplete="off"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-50 outline-none ring-0 transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-500/60"
              placeholder="ej: koben (solo minúsculas y números, para la URL de conversiones)"
            />
            <p className="text-[11px] text-zinc-500">
              Identificador unico e inmutable. Solo letras y numeros (sin espacios). Se usa en el endpoint de conversiones.
            </p>
          </div>
          <div className="space-y-2">
            <label
              htmlFor="new-client-email"
              className="block text-xs font-medium text-zinc-200"
            >
              Email
            </label>
            <input
              id="new-client-email"
              type="email"
              required
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-50 outline-none ring-0 transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-500/60"
              placeholder="cliente@ejemplo.com"
            />
          </div>
          <div className="space-y-2">
            <label
              htmlFor="new-client-password"
              className="block text-xs font-medium text-zinc-200"
            >
              Contraseña
            </label>
            <input
              id="new-client-password"
              type="text"
              required
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-50 outline-none ring-0 transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-500/60"
              placeholder="Ingresa la contraseña"
            />
          </div>

          <ClientModulePermissionsFields value={moduleVisibility} onChange={setModuleVisibility} />

          <div className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-900/50 p-3">
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-xs font-medium text-zinc-200">Configuración de Conversiones</p>
              <label className="inline-flex items-center gap-2 text-xs text-zinc-300">
                <input
                  type="checkbox"
                  checked={showLogs}
                  onChange={(e) => setShowLogs(e.target.checked)}
                />
                Mostrar logs
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-zinc-300">
                <input
                  type="checkbox"
                  checked={showAiAssistant}
                  onChange={(e) => setShowAiAssistant(e.target.checked)}
                />
                Mostrar agente IA
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-zinc-300">
                <input
                  type="checkbox"
                  checked={showPromotions}
                  onChange={(e) => setShowPromotions(e.target.checked)}
                />
                Activar promociones
              </label>
            </div>
            <p className="text-[11px] text-zinc-500">Columnas visibles en Tabla de Conversiones</p>
            <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
              {CONFIGURABLE_COLUMNS.map(col => <ConversionColumnCheckbox key={col} column={col}
                checked={visibleCols.has(col)} onChange={() => toggleColumn(col)} />)}
            </div>
            <ConversionMilestonePayloadPermissions enabled={visibleCols} onToggle={toggleColumn} />
            <fieldset>
              <legend className="mb-2 text-[11px] text-zinc-500">Datos del detalle de atribución</legend>
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                {ATTRIBUTION_DETAIL_COLUMNS.map(col => <ConversionColumnCheckbox key={col} column={col}
                  checked={visibleCols.has(col)} onChange={() => toggleColumn(col)} />)}
              </div>
            </fieldset>
          </div>

          {error && (
            <ActionNotice message={error} tone={"error"} noticeKey={errorNoticeKey} />
          )}

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center justify-center rounded-lg bg-zinc-50 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-70"
            >
              {isSubmitting ? "Creando cliente..." : "Crear cliente"}
            </button>
            <Link
              href="/admin/clientes"
              className="inline-flex items-center justify-center rounded-lg border border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800"
            >
              Cancelar
            </Link>
          </div>
        </form>
      </section>
    </div>
  );
}

