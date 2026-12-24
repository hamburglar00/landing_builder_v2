import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hasAtrioPurchaseIdentity, type ConversionRow } from "./shared.ts";
import { resolveMetaActionSource } from "./meta_action_source.ts";
import { metaDeliveryExpired, metaDeliveryLimit, nextMetaDelivery } from "./meta_receipt.ts";

type Purchase = Pick<ConversionRow, "user_id" | "source_platform" | "purchase_payload_raw" |
  "atrio_id" | "purchase_atrio_id" | "atrio_players_id" | "purchase_atrio_players_id"> & {
  atrio_purchase_capi_claims?: number | null;
  repeat_anchor_due_at?: string | null;
};

// A WhatsApp purchase may inherit an Atrio contact. Only the payment
// envelope identifies the channel where the actual purchase happened.
export function isAtrioWebPurchase(row: Purchase) {
  if (!hasAtrioPurchaseIdentity(row) || resolveMetaActionSource(row, "Purchase") !== "chat") return false;
  const p = JSON.parse(row.purchase_payload_raw);
  return [p.emitter_platform, p.source_platform, p.emitter]
    .some(value => typeof value === "string" && value.trim().toLowerCase() === "atrio");
}

export function duePurchaseFilter(now = Date.now()) {
  // Applied by PostgREST before LIMIT. Neither clock can reopen the other.
  const iso = new Date(now).toISOString();
  return `and(or(atrio_purchase_capi_claims.is.null,atrio_purchase_capi_due_at.lte.${iso}),or(repeat_anchor_due_at.is.null,repeat_anchor_due_at.lte.${iso}))`;
}

/** Called only after building the complete request. The conditional PATCH
 * commits before HTTP. Its provisional deadline also recovers a dead worker. */
export async function claimAtrioPurchase(
  db: SupabaseClient, row: Purchase, id: string, eventId: string, eventTime: number, initial: boolean,
) {
  const previous = row.atrio_purchase_capi_claims ?? null;
  const attempt = (previous ?? 0) + 1;
  if (!eventId || (initial && previous !== null) || attempt > metaDeliveryLimit("Purchase") ||
    metaDeliveryExpired("Purchase", eventTime)) return null;
  const due = nextMetaDelivery("Purchase", eventTime, attempt);
  const update = (fields: Record<string, unknown>) => db.from("conversions").update(fields)
    .eq("id", id).eq("user_id", row.user_id).eq("estado", "purchase")
    .eq("purchase_event_id", eventId).eq("purchase_event_time", eventTime)
    .in("purchase_status_capi", ["", "error"]);
  const query = update({
    atrio_purchase_capi_claims: attempt,
    atrio_purchase_capi_due_at: due,
    repeat_anchor_due_at: null,
    // On the last claim a lost worker must remain visible as unconfirmed
    // without allowing a tenth dispatch.
    ...(!due ? { purchase_status_capi: "error" } : {}),
  });
  // Compare the exact snapshot. A competing worker may have deferred this
  // lookup after selection, without changing the HTTP attempt count.
  if (row.repeat_anchor_due_at == null) query.is("repeat_anchor_due_at", null);
  else query.eq("repeat_anchor_due_at", row.repeat_anchor_due_at).lte("repeat_anchor_due_at", new Date().toISOString());
  const { data, error } = await (previous === null ? query.is("atrio_purchase_capi_claims", null)
    : query.eq("atrio_purchase_capi_claims", previous).lte("atrio_purchase_capi_due_at", new Date().toISOString()))
    .select("id").maybeSingle();
  if (error) throw Error("Atrio Purchase reservation failed");
  if (data?.id !== id) return null;
  return {
    async finish(fields: Record<string, unknown>, retryable: boolean, accessRejected = false) {
      const { data, error } = await update({
        ...fields,
        atrio_purchase_capi_due_at: retryable || accessRejected
          ? nextMetaDelivery("Purchase", eventTime, attempt, Date.now(), accessRejected) : null,
      }).eq("atrio_purchase_capi_claims", attempt).select("id").maybeSingle();
      if (error || data?.id !== id) throw Error("Atrio Purchase acknowledgement failed");
    },
  };
}
