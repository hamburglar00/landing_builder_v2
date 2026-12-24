/** HTTP success alone is not a receipt for a Conversions API batch. */
export type MetaReceipt = {
  accepted: boolean;
  retryable: boolean;
  // A later claim can read corrected credentials. Never repeat immediately on this signal.
  accessRejected?: true;
  reason: "accepted" | "http_error" | "meta_error" | "invalid_json" | "unconfirmed_count";
};

/** A route without event_id cannot safely repeat an ambiguously accepted batch. */
export function requiresMetaReceiptReview(status: number, receipt: MetaReceipt, hasStableEventId: boolean): boolean {
  return !hasStableEventId && status >= 200 && status < 300 &&
    (receipt.reason === "invalid_json" || receipt.reason === "unconfirmed_count");
}

export function evaluateMetaReceipt(status: number, raw: string, expectedEvents = 1): MetaReceipt {
  const transientHttp = status === 408 || status === 429 || status >= 500;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { accepted: false, retryable: transientHttp || (status >= 200 && status < 300), reason: "invalid_json" };
  }
  const object = parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
    ? parsed as Record<string, unknown>
    : null;
  if (object && "error" in object) {
    const error = object.error;
    const transientMeta = error !== null && typeof error === "object" &&
      (error as Record<string, unknown>).is_transient === true;
    const rawCode = (error as {code?: unknown} | null)?.code;
    const code = typeof rawCode === "string" && /^\d{1,3}$/.test(rawCode) ? Number(rawCode) : rawCode;
    const accessRejected = (status === 400 || status === 401 || status === 403) &&
      (object.events_received === undefined || object.events_received === 0) &&
      typeof code === "number" && Number.isInteger(code) &&
      (code === 190 || code === 102 || code === 10 || (code >= 200 && code < 300));
    return { accepted: false, retryable: transientHttp || transientMeta, reason: "meta_error",
      ...(accessRejected ? { accessRejected: true as const } : {}) };
  }
  if (status < 200 || status >= 300) {
    return { accepted: false, retryable: transientHttp, reason: "http_error" };
  }
  if (!Number.isInteger(expectedEvents) || expectedEvents <= 0 ||
    object?.events_received !== expectedEvents) {
    // Unknown delivery: retain the original event ID/time when retrying.
    return { accepted: false, retryable: true, reason: "unconfirmed_count" };
  }
  return { accepted: true, retryable: false, reason: "accepted" };
}

// The applications own separate outboxes, credentials and claims. The HTTP
// budget, receipt semantics and web retry clock are shared across deployments.
export const META_CAPI_DELIVERY = {
  timeoutMs: 8_000,
  initialTries: 3,
  delayMs: 500,
  webLeaseMs: 90_000,
  webTtlSeconds: 86_400,
  webRetryMinutes: [1, 5, 25, 125],
  standardTtlSeconds: 7 * 86_400,
  purchaseAccessRetryMinutes: [15, 45, 180, 480, 720, 1440, 2880, 2880],
  leadRetries: 6,
  leadRetryMs: 5 * 60_000,
} as const;

// Only web journeys use this queue. WhatsApp conversation milestones have
// their own separate delivery policy, including their InitiateCheckout event.
function webJourney(name: string) {
  return name === "ViewContent" || name === "InitiateCheckout";
}

export function metaDeliveryLimit(name: string) {
  if (webJourney(name)) return 1 + META_CAPI_DELIVERY.webRetryMinutes.length;
  return name === "Purchase" ? 1 + META_CAPI_DELIVERY.purchaseAccessRetryMinutes.length : 1 + META_CAPI_DELIVERY.leadRetries;
}

function expiresMs(name: string, eventTime: number) {
  return (eventTime + (webJourney(name) ? META_CAPI_DELIVERY.webTtlSeconds : META_CAPI_DELIVERY.standardTtlSeconds)) * 1000;
}

export function metaDeliveryExpired(name: string, eventTime: number, now = Date.now()) {
  return !Number.isSafeInteger(eventTime) || eventTime <= 0 || now >= expiresMs(name, eventTime);
}

/** A null deadline means no further claim. The clock always starts at the original event. */
export function nextMetaDelivery(name: string, eventTime: number, claim: number, now = Date.now(), accessRejected = false) {
  if (!Number.isSafeInteger(claim) || claim < 1 || claim >= metaDeliveryLimit(name) ||
    metaDeliveryExpired(name, eventTime, now)) return null;
  const delay = name === "Purchase" && accessRejected ? META_CAPI_DELIVERY.purchaseAccessRetryMinutes[claim - 1] * 60_000
    : webJourney(name) ? META_CAPI_DELIVERY.webRetryMinutes[claim - 1] * 60_000
    : name === "Purchase" ? Math.min(60, 2 ** claim) * 60_000 : META_CAPI_DELIVERY.leadRetryMs;
  return new Date(Math.min(now + delay, expiresMs(name, eventTime))).toISOString();
}

type Delivery = {
  accepted: boolean;
  retryable: boolean;
  accessRejected?: true;
  reason: MetaReceipt["reason"] | "request_failed" | "expired";
  httpStatus: number | null;
  responseText: string | null;
};

/** One event with a stable Pixel/CAPI id. The first claim gets a short burst,
 * subsequent claims make one request each. Never rebuild the body between tries. */
export async function deliverMetaEvent(input: {
  url: string; token: string; body: string; name: string; eventTime: number; claim: number;
}): Promise<Delivery> {
  const failure = { accepted: false, httpStatus: null, responseText: null };
  const tries = input.claim === 1 ? META_CAPI_DELIVERY.initialTries : 1;
  let last: Delivery = { ...failure, retryable: true, reason: "request_failed" };
  for (let attempt = 0; attempt < tries && last.retryable; attempt++) {
    if (attempt) await new Promise(resolve => setTimeout(resolve, META_CAPI_DELIVERY.delayMs * attempt));
    if (!Number.isSafeInteger(input.claim) || input.claim < 1 || input.claim > metaDeliveryLimit(input.name) ||
      metaDeliveryExpired(input.name, input.eventTime)) {
      return { ...failure, retryable: false, reason: "expired" };
    }
    try {
      const response = await fetch(input.url, {
        method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(META_CAPI_DELIVERY.timeoutMs),
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + input.token },
        body: input.body,
      });
      // Evaluate the complete body before each product applies its storage/redaction rules.
      const responseText = await response.text();
      last = { ...evaluateMetaReceipt(response.status, responseText), httpStatus: response.status, responseText };
      if (input.name === "Purchase" && last.accessRejected) return { ...last, retryable: true };
    } catch {
      last = { ...failure, retryable: true, reason: "request_failed" };
    }
  }
  return last;
}
