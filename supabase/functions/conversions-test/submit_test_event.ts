import { evaluateMetaReceipt } from "../conversions/meta_receipt.ts";
import type { MetaRequest } from "../conversions/shared.ts";

// Only the outbound request needs the token and customer data. Meta and
// transport errors can echo them, so return only fields controlled here.
export async function submitTestEvent(
  request: MetaRequest,
  send: (url: string, init: RequestInit) => Promise<Response> = fetch,
) {
  let status = 0;
  try {
    const response = await send(request.apiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request.body),
    });
    status = response.status;
    const receipt = evaluateMetaReceipt(status, await response.text());
    return { status, ok: receipt.accepted, receipt, error: receipt.accepted ? null : receipt.reason };
  } catch {
    return { status, ok: false, receipt: null, error: "transport_error" };
  }
}
