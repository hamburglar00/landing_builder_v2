import { evaluateMetaReceipt, META_CAPI_DELIVERY } from "./meta_receipt.ts";

export const META_CAPI_FETCH_TIMEOUT_MS = META_CAPI_DELIVERY.timeoutMs;

/** Use the same HTTP and receipt handling for prepared CAPI payloads. */
export async function postMetaCapi(
  url: string,
  body: string,
  options: { send?: typeof fetch; accessToken?: string; timeoutMs?: number; redirect?: RequestRedirect } = {},
) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (options.accessToken) headers.set("Authorization", `Bearer ${options.accessToken}`);
  const controller = options.timeoutMs ? new AbortController() : undefined;
  const timeout = controller && setTimeout(() => controller.abort(), options.timeoutMs);
  try {
    const response = await (options.send ?? fetch)(url, {
      method: "POST", headers, body,
      ...(controller ? { signal: controller.signal } : {}),
      ...(options.redirect ? { redirect: options.redirect } : {}),
    });
    const responseText = await response.text();
    return { response, responseText, receipt: evaluateMetaReceipt(response.status, responseText) };
  } finally {
    clearTimeout(timeout);
  }
}
