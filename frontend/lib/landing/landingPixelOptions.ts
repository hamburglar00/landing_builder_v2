import type { PurchaseCapiDraft } from "@/components/integraciones/PurchaseCapiSettingsFields";
import type { SupabaseClient } from "@supabase/supabase-js";
import { WHATSAPP_LANDING_PILOT_OWNER } from "../../../supabase/functions/_shared/whatsapp-landing-pilot";

export const LANDING_PIXEL_FIELDS = "pixel_id,comment,meta_currency,send_purchase_capi,include_purchase_type_capi,send_first_purchase_capi,send_repeat_purchase_capi,repeat_purchase_capi_window_days,repeat_purchase_capi_calendar_timezone,purchase_capi_min_amount_enabled,purchase_capi_min_amount";

export type LandingPixelOption = {
  pixel_id: string;
  comment: string;
  purchase: PurchaseCapiDraft;
};

export async function loadLandingPixelOptions(client: SupabaseClient, ownerId: string) {
  const table = client.from("conversions_pixel_configs");
  const query = ownerId === WHATSAPP_LANDING_PILOT_OWNER
    ? table.select(LANDING_PIXEL_FIELDS)
    : table.select("pixel_id,comment");
  const { data } = await query.eq("user_id", ownerId)
    .order("is_default", { ascending: false })
    .order("created_at", { ascending: true });
  return (data ?? []).map(landingPixelOption).filter(pixel => pixel.pixel_id);
}

export function landingPixelOption(row: Record<string, unknown>): LandingPixelOption {
  const enabled = row.send_purchase_capi !== false;
  return {
    pixel_id: String(row.pixel_id ?? "").trim(),
    comment: String(row.comment ?? "").trim(),
    purchase: {
      meta_currency: String(row.meta_currency || "ARS").trim().toUpperCase(),
      include_purchase_type_capi: row.include_purchase_type_capi !== false,
      send_first_purchase_capi: typeof row.send_first_purchase_capi === "boolean" ? row.send_first_purchase_capi : enabled,
      send_repeat_purchase_capi: typeof row.send_repeat_purchase_capi === "boolean" ? row.send_repeat_purchase_capi : enabled,
      repeat_purchase_capi_window_days: row.repeat_purchase_capi_window_days == null ? null : Number(row.repeat_purchase_capi_window_days),
      repeat_purchase_capi_calendar_timezone: typeof row.repeat_purchase_capi_calendar_timezone === "string" ? row.repeat_purchase_capi_calendar_timezone : null,
      purchase_capi_min_amount_enabled: row.purchase_capi_min_amount_enabled === true,
      purchase_capi_min_amount: String(row.purchase_capi_min_amount ?? 0),
    },
  };
}
