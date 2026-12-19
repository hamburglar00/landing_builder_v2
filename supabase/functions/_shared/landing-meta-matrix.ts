import { WHATSAPP_LANDING_PILOT_OWNER } from "./whatsapp-landing-pilot.ts";
import { usesAtrioTemplate } from "./landing-template.ts";
import { normalizeLandingPurchaseOptions, type LandingPurchaseOptions } from "./landing-purchase-options.ts";

export const LANDING_META_EVENTS = [
  "ViewContent", "Contact", "Lead", "CompleteRegistration", "InitiateCheckout", "Purchase",
] as const;
export type LandingMetaEvent = typeof LANDING_META_EVENTS[number];

export const LANDING_META_MILESTONES = [
  { key: "landing_view", label: "Visita a la landing", suggested: "ViewContent", browser: true },
  { key: "landing_cta", label: "Clic en el botón principal", suggested: "Contact", browser: true },
  { key: "account_created", label: "Credenciales en pantalla", suggested: "InitiateCheckout", browser: true },
  { key: "whatsapp_click", label: "Clic para abrir WhatsApp", suggested: "Contact", browser: true },
  { key: "first_message", label: "Primer mensaje con código", suggested: "Lead", browser: false },
  { key: "username_requested", label: "Solicitud de usuario por WhatsApp", suggested: "CompleteRegistration", browser: false },
  { key: "username_sent", label: "Entrega de usuario por WhatsApp", suggested: "InitiateCheckout", browser: false },
  { key: "first_purchase", label: "Primera carga acreditada", suggested: "Purchase", browser: false },
  { key: "repeat_purchase", label: "Recarga acreditada", suggested: "Purchase", browser: false },
] as const;
export type LandingMetaMilestone = typeof LANDING_META_MILESTONES[number]["key"];
export type LandingMetaRule = { event: LandingMetaEvent; pixel: boolean; capi: boolean };
export type LandingMetaMatrix = Partial<Record<LandingMetaMilestone, LandingMetaRule>> & {
  purchaseOptions?: LandingPurchaseOptions;
};

export function landingMetaRows(template: number) {
  if (![1, 2, 3, 4, 5, 6, 10, 11].includes(template)) return [];
  return LANDING_META_MILESTONES.filter(({ key }) => template === 11
    ? key !== "username_requested" && key !== "username_sent"
    : key !== "account_created" && key !== "whatsapp_click");
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function normalizeLandingMetaMatrix(value: unknown, template?: number, pixelId?: string): LandingMetaMatrix | undefined {
  const source = record(value);
  const result: LandingMetaMatrix = {};
  const rows = template === undefined ? LANDING_META_MILESTONES : landingMetaRows(template);
  for (const { key, browser } of rows) {
    const rule = record(source[key]);
    if (!LANDING_META_EVENTS.includes(rule.event as LandingMetaEvent) ||
        typeof rule.pixel !== "boolean" || typeof rule.capi !== "boolean") continue;
    result[key] = { event: rule.event as LandingMetaEvent, pixel: browser && rule.pixel, capi: rule.capi };
  }
  // Atrio keeps its fixed events. Only Purchase delivery settings can be customized.
  if (rows.length > 0 || (template !== undefined && usesAtrioTemplate(template))) {
    const purchase = normalizeLandingPurchaseOptions(source.purchaseOptions);
    if (purchase && (pixelId === undefined || purchase.pixelId === pixelId)) result.purchaseOptions = purchase;
  }
  return Object.keys(result).length ? result : undefined;
}

export function publishedLandingMetaMatrix(owner: unknown, value: unknown): LandingMetaMatrix | undefined {
  if (owner !== WHATSAPP_LANDING_PILOT_OWNER) return;
  const published = record(value);
  const tracking = record(published.tracking);
  return normalizeLandingMetaMatrix(tracking.metaMatrix, Number(record(published.layout).template), String(tracking.pixelId ?? "").trim());
}

export function snapshotLandingMetaMatrix(row: { user_id?: unknown; landing_meta_matrix?: unknown }) {
  return row.user_id === WHATSAPP_LANDING_PILOT_OWNER
    ? normalizeLandingMetaMatrix(row.landing_meta_matrix) : undefined;
}

export function publicLandingMetaRules(value: LandingMetaMatrix | undefined) {
  if (!value?.purchaseOptions) return value;
  const { purchaseOptions: _purchaseOptions, ...rules } = value;
  return Object.keys(rules).length ? rules : undefined;
}

export function scopedLandingPurchaseOptions(row: { user_id?: unknown; landing_meta_matrix?: unknown }, pixelId: string) {
  if (row.user_id !== WHATSAPP_LANDING_PILOT_OWNER || !pixelId) return;
  const policy = normalizeLandingPurchaseOptions(record(row.landing_meta_matrix).purchaseOptions);
  return policy?.pixelId === pixelId ? policy : undefined;
}

export function landingMetaPurchaseRule(row: { user_id?: unknown; landing_meta_matrix?: unknown }, kind: "first" | "repeat") {
  return snapshotLandingMetaMatrix(row)?.[kind === "repeat" ? "repeat_purchase" : "first_purchase"];
}
