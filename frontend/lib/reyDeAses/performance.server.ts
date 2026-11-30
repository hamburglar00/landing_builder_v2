import { entryLogTrace } from "../landing/entryFunnel.server";

export type Template7StageTimings = Partial<Record<"context" | "identity" | "link" | "handoff" | "finalize" | "total", number>>;

export function template7ServerTiming(accountMs: number, created: boolean, stages: Template7StageTimings, providerTimings?: string): string {
  const parts = [`t7-account;dur=${Math.max(0, Math.round(accountMs))};desc="${created ? "created" : "recovered"}"`];
  for (const key of ["context", "identity", "link", "handoff", "finalize", "total"] as const) {
    const value = stages[key];
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) parts.push(`t7-${key};dur=${Math.round(value)}`);
  }
  const provider = safeProvisionTiming(providerTimings);
  if (provider) parts.push(provider);
  return parts.join(", ");
}

export async function timedServerStage<T>(
  flow: string,
  stage: string,
  task: () => Promise<T>,
  recordDuration?: (durationMs: number) => void,
  trace?: unknown,
): Promise<T> {
  const startedAt = performance.now();
  try {
    const result = await task();
    console.info(JSON.stringify({
      ...entryLogTrace(trace),
      source: "landing_builder.performance",
      flow,
      stage,
      duration_ms: Math.round(performance.now() - startedAt),
      result: "ok",
    }));
    return result;
  } catch (error) {
    console.info(JSON.stringify({
      ...entryLogTrace(trace),
      source: "landing_builder.performance",
      flow,
      stage,
      duration_ms: Math.round(performance.now() - startedAt),
      result: "failure",
    }));
    throw error;
  } finally {
    recordDuration?.(Math.round(performance.now() - startedAt));
  }
}

export function logServerFlowTotal(flow: string, startedAt: number, trace?: unknown): void {
  console.info(JSON.stringify({
    ...entryLogTrace(trace),
    source: "landing_builder.performance",
    flow,
    stage: "total",
    duration_ms: Math.round(performance.now() - startedAt),
  }));
}

// API2 emits tenths of a millisecond. Normalize before passing through integer-only collectors.
export function safeProvisionTiming(header?: string | null): string {
  if (!header || header.length > 1024) return "";
  const timings = new Map<string, number>();
  for (const part of header.split(",")) {
    const match = /^atrio_(database_lookup|provider_create|provider_verify|local_finalize|manager_lookup|provider_configuration|manager_authentication|player_create);dur=(\d{1,8}(?:\.\d{1,3})?)$/.exec(part.trim());
    if (!match || timings.has(match[1])) continue;
    const ms = Number(match[2]);
    if (ms <= 86400000) timings.set(match[1], Math.round(ms));
  }
  return Array.from(timings, ([name, ms]) => "atrio_" + name + ";dur=" + ms).join(", ");
}

/** Both clocks measure durations. The remainder also includes queuing and middleware. */
export function provisionRequestDiagnostics(headers: Headers, elapsed: number) {
  const header = headers.get("server-timing") ?? "";
  const total = header.length <= 1024 && header.match(/(?:^|,\s*)atrio_total;dur=(\d{1,8})(?:\s*,|$)/);
  const measured = total ? Number(total[1]) : null;
  const roundTrip = Math.round(elapsed);
  const region = headers.get("x-provision-region") ?? "";
  return {
    api2_region: /^[a-z]{2}(?:-[a-z0-9]+){1,3}-[0-9]+$/.test(region) ? region : null,
    round_trip_to_headers_ms: roundTrip,
    api2_total_ms: measured,
    outside_api2_handler_ms: measured !== null && roundTrip >= measured ? roundTrip - measured : null,
  };
}

// Older gateways validate the entire Server-Timing header against the original phase list.
export function separatePreparationTiming(headers: Headers): void {
  const timing = headers.get("server-timing");
  if (!timing) return;
  const parts = timing.split(",").map(part => part.trim());
  const details = parts.filter(part => /^atrio_(?:manager_lookup|provider_configuration|manager_authentication|player_create);dur=\d{1,8}$/.test(part));
  if (!details.length) return;
  const established = parts.filter(part => !details.includes(part));
  if (established.length) headers.set("Server-Timing", established.join(", "));
  else headers.delete("Server-Timing");
  headers.set("X-Entry-Provision-Timing", details.join(", "));
}
