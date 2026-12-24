import { normalizeMetaFbc, normalizeMetaFbp } from "./metaCookies";

const visitor = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
export function metaVisitorId(value: unknown) {
  return typeof value === "string" && visitor.test(value) ? value : "";
}

// Optional marketing fields never invalidate an account request. Carry only
// the attribution fields needed by the journey, outside operational metadata.
export function metaVisit(value: unknown, prepared?: unknown) {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  // The gateway serializes a normalized StartRequest into its signed continuation.
  // Re-parse the bounded shape as a unit instead of filling gaps from another source.
  const prior = (prepared && typeof prepared === "object" ? prepared : {}) as Record<string, unknown>;
  const normalized = !("landing_attribution" in raw || "external_id" in raw);
  const item = normalized ? prior.provenance : raw.landing_attribution;
  const p = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
  const text = (field: unknown) => typeof field === "string" && field.length <= 80 ? field : "";
  return {
    externalId: metaVisitorId(normalized ? prior.externalId : raw.external_id),
    provenance: {
      version: p.version === 2 ? 2 : 0,
      landing_id: text(p.landing_id), workspace_currency: text(p.workspace_currency), pixel_id: text(p.pixel_id),
      captured_at: typeof p.captured_at === "number" ? p.captured_at : 0,
      entry_source: text(p.entry_source), fbc_source: text(p.fbc_source),
    },
  };
}

export function visitCookie(name: "fbc" | "fbp", raw: unknown) {
  if (typeof raw !== "string" || raw.length > 500) return "";
  return name === "fbc" ? normalizeMetaFbc(raw) : normalizeMetaFbp(raw);
}

export function scopedFbc(value: unknown, provenance: unknown, landingId: string, pixelId: string, currency: string, checkout: boolean) {
  const p = metaVisit({ landing_attribution: provenance }).provenance;
  const fbc = visitCookie("fbc", value);
  if (!fbc || p.version !== 2 || p.landing_id !== landingId || p.pixel_id !== pixelId ||
      p.workspace_currency !== currency || p.captured_at !== Number(fbc.split(".")[2])) return "";
  // A return visit may inherit a scoped click, but must not generate a new ad view.
  if (checkout && p.entry_source === "direct" && p.fbc_source === "persisted") return fbc;
  if (p.entry_source !== p.fbc_source || !["url", "referrer", "sdk_fresh"].includes(p.entry_source) ||
      p.captured_at < Date.now() - 30 * 60_000) return "";
  return fbc;
}
