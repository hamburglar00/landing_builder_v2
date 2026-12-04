/** Only receipt fields used to diagnose a delivery. Meta can echo submitted data in error messages. */
export function metaJourneyReceipt(body: unknown) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { outcome: "invalid_response" };
  const reply = body as Record<string, unknown>;
  const error = reply.error && typeof reply.error === "object"
    ? reply.error as Record<string, unknown> : null;
  const trace = reply.fbtrace_id ?? error?.fbtrace_id;
  return {
    ...(typeof reply.events_received === "number" ? { events_received: reply.events_received } : {}),
    ...(typeof trace === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(trace) ? { fbtrace_id: trace } : {}),
    ...(error ? { error: {
      ...(typeof error.code === "number" ? { code: error.code } : {}),
      ...(typeof error.error_subcode === "number" ? { error_subcode: error.error_subcode } : {}),
      ...(typeof error.is_transient === "boolean" ? { is_transient: error.is_transient } : {}),
    } } : {}),
  };
}
