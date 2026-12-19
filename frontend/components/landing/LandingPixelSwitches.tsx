"use client";

import { useState } from "react";
import { LandingPurchaseModal } from "./LandingPurchaseModal";
import type { LandingPixelOption } from "@/lib/landing/landingPixelOptions";
import type { LandingThemeConfig } from "@/lib/landing/types";
import { templateChannel } from "@/lib/landing/channels";
import { templateNumberForOption } from "../../../supabase/functions/_shared/landing-template";
import {
  LANDING_META_EVENTS,
  landingMetaRows,
  type LandingMetaMatrix,
} from "../../../supabase/functions/_shared/landing-meta-matrix";

type PixelFlag = "sendViewContentPixel" | "sendContactPixel";

export function LandingPixelSwitches({ config, onChange, onMatrixChange, selectedPixel }: {
  config: LandingThemeConfig;
  onChange: (flag: PixelFlag, checked: boolean) => void;
  onMatrixChange?: (matrix: LandingMetaMatrix) => void;
  selectedPixel?: LandingPixelOption;
}) {
  const isAtrio = templateChannel(config.template) === "atrio";
  const template = templateNumberForOption(config.template);
  const rows = isAtrio || !onMatrixChange ? [] : landingMetaRows(template);
  const matrix = config.metaMatrix ?? {};
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const purchaseOptions = selectedPixel?.pixel_id === matrix.purchaseOptions?.pixelId ? matrix.purchaseOptions : undefined;
  const switches: Array<{ flag: PixelFlag; label: string; checked: boolean }> = [
    { flag: "sendViewContentPixel", label: "Enviar ViewContent por Pixel", checked: config.sendViewContentPixel === true },
    {
      flag: "sendContactPixel",
      label: isAtrio || template === 11 ? "Enviar evento del CTA por Pixel" : "Enviar Contact por Pixel al tocar el CTA",
      checked: config.sendContactPixel,
    },
  ];

  const inheritedSwitches = switches.filter(({ flag }) => !rows.length ||
    !matrix[flag === "sendViewContentPixel" ? "landing_view" : "landing_cta"]);
  const purchaseControls = onMatrixChange && (isAtrio || rows.length > 0) && (
    <div className={isAtrio
      ? "flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800 px-3 py-3"
      : "flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 pt-3"}>
      <button type="button" disabled={!selectedPixel}
        className="ui-button ui-button-secondary disabled:opacity-50" onClick={() => setAdvancedOpen(true)}>
        Configuración avanzada de Purchase
      </button>
      <span className="text-xs text-zinc-400">
        {selectedPixel ? (purchaseOptions ? "Personalizada para esta landing" : "Heredada del píxel") : "Seleccioná un píxel"}
      </span>
      {advancedOpen && selectedPixel && <LandingPurchaseModal key={selectedPixel.pixel_id}
        pixel={selectedPixel} value={purchaseOptions} onClose={() => setAdvancedOpen(false)}
        onApply={purchase => {
          const next = { ...matrix };
          if (purchase) next.purchaseOptions = purchase;
          else if (purchaseOptions) delete next.purchaseOptions;
          onMatrixChange(next);
          setAdvancedOpen(false);
        }} />}
    </div>
  );
  return <>
    {rows.length > 0 && (
      <div className="space-y-2 rounded-lg border border-zinc-800 px-3 py-3">
        <p className="text-xs text-zinc-300">Elegí el evento y cómo enviarlo. «Heredar del píxel» conserva las reglas de Integraciones.</p>
        <div className="grid grid-cols-[minmax(0,1fr)_3.25rem_3.25rem] gap-x-2 text-xs font-medium text-zinc-400">
          <span>Hito y evento</span><span className="text-center">Pixel</span><span className="text-center">CAPI</span>
          {rows.map(({ key, label, suggested, browser }) => {
            const rule = matrix[key];
            const title = key === "landing_cta" && template === 11 ? "Clic en Crear cuenta" : label;
            const update = (next: LandingMetaMatrix[typeof key]) => {
              const copy = { ...matrix };
              if (next) copy[key] = next;
              else delete copy[key];
              onMatrixChange?.(copy);
            };
            return (
              <div className="col-span-3 grid grid-cols-subgrid items-center border-t border-zinc-800 py-2" key={key}>
                <label className="min-w-0 space-y-1">
                  <span className="block text-zinc-200">{title}</span>
                  <select
                    className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-zinc-100"
                    value={rule?.event ?? ""}
                    onChange={event => {
                      const name = LANDING_META_EVENTS.find(value => value === event.target.value);
                      update(name ? { event: name, pixel: rule?.pixel ?? false, capi: rule?.capi ?? true } : undefined);
                    }}
                  >
                    <option value="">Heredar del píxel</option>
                    {LANDING_META_EVENTS.map(name => <option key={name} value={name}>{name}{name === suggested ? " (sugerido)" : ""}</option>)}
                  </select>
                </label>
                {(["pixel", "capi"] as const).map(transport => transport === "pixel" && !browser
                  ? <span className="text-center" key={transport} aria-label="Solo servidor">—</span>
                  : <input type="checkbox" role="switch" className="mx-auto h-4 w-4 accent-emerald-500"
                    key={transport} aria-label={`${transport === "pixel" ? "Pixel" : "CAPI"}: ${title}`}
                    disabled={!rule} checked={rule?.[transport] ?? false}
                    onChange={event => rule && update({ ...rule, [transport]: event.target.checked })}
                  />)}
              </div>
            );
          })}
        </div>
        {purchaseControls}
      </div>
    )}
    {inheritedSwitches.map(({ flag, label, checked }) => (
    <label key={flag} className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-950/30 px-3 py-2">
      <span className="text-xs font-medium text-zinc-300">{label}</span>
      <button
        type="button"
        role="switch"
        aria-label={label}
        aria-checked={checked}
        onClick={() => onChange(flag, !checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition ${
          checked ? "border-emerald-500/60 bg-emerald-500/30" : "border-zinc-700 bg-zinc-800"
        }`}
      >
        <span className={`inline-block h-5 w-5 transform rounded-full bg-white transition ${checked ? "translate-x-5" : "translate-x-0.5"}`} />
      </button>
    </label>
    ))}
    {isAtrio && purchaseControls}
  </>;
}
