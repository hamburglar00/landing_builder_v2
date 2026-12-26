import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { evaluateMetaReceipt, META_CAPI_DELIVERY } from "../conversions/meta_receipt.ts";
import {
  buildFakeConversionRow,
  buildMetaRequest,
  type ConversionsConfig,
  generateEventId,
  type MetaRequest,
  normalizeCurrencyCode,
} from "../conversions/shared.ts";
import { workspaceCapiEnabled } from "../conversions/workspace_capi.ts";

type Send = (url: string, init: RequestInit) => Promise<Response>;

// The caller has already verified the session. Only the pixel configuration
// belongs to that account. Test Events can still affect ads measurement.
export async function handleTestEvent(req: Request, db: SupabaseClient, userId: string, send: Send = fetch) {
  let input: { event?: unknown; test_event_code?: unknown } | null;
  try {
    input = await req.json();
  } catch {
    return { status: 400, body: { error: "Invalid JSON body" } };
  }
  const event = input?.event;
  if (event !== "Contact" && event !== "Lead" && event !== "Purchase") {
    return { status: 400, body: { error: "Invalid event type" } };
  }
  const code = typeof input?.test_event_code === "string" ? input.test_event_code.trim() : "";
  if (!code) return { status: 400, body: { error: "test_event_code is required" } };

  const { data, error } = await db.from("conversions_config").select("*").eq("user_id", userId).maybeSingle();
  const config = data as ConversionsConfig | null;
  if (error || !config?.meta_access_token || !/^v\d+\.\d+$/.test(config.meta_api_version) || !/^\d+$/.test(config.pixel_id)) {
    return { status: 400, body: { error: "No hay configuracion valida de Meta CAPI (conversions_config)" } };
  }
  const currency = normalizeCurrencyCode(config.meta_currency);
  if (!workspaceCapiEnabled(config, currency)) {
    return { status: 409, body: { error: "El envío CAPI está desactivado para este workspace.", error_code: "workspace_capi_disabled" } };
  }

  const id = generateEventId();
  const row = {
    ...buildFakeConversionRow(event),
    email: `capi-${id}@example.invalid`,
    external_id: `capi-test-${id}`,
    phone: "", fn: "", ln: "", client_ip: "", fbp: "", fbc: "",
    currency, valor: 0,
  };
  const customData = event === "Purchase" ? { currency, value: 0, purchase_type: "first" } : undefined;
  const request = await buildMetaRequest(
    { ...config, meta_access_token: "", send_geo_capi: false },
    row, event, id, Math.floor(Date.now() / 1000), customData, code,
  );
  const result = await submitTestEvent(request, config.meta_access_token, send);
  return { status: result.ok ? 200 : 500, body: { event, sampleRowSource: "fake", ...result } };
}

// Keep the token out of the URL and never echo provider or transport errors.
export async function submitTestEvent(
  request: MetaRequest,
  token: string,
  send: Send = fetch,
) {
  let status = 0;
  try {
    const response = await send(request.apiUrl.split("?")[0], {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(META_CAPI_DELIVERY.timeoutMs),
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify(request.body),
    });
    status = response.status;
    const receipt = evaluateMetaReceipt(status, await response.text());
    return { status, ok: receipt.accepted, receipt, error: receipt.accepted ? null : receipt.reason };
  } catch {
    return { status, ok: false, receipt: null, error: "transport_error" };
  }
}
