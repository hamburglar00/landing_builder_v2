import type { ConversionRow } from "./conversionsDb";

type TraceJson = null | string | number | boolean | TraceJson[] | { [key: string]: TraceJson };

export interface MetaCapiTrace {
  event_id: string;
  event_name: "ViewContent" | "Lead" | "CompleteRegistration" | "InitiateCheckout" | null;
  event_time: number;
  source_milestone: string | null;
  delivery_status: "sent" | "pending" | "failed" | "skipped";
  http_status: number | null;
  events_received: number | null;
  input_payload: TraceJson;
  request_payload: TraceJson;
  response_payload: TraceJson;
}

export function capiTraceReason(trace: MetaCapiTrace) {
  const outcome = trace.response_payload;
  return outcome && typeof outcome === "object" && !Array.isArray(outcome) && typeof outcome.reason === "string"
    ? outcome.reason
    : undefined;
}

export interface ConversionCapiEvidence {
  conversion_id: string;
  capi_traces: MetaCapiTrace[];
  mkt_username_requested_at: string | null;
  mkt_username_sent_at: string | null;
}

/** Keep the original row order, including rebuys. Only the visible table reads these payloads. */
export async function attachConversionCapiTraces(
  rows: ConversionRow[],
  read: (ids: string[]) => Promise<ConversionCapiEvidence[]>,
): Promise<ConversionRow[]> {
  const ids = [...new Set(rows.map(row => row.id))];
  const evidence = new Map<string, ConversionCapiEvidence>();
  const batchSize = 100;
  const parallelBatches = 3;
  for (let offset = 0; offset < ids.length; offset += batchSize * parallelBatches) {
    const pending = [];
    for (let index = offset; index < Math.min(ids.length, offset + batchSize * parallelBatches); index += batchSize) {
      pending.push(read(ids.slice(index, index + batchSize)));
    }
    const batches = await Promise.allSettled(pending);
    for (const result of batches) {
      if (result.status === "fulfilled") {
        for (const item of result.value) evidence.set(item.conversion_id, item);
      }
    }
    if (batches.some(result => result.status === "rejected")) {
      // During a rolling deploy an older database may not yet have the RPC.
      // Undefined means the evidence was unavailable; [] means the read succeeded.
      console.warn("[conversions] CAPI evidence partially unavailable");
      if (batches.every(result => result.status === "rejected")) break;
    }
  }
  return rows.map(row => {
    const result = evidence.get(row.id);
    return result ? {
      ...row, capi_traces: result.capi_traces, mkt_username_requested_at: result.mkt_username_requested_at,
      mkt_username_sent_at: result.mkt_username_sent_at,
    } : row;
  });
}
