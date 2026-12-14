"use client";

import CustomSelect from "@/components/ui/CustomSelect";
import type { PurchaseCapiOptions } from "../../../supabase/functions/_shared/landing-purchase-options";
import { SettingsSwitch } from "./MetaSettingsSwitch";

const DEFAULT_PURCHASE_TIME_ZONE = "America/Argentina/Buenos_Aires";
const PURCHASE_TIME_ZONES = ["UTC", ...(Intl.supportedValuesOf?.("timeZone") ?? [
  "America/Asuncion", "America/Bogota", "America/La_Paz", "America/Lima",
  "America/Mexico_City", "America/Montevideo", "America/Santiago", "America/Sao_Paulo",
])];

export type PurchaseCapiDraft = Omit<PurchaseCapiOptions, "purchase_capi_min_amount"> & {
  purchase_capi_min_amount: string;
  meta_currency: string;
};

export function PurchaseCapiSettingsFields({ draft, setDraft, id: pixelSettingsId }: {
  draft: PurchaseCapiDraft;
  setDraft: (update: (previous: PurchaseCapiDraft) => PurchaseCapiDraft) => void;
  id: string;
}) {
  return (
    <div className="mt-3 space-y-3">
      <div className="pixel-settings-group">
      <SettingsSwitch
        checked={draft.include_purchase_type_capi}
        label="Clasificar Purchase (first/repeat)"
        help="Distingue primeras cargas de recargas y habilita el límite del mismo día. Apagado: envía todas las compras una sola vez, sin clasificación ni límite de recargas."
        onChange={() => setDraft((p) => ({ ...p, include_purchase_type_capi: !p.include_purchase_type_capi }))}
      />
      {draft.include_purchase_type_capi ? (
        <div>
          <SettingsSwitch
            checked={draft.send_first_purchase_capi}
            disabled={draft.send_repeat_purchase_capi && draft.repeat_purchase_capi_calendar_timezone !== null}
            label="First Purchase"
            help="Envía a Meta las primeras cargas clasificadas como first."
            onChange={() => setDraft((p) => ({ ...p, send_first_purchase_capi: !p.send_first_purchase_capi }))}
          />
          <SettingsSwitch
            checked={draft.send_repeat_purchase_capi}
            label="Repeat Purchase"
            help="Envía a Meta las recargas clasificadas como repeat."
            onChange={() => setDraft((p) => ({
              ...p,
              send_repeat_purchase_capi: !p.send_repeat_purchase_capi,
              send_first_purchase_capi: p.repeat_purchase_capi_calendar_timezone !== null || p.send_first_purchase_capi,
            }))}
          />
        </div>
      ) : null}
      </div>
      {draft.include_purchase_type_capi && draft.send_repeat_purchase_capi ? (
        <div className="pixel-settings-group">
          <SettingsSwitch
            checked={draft.repeat_purchase_capi_window_days !== null || draft.repeat_purchase_capi_calendar_timezone !== null}
            label="Limitar envío de Repeat Purchase"
            help="Elegí una ventana de 24 horas por día o la fecha calendario de la primera carga. Apagado: las recargas se envían siempre. Las conversiones internas se siguen registrando."
            onChange={() => setDraft((p) => ({
              ...p,
              repeat_purchase_capi_window_days:
                p.repeat_purchase_capi_window_days === null && p.repeat_purchase_capi_calendar_timezone === null ? 7 : null,
              repeat_purchase_capi_calendar_timezone: null,
            }))}
          />
          {draft.repeat_purchase_capi_window_days !== null || draft.repeat_purchase_capi_calendar_timezone !== null ? (
            <div className="mt-2 max-w-sm space-y-3">
              <CustomSelect
                label="Plazo desde la primera carga"
                id={`${pixelSettingsId}-purchase-window`}
                value={draft.repeat_purchase_capi_calendar_timezone !== null ? "calendar" : String(draft.repeat_purchase_capi_window_days)}
                options={[{ value: "calendar", label: "Primera carga y recargas del mismo día" }, ...Array.from({ length: 30 }, (_, index) => ({
                  value: String(index + 1),
                  label: `${index + 1} ${index === 0 ? "día" : "días"}`,
                }))]}
                onChange={(value) => setDraft((p) => ({
                  ...p,
                  repeat_purchase_capi_window_days: value === "calendar" ? null : Number(value),
                  repeat_purchase_capi_calendar_timezone: value === "calendar"
                    ? p.repeat_purchase_capi_calendar_timezone ?? DEFAULT_PURCHASE_TIME_ZONE
                    : null,
                  send_first_purchase_capi: value === "calendar" || p.send_first_purchase_capi,
                }))}
                labelClassName="text-[11px] font-semibold text-zinc-400"
                buttonClassName="h-9 px-3 text-sm"
              />
              {draft.repeat_purchase_capi_calendar_timezone !== null && <div>
                <CustomSelect
                  id={`${pixelSettingsId}-purchase-time-zone`}
                  label="Zona horaria de la cuenta de anuncios"
                  labelClassName="text-[11px] font-semibold text-zinc-400"
                  buttonClassName="h-9 px-3 text-sm"
                  value={draft.repeat_purchase_capi_calendar_timezone}
                  options={Array.from(new Set([
                    DEFAULT_PURCHASE_TIME_ZONE, draft.repeat_purchase_capi_calendar_timezone, ...PURCHASE_TIME_ZONES,
                  ])).map((zone) => ({
                    value: zone,
                    label: zone === DEFAULT_PURCHASE_TIME_ZONE ? "Buenos Aires (Argentina)" : zone.replaceAll("_", " "),
                  }))}
                  onChange={(zone) => setDraft((p) => ({ ...p, repeat_purchase_capi_calendar_timezone: zone }))}
                  portal
                />
                <p className="mt-1 text-[11px] text-zinc-400">Las recargas se envían hasta la medianoche de esa zona horaria.</p>
              </div>}
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="pixel-settings-group">
        <SettingsSwitch
          checked={draft.purchase_capi_min_amount_enabled}
          label="Filtrar Purchase por monto mínimo"
          help={`Aplica sólo a este píxel y a compras en ${draft.meta_currency}. No convierte monedas; las compras en otra moneda no usan el umbral. No modifica Conversiones.`}
          onChange={() => setDraft((p) => ({
            ...p,
            purchase_capi_min_amount_enabled: !p.purchase_capi_min_amount_enabled,
          }))}
        />
        {draft.purchase_capi_min_amount_enabled ? (
          <label className="mt-2 block max-w-[220px] text-[11px] font-semibold text-zinc-400">
            Monto mínimo {draft.meta_currency}
            <input
              type="text"
              inputMode="decimal"
              value={draft.purchase_capi_min_amount}
              onChange={(event) => setDraft((p) => ({
                ...p,
                purchase_capi_min_amount: event.target.value,
              }))}
              className="mt-1 h-9 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm font-normal text-zinc-100"
            />
          </label>
        ) : null}
      </div>
    </div>
  );
}
