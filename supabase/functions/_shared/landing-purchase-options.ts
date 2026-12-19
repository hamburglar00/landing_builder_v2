export type PurchaseCapiOptions = {
  include_purchase_type_capi: boolean;
  send_first_purchase_capi: boolean;
  send_repeat_purchase_capi: boolean;
  repeat_purchase_capi_window_days: number | null;
  repeat_purchase_capi_calendar_timezone: string | null;
  purchase_capi_min_amount_enabled: boolean;
  purchase_capi_min_amount: number;
};

export type LandingPurchaseOptions = PurchaseCapiOptions & { pixelId: string; currency: string };

export function parsePurchaseMinimumAmount(value: string): number | null {
  const normalized = value.trim().replace(",", ".");
  if (!/^\d{1,18}(?:\.\d{1,2})?$/.test(normalized)) return null;
  const amount = Number(normalized);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

export function normalizeLandingPurchaseOptions(value: unknown): LandingPurchaseOptions | undefined {
  if (!value || typeof value !== "object") return;
  const source = value as Record<string, unknown>;
  if (typeof source.pixelId !== "string" || !/^\d{5,25}$/.test(source.pixelId) ||
      typeof source.currency !== "string" || !/^[A-Z]{3}$/.test(source.currency) ||
      typeof source.include_purchase_type_capi !== "boolean" || typeof source.send_first_purchase_capi !== "boolean" ||
      typeof source.send_repeat_purchase_capi !== "boolean" || typeof source.purchase_capi_min_amount_enabled !== "boolean" ||
      typeof source.purchase_capi_min_amount !== "number" || parsePurchaseMinimumAmount(String(source.purchase_capi_min_amount)) === null) return;
  const days = source.repeat_purchase_capi_window_days;
  const zone = source.repeat_purchase_capi_calendar_timezone;
  if (days !== null && (typeof days !== "number" || !Number.isInteger(days) || days < 1 || days > 30)) return;
  if (zone !== null) {
    if (days !== null || typeof zone !== "string" || zone.length > 90) return;
    try { new Intl.DateTimeFormat("en", { timeZone: zone }); } catch { return; }
  }
  return {
    pixelId: source.pixelId,
    currency: source.currency,
    include_purchase_type_capi: source.include_purchase_type_capi,
    send_first_purchase_capi: source.send_first_purchase_capi || (source.send_repeat_purchase_capi && zone !== null),
    send_repeat_purchase_capi: source.send_repeat_purchase_capi,
    repeat_purchase_capi_window_days: days as number | null,
    repeat_purchase_capi_calendar_timezone: zone as string | null,
    purchase_capi_min_amount_enabled: source.purchase_capi_min_amount_enabled,
    purchase_capi_min_amount: source.purchase_capi_min_amount,
  };
}
