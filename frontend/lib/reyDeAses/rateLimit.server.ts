import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { createClient } from "@supabase/supabase-js";

function serviceKey(): string {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SERVICE_ROLE_KEY;
  if (!key) throw new Error("rate limit service unavailable");
  return key;
}

function clientIp(request: Request): string {
  for (const header of ["x-vercel-forwarded-for", "cf-connecting-ip", "x-real-ip", "x-forwarded-for"]) {
    const value = request.headers.get(header);
    if (!value) continue;
    const first = value.split(",")[0]?.trim() || "";
    if (isIP(first)) return first;
  }
  return "unknown";
}

function bucketKey(value: string): string {
  const secret = process.env.TEMPLATE7_RATE_LIMIT_HMAC_KEY || serviceKey();
  return createHmac("sha256", secret).update(value).digest("hex");
}

export type Template7StartRateLimitKeys = {
  global: string;
  start: string;
  unbound: string | null;
};

/** Same durable namespaces as allowTemplate7Warm, derived only on the server. */
export function template7WarmRateLimitKeys(request: Request, deviceId: string) {
  return {
    ip: bucketKey(`warm-ip:${clientIp(request)}`),
    device: bucketKey(`warm-device:${deviceId}`),
  };
}

/** Builds opaque keys once so the consolidated database function can consume
 * every Template 7 start limit inside the same transaction. */
export function template7StartRateLimitKeys(
  request: Request,
  landingId: string,
  deviceId: string,
  needsCookie: boolean,
): Template7StartRateLimitKeys {
  const ip = clientIp(request);
  return {
    global: bucketKey(`global-ip:${ip}`),
    start: bucketKey(`start:${landingId}:${deviceId}`),
    unbound: needsCookie ? bucketKey(`unbound-start:${landingId}:${ip}`) : null,
  };
}

async function consumeLimit(functionName: string, args: Record<string, string | number>): Promise<boolean> {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) throw new Error("rate limit database unavailable");
  const db = createClient(url, serviceKey(), { auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await db.rpc(functionName, args);
  if (error || typeof data !== "boolean") throw new Error("rate limit database unavailable");
  return data;
}

function consume(value: string, maxHits: number, windowSeconds: number) {
  return consumeLimit("consume_template7_rate_limit", {
    p_bucket_key: bucketKey(value), p_max_hits: maxHits, p_window_seconds: windowSeconds,
  });
}

export async function allowBootstrap(request: Request): Promise<boolean> {
  const ip = clientIp(request);
  const results = await Promise.all([
    consume(`global-ip:${ip}`, 120, 60),
    consume(`bootstrap-ip:${ip}`, 40, 60),
  ]);
  return results.every(Boolean);
}

export async function allowTemplate7Warm(request: Request, deviceId: string): Promise<boolean> {
  const results = await Promise.all([
    consume(`warm-ip:${clientIp(request)}`, 60, 60),
    consume(`warm-device:${deviceId}`, 6, 60),
  ]);
  return results.every(Boolean);
}

export async function allowTemplate7Start(request: Request, landingId: string, deviceId: string, needsCookie: boolean): Promise<boolean> {
  const ip = clientIp(request);
  // API2 serializes the durable account intent. Allow a small recovery burst,
  // retaining per-IP and per-device abuse limits.
  const results = await Promise.all([
    consume(`global-ip:${ip}`, 120, 60),
    ...(needsCookie ? [consume(`unbound-start:${landingId}:${ip}`, 4, 10)] : []),
    consume(`start:${landingId}:${deviceId}`, 4, 10),
  ]);
  return results.every(Boolean);
}

export async function allowMktLandingCreate(request: Request, agencyId: number, attemptId: string): Promise<boolean> {
  const results = await Promise.all([
    consume("t11-create-ip:" + clientIp(request), 18, 60),
    consume("t11-create-attempt:" + attemptId, 4, 10),
  ]);
  if (!results.every(Boolean)) return false;
  return consumeLimit("consume_t11_agency_slot", {
    p_agency_key: bucketKey("t11-create-agency:" + agencyId),
    p_attempt_key: bucketKey("t11-agency-attempt:" + agencyId + ":" + attemptId),
  });
}

export function allowMktLandingMilestone(attemptId: string) {
  return consume("t11-milestone:" + attemptId, 12, 60);
}
