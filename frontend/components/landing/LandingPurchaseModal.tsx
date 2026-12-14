"use client";

import { useId, useState } from "react";
import ModalPortal from "@/components/ui/ModalPortal";
import { PurchaseCapiSettingsFields, type PurchaseCapiDraft } from "@/components/integraciones/PurchaseCapiSettingsFields";
import type { LandingPixelOption } from "@/lib/landing/landingPixelOptions";
import {
  normalizeLandingPurchaseOptions, parsePurchaseMinimumAmount, type LandingPurchaseOptions,
} from "../../../supabase/functions/_shared/landing-purchase-options";

export function LandingPurchaseModal({ pixel, value, onClose, onApply }: {
  pixel: LandingPixelOption;
  value?: LandingPurchaseOptions;
  onClose: () => void;
  onApply: (value: LandingPurchaseOptions | undefined) => void;
}) {
  const id = useId();
  const [custom, setCustom] = useState(!!value);
  const currencyChanged = !!value && value.currency !== pixel.purchase.meta_currency;
  const [draft, setDraft] = useState<PurchaseCapiDraft>(() => {
    if (!value) return pixel.purchase;
    return {
      ...value,
      meta_currency: pixel.purchase.meta_currency,
      purchase_capi_min_amount_enabled: currencyChanged ? pixel.purchase.purchase_capi_min_amount_enabled : value.purchase_capi_min_amount_enabled,
      purchase_capi_min_amount: currencyChanged ? pixel.purchase.purchase_capi_min_amount : String(value.purchase_capi_min_amount),
    };
  });
  const [error, setError] = useState("");

  function apply() {
    if (!custom) return onApply(undefined);
    const amount = draft.purchase_capi_min_amount_enabled ? parsePurchaseMinimumAmount(draft.purchase_capi_min_amount) : 0;
    if (amount === null) {
      setError("Ingresá un monto válido de hasta dos decimales.");
      return;
    }
    const settings = normalizeLandingPurchaseOptions({
      ...draft, pixelId: pixel.pixel_id, currency: draft.meta_currency, purchase_capi_min_amount: amount,
    });
    if (!settings) {
      setError("Revisá las opciones de Purchase antes de aplicar.");
      return;
    }
    onApply(settings);
  }

  return (
    <ModalPortal>
      <div className="ui-modal-backdrop z-50"
        onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}
        onKeyDown={event => { if (event.key === "Escape" && !event.defaultPrevented) onClose(); }}>
        <section role="dialog" aria-modal="true" aria-labelledby={id + "-title"}
          className="ui-modal flex max-h-[min(92dvh,48rem)] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-zinc-700 bg-zinc-950">
          <header className="border-b border-zinc-800 px-4 py-3">
            <h2 id={id + "-title"} className="text-base font-semibold text-zinc-100">Configuración avanzada de Purchase</h2>
            <p className="mt-1 text-xs text-zinc-400">Píxel {pixel.pixel_id}{pixel.comment && " · " + pixel.comment}</p>
          </header>
          <div className="overflow-y-auto px-4 py-3">
            <label className="flex items-center gap-3 text-sm font-medium text-zinc-100">
              <input type="checkbox" role="switch" className="h-4 w-4 accent-emerald-500" checked={custom}
                onChange={event => { setCustom(event.target.checked); setError(""); }} />
              Personalizar Purchase para esta landing
            </label>
            {custom ? <PurchaseCapiSettingsFields draft={draft} setDraft={setDraft} id={id} /> : (
              <p className="mt-2 text-xs text-zinc-400">Usa la configuración del píxel en Integraciones.</p>
            )}
            {custom && currencyChanged && <p className="mt-2 text-xs text-zinc-400">
              El píxel cambió de moneda. El monto mínimo usa la configuración actual del píxel.
            </p>}
            {error && <p role="alert" className="mt-3 text-sm text-red-400">{error}</p>}
          </div>
          <footer className="flex justify-end gap-2 border-t border-zinc-800 px-4 py-3">
            <button type="button" className="ui-button ui-button-secondary" onClick={onClose}>Cancelar</button>
            <button type="button" className="ui-button ui-button-primary" onClick={apply}>Aplicar a la landing</button>
          </footer>
        </section>
      </div>
    </ModalPortal>
  );
}
