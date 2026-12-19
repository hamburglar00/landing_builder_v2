import { usesAtrioTemplate } from "./landing-template.ts";
import { normalizeLandingPurchaseOptions, type LandingPurchaseOptions } from "./landing-purchase-options.ts";
import { WHATSAPP_LANDING_PILOT_OWNER } from "./whatsapp-landing-pilot.ts";

// Atrio's milestones are fixed. Only store the validated Purchase policy.
export type LandingMetaMatrix = { purchaseOptions?: LandingPurchaseOptions };

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function normalizeLandingMetaMatrix(value: unknown, template: number, pixelId: string): LandingMetaMatrix | undefined {
  if (!usesAtrioTemplate(template)) return;
  const purchaseOptions = normalizeLandingPurchaseOptions(record(value).purchaseOptions);
  return purchaseOptions && purchaseOptions.pixelId === pixelId ? { purchaseOptions } : undefined;
}

export function publishedLandingMetaMatrix(owner: unknown, value: unknown): LandingMetaMatrix | undefined {
  if (owner !== WHATSAPP_LANDING_PILOT_OWNER) return;
  const published = record(value);
  const tracking = record(published.tracking);
  return normalizeLandingMetaMatrix(
    tracking.metaMatrix, Number(record(published.layout).template), String(tracking.pixelId ?? "").trim(),
  );
}

export function scopedLandingPurchaseOptions(row: { user_id?: unknown; landing_meta_matrix?: unknown }, pixelId: string) {
  if (row.user_id !== WHATSAPP_LANDING_PILOT_OWNER || !pixelId) return;
  const policy = normalizeLandingPurchaseOptions(record(row.landing_meta_matrix).purchaseOptions);
  return policy?.pixelId === pixelId ? policy : undefined;
}
