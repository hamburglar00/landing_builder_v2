import { after } from "next/server";
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { encryptionKey, json, type PreparationClaims, type PreparationEnvironment } from "./preparation-issue.server";

type Claim = { state: "claimed" | "pending" | "delivered" | "expired" | "unavailable" } |
  { state: "ready"; sealed: string };
type Job = { key: string; worker: string; expires: string; early: boolean };

export type EarlyAccountStore = {
  claim(job: Job): Promise<Claim>;
  renew(job: Job): Promise<boolean>;
  finish(job: Job, sealed: string | null, delivered: boolean): Promise<boolean>;
};

// Renew well before the 12-second database lease, leaving room for the RPC.
const RENEW_INTERVAL_MS = 4000;

function databaseStore(env: PreparationEnvironment): EarlyAccountStore | null {
  const url = env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY || env.SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  return {
    async claim(job) {
      const { data, error } = await db.rpc("claim_template9_early_account", {
        p_key: job.key, p_worker: job.worker, p_expires: job.expires, p_early: job.early,
      }).abortSignal(AbortSignal.timeout(3500));
      if (error?.code === "42883" || error?.code === "PGRST202") return { state: "unavailable" };
      if (error) throw error;
      if (data?.state === "ready" && typeof data.sealed === "string") return { state: "ready", sealed: data.sealed };
      if (data?.state === "claimed" || data?.state === "pending" || data?.state === "delivered" || data?.state === "expired")
        return { state: data.state };
      throw new Error("Invalid early account claim");
    },
    async renew(job) {
      const { data, error } = await db.rpc("renew_template9_early_account", {
        p_key: job.key, p_worker: job.worker,
      }).abortSignal(AbortSignal.timeout(3500));
      if (error) throw error;
      return data === true;
    },
    async finish(job, sealed, delivered) {
      const { data, error } = await db.rpc("finish_template9_early_account", {
        p_key: job.key, p_worker: job.worker, p_sealed: sealed, p_delivered: delivered,
      }).abortSignal(AbortSignal.timeout(3500));
      if (error) throw error;
      return data === true;
    },
  };
}

/** The same claim kept in Atrio's database, in the region where these functions run: every
 * check costs a local round trip instead of one to Builder's own database. Chosen with
 * TEMPLATE9_EARLY_ACCOUNT_STORE=atrio; anything else keeps Builder's database. */
function atrioStore(env: PreparationEnvironment, fetcher: typeof fetch = fetch): EarlyAccountStore | null {
  const origin = env.INTERNAL_CHAT_ORIGIN, secret = env.INTERNAL_CHAT_PLAYER_RESOLVE_KEY;
  if (!origin || !URL.canParse(origin) || !secret) return null;
  const url = new URL("/api/gateway/early-account-jobs", origin);
  const call = async (body: Record<string, unknown>) => {
    const response = await fetcher(url, {
      method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(3500),
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    // Atrio without this route yet: behave as a database without the functions.
    if (response.status === 404) { void response.body?.cancel().catch(() => undefined); return null; }
    if (!response.ok) { void response.body?.cancel().catch(() => undefined); throw new Error("Early account store unavailable"); }
    return await response.json() as Record<string, unknown>;
  };
  return {
    async claim(job) {
      const data = await call({ op: "claim", key: job.key, worker: job.worker, expires: job.expires, early: job.early });
      if (!data) return { state: "unavailable" };
      if (data.state === "ready" && typeof data.sealed === "string") return { state: "ready", sealed: data.sealed };
      if (data.state === "claimed" || data.state === "pending" || data.state === "delivered" || data.state === "expired")
        return { state: data.state };
      throw new Error("Invalid early account claim");
    },
    async renew(job) { return (await call({ op: "renew", key: job.key, worker: job.worker }))?.ok === true; },
    async finish(job, sealed, delivered) {
      return (await call({ op: "finish", key: job.key, worker: job.worker, sealed, delivered }))?.ok === true;
    },
  };
}

export function earlyAccountStore(env: PreparationEnvironment, fetcher?: typeof fetch): EarlyAccountStore | null {
  return env.TEMPLATE9_EARLY_ACCOUNT_STORE === "atrio" ? atrioStore(env, fetcher) : databaseStore(env);
}

function jobKey(claims: PreparationClaims, key: Buffer) {
  const p = claims.payload;
  return createHmac("sha256", key).update("template9:early-account-job\n").update(JSON.stringify([
    claims.early_account_attempt, claims.identity.deviceId, p.landing_id, p.landing_slug,
    p.atrio_client_id, p.advisor_id, p.advisor_slug, p.promo_code, p.name, p.phone,
    p.attribution?.target_provider, p.attribution?.skin_code,
  ])).digest("hex");
}

const privateHeaders = ["server-timing", "x-entry-provision-timing", "retry-after"] as const;

async function seal(response: Response, job: Job, key: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(job.key));
  const headers = Object.fromEntries(privateHeaders.flatMap(name => {
    const value = response.headers.get(name);
    return value ? [[name, value]] : [];
  }));
  const retryAfter = headers["retry-after"];
  const retryAt = response.status === 429 && /^\d{1,4}$/.test(retryAfter ?? "")
    ? Date.now() + Number(retryAfter) * 1000 : undefined;
  const data = JSON.stringify({ body: await response.json(), status: response.status, headers, retryAt });
  return Buffer.concat([iv, cipher.update(data), cipher.final(), cipher.getAuthTag()]).toString("base64url");
}

function unseal(data: string, job: Job, key: Buffer) {
  const bytes = Buffer.from(data, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12)).setAAD(Buffer.from(job.key));
  decipher.setAuthTag(bytes.subarray(-16));
  const { body, status, headers, retryAt } = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString("utf8"));
  if (status === 429) {
    const remaining = Math.min(Number(headers["retry-after"]), Math.ceil((retryAt - Date.now()) / 1000));
    if (!Number.isSafeInteger(remaining) || remaining <= 0) return null;
    headers["retry-after"] = String(remaining);
  }
  const response = json(body, status);
  for (const name of privateHeaders) if (typeof headers[name] === "string") response.headers.set(name, headers[name]);
  return response;
}

// Each check is already a round trip to the database: a long pause only adds to the wait.
const POLL_INTERVAL_MS = 50;

function settleAfterResponse(task: Promise<void>) {
  try { after(() => task); } catch { void task; }
}

/** The issuer and the gateway can race. The same durable claim owns the work,
 * and a short-lived encrypted response is delivered only once to the gateway. */
export async function runEarlyAccount(
  claims: PreparationClaims, env: PreparationEnvironment, early: boolean,
  prepare: () => Promise<Response>, deliver: (saved: Response) => Promise<Response>,
  signal: AbortSignal, store = earlyAccountStore(env), settle: (task: Promise<void>) => void = settleAfterResponse,
): Promise<Response> {
  const accepted = () => json({}, 202);
  if (!store) return early ? accepted() : prepare();
  const key = encryptionKey(env);
  const job = { key: jobKey(claims, key), worker: randomUUID(), expires: new Date(claims.expires_at * 1000).toISOString(), early };
  const deadline = performance.now() + 34_000;

  do {
    const claim = await store.claim(job);
    if (claim.state === "delivered" || claim.state === "unavailable" || claim.state === "expired")
      return early ? accepted() : prepare();
    if (claim.state === "claimed" || claim.state === "ready") {
      let renewal: Promise<boolean> | undefined;
      const heartbeat = setInterval(() => {
        renewal ??= store.renew(job).catch(() => false).finally(() => { renewal = undefined; });
      }, RENEW_INTERVAL_MS);
      let sealed: string | null = null;
      let delivered = false;
      let finished = false;
      try {
        const saved = claim.state === "ready" ? unseal(claim.sealed, job, key) : null;
        if (saved) {
          const response = await deliver(saved);
          // The gateway already holds the account. Recording the delivery is one more round trip
          // to the database, so it is settled after the answer. If that write is lost, the saved
          // account stays claimable by this same preparation until it expires.
          finished = true;
          settle(store.finish(job, null, true).then(() => undefined, () => undefined));
          return response;
        }
        // An expired rate limit goes through the live guard under the same claim.
        const response = await prepare();
        if (early && (response.ok || response.status === 429)) sealed = await seal(response, job, key);
        delivered = !early && (response.ok || claim.state === "ready");
        return early ? accepted() : response;
      } finally {
        clearInterval(heartbeat);
        // A failed gateway handoff releases the claim and keeps the saved
        // account, so a retry can still show the original credentials.
        if (!finished) {
          await store.finish(job, sealed, delivered).catch(() => undefined);
        }
      }
    }
    if (early) return accepted();
    await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS));
  } while (!signal.aborted && performance.now() < deadline);

  const response = json({ error: "preparation_pending", retryable: true }, 503);
  response.headers.set("Retry-After", "1");
  return response;
}
