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
  const data = JSON.stringify({ body: await response.json(), status: response.status, headers });
  return Buffer.concat([iv, cipher.update(data), cipher.final(), cipher.getAuthTag()]).toString("base64url");
}

function unseal(data: string, job: Job, key: Buffer) {
  const bytes = Buffer.from(data, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12)).setAAD(Buffer.from(job.key));
  decipher.setAuthTag(bytes.subarray(-16));
  const { body, status, headers } = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString("utf8"));
  const response = json(body, status);
  for (const name of privateHeaders) if (typeof headers[name] === "string") response.headers.set(name, headers[name]);
  return response;
}

/** The issuer and the gateway can race. The same durable claim owns the work,
 * and a short-lived encrypted response is delivered only once to the gateway. */
export async function runEarlyAccount(
  claims: PreparationClaims, env: PreparationEnvironment, early: boolean,
  prepare: () => Promise<Response>, deliver: (saved: Response) => Promise<Response>,
  signal: AbortSignal, store = databaseStore(env),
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
      try {
        if (claim.state === "ready") {
          const saved = unseal(claim.sealed, job, key);
          const response = saved.ok ? await deliver(saved) : saved;
          if (!(await store.finish(job, null, true))) throw new Error("Early account lease lost");
          delivered = true;
          return response;
        }
        const response = await prepare();
        if (early && response.status !== 400) sealed = await seal(response, job, key);
        if (!early && response.ok) delivered = true;
        return early ? accepted() : response;
      } finally {
        clearInterval(heartbeat);
        // A failed gateway handoff releases the claim and keeps the saved
        // account, so a retry can still show the original credentials.
        if (claim.state === "claimed" || !delivered) {
          await store.finish(job, sealed, delivered).catch(() => undefined);
        }
      }
    }
    if (early) return accepted();
    await new Promise(resolve => setTimeout(resolve, 200));
  } while (!signal.aborted && performance.now() < deadline);

  const response = json({ error: "preparation_pending", retryable: true }, 503);
  response.headers.set("Retry-After", "1");
  return response;
}
