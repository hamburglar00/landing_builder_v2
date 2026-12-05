export type PbadminTrackingContext = Readonly<{ administrationId: number; userId: number; name?: string }>;

// Parsed JSON cannot populate this map. Only the receiving server, a private
// purchase receipt or an authenticated replay may attest the commercial owner.
const verifiedOwners = new WeakMap<object, PbadminTrackingContext>();

function positiveId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function bindVerifiedPbadminContext(payload: Record<string, unknown>): void {
  const administrationId = payload.pbadmin_administration_id;
  const userId = payload.pbadmin_user_id;
  if (positiveId(administrationId) && positiveId(userId)) {
    const name = typeof payload.pbadmin_user_name === "string"
      ? payload.pbadmin_user_name.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 254)
      : "";
    verifiedOwners.set(payload, { administrationId, userId, ...(name ? { name } : {}) });
  }
}

export function verifiedPbadminContext(payload: object): PbadminTrackingContext | null {
  return verifiedOwners.get(payload) ?? null;
}

export async function verifyPbadminTrackingSignature(
  destination: string, rawBody: string, signature: string | null, secret: string | undefined,
): Promise<boolean> {
  if (!signature || !/^v1=[0-9a-f]{64}$/.test(signature) || !secret || secret.length < 32) return false;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const bytes = Uint8Array.from(signature.slice(3).match(/../g)!, pair => parseInt(pair, 16));
  return crypto.subtle.verify("HMAC", key, bytes, encoder.encode(`pbadmin-tracking-v1\n${destination}\n${rawBody}`));
}

// This header is meaningful only on a deferred request authenticated with
// the service key and addressed to the same Builder profile as the inbox row.
export const pbadminReplayTenantHeader = "x-pbadmin-verified-replay-tenant";
