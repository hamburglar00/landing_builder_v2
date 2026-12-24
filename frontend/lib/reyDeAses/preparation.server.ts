import { readEarlyWallet } from "./integrations.server";
import { entryLogTrace, entryRequestTrace } from "../landing/entryFunnel.server";
import { entryFunnelGatewayOrigins } from "../landing/entryFunnel.origins.server";
import { createCipheriv, createDecipheriv, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { isMultiSkinCode } from "../multi-skin-catalog";
import { validateEntryFunnelContext, type EntryFunnelContext } from "../landing/entryFunnel";
import { CLIENT_ID_COOKIE_NAME, isDeviceId } from "./clientIdentity.server";
import { finalizeTemplate7PreparedStart, handleTemplate7AccountWithIdentity, handleTemplate7StartWithIdentity, productionDependencies, type StartDependencies, type Template7PreparedStart } from "./start.server";
import { decryptClaims, EARLY_ACCOUNT_HEADER, earlyAccountProof, encryptionKey, gatewayOrigin, json, readJson, requireSecret, TOKEN_TTL_SECONDS, MAX_TOKEN_LENGTH, type PreparationEnvironment } from "./preparation-issue.server";
import { runEarlyAccount, type EarlyAccountStore } from "./early-account.server";
import { separatePreparationTiming } from "./performance.server";
import { canonicalStartHandoffUrl } from "./handoff-url";
export { handleTemplate7Prepare } from "./preparation-issue.server";

const CONTINUATION_VERSION = "c1";
const CONTINUATION_AAD = "landing-builder:template7-account-continuation:v1";

type ContinuationClaims = {
  version: 1;
  issued_at: number;
  expires_at: number;
  prepared: Template7PreparedStart;
};

function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function isPreparedStart(value: unknown, env: PreparationEnvironment): value is Template7PreparedStart {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prepared = value as Template7PreparedStart;
  if (!["rey_de_ases", "multi_skin", "ases_del_norte", "ganamos_net"].includes(prepared.provider) ||
      !prepared.advisor || !isUuid(prepared.advisor.atrioClientId) || !isUuid(prepared.advisor.advisorId) ||
      typeof prepared.advisor.advisorSlug !== "string" || !/^[a-z0-9][a-z0-9_-]{0,80}$/i.test(prepared.advisor.advisorSlug) ||
      !isUuid(prepared.deviceId) || !prepared.player || !isUuid(prepared.player.player_id) ||
      !isUuid(prepared.player.device_id) || prepared.player.device_id !== prepared.deviceId ||
      !isUuid(prepared.player.player_provider_account_id) || prepared.player.target_provider !== prepared.provider ||
      typeof prepared.player.created !== "boolean" || typeof prepared.player.provider_account_created !== "boolean" ||
      !prepared.account || prepared.account.platform !== prepared.provider ||
      typeof prepared.account.username !== "string" || !prepared.account.username || prepared.account.username.length > 256 ||
      typeof prepared.account.password !== "string" || prepared.account.password.length > 1024 ||
      typeof prepared.account.created !== "boolean" || Reflect.get(prepared, "testing") === true ||
      typeof prepared.promoCode !== "string" || !prepared.promoCode || prepared.promoCode.length > 128 ||
      (prepared.provider === "multi_skin" ? !isMultiSkinCode(prepared.skinCode) : prepared.skinCode !== null) ||
      !prepared.account.password || Reflect.get(prepared.account, "testingBypass") === true) {
    return false;
  }
  if (!prepared.completedHandoff) return true;
  try {
    const expected = gatewayOrigin({
      landing_id: "00000000-0000-4000-8000-000000000000",
      landing_slug: "continuation",
      name: "continuation",
      atrio_client_id: prepared.advisor.atrioClientId,
      advisor_id: prepared.advisor.advisorId,
      advisor_slug: prepared.advisor.advisorSlug,
      promo_code: prepared.promoCode,
      attribution: {
        target_provider: prepared.provider,
        ...(prepared.skinCode ? { skin_code: prepared.skinCode } : {}),
      },
    }, env);
    canonicalStartHandoffUrl(prepared.completedHandoff.handoff_url, expected);
    return typeof prepared.completedHandoff.binding_created === "boolean" &&
      typeof prepared.completedHandoff.expires_at === "string";
  } catch {
    return false;
  }
}

function encryptContinuation(
  prepared: Template7PreparedStart,
  env: PreparationEnvironment,
  now: number,
): string {
  const issuedAt = Math.floor(now / 1000);
  const claims: ContinuationClaims = {
    version: 1,
    issued_at: issuedAt,
    expires_at: issuedAt + TOKEN_TTL_SECONDS,
    prepared,
  };
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(env), iv);
  cipher.setAAD(Buffer.from(CONTINUATION_AAD));
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(claims), "utf8"),
    cipher.final(),
  ]);
  return [CONTINUATION_VERSION, iv.toString("base64url"), ciphertext.toString("base64url"), cipher.getAuthTag().toString("base64url")].join(".");
}

function decryptContinuation(
  token: string,
  env: PreparationEnvironment,
  now: number,
): ContinuationClaims {
  if (!token || token.length > MAX_TOKEN_LENGTH) throw new Error("invalid token");
  const [version, encodedIv, encodedCiphertext, encodedTag, extra] = token.split(".");
  if (version !== CONTINUATION_VERSION || !encodedIv || !encodedCiphertext || !encodedTag || extra !== undefined) {
    throw new Error("invalid token");
  }
  const iv = Buffer.from(encodedIv, "base64url");
  const ciphertext = Buffer.from(encodedCiphertext, "base64url");
  const tag = Buffer.from(encodedTag, "base64url");
  if (iv.length !== 12 || tag.length !== 16 || !ciphertext.length) throw new Error("invalid token");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(env), iv);
  decipher.setAAD(Buffer.from(CONTINUATION_AAD));
  decipher.setAuthTag(tag);
  const claims = JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8")) as ContinuationClaims;
  const nowSeconds = Math.floor(now / 1000);
  if (claims.version !== 1 || !Number.isInteger(claims.issued_at) || !Number.isInteger(claims.expires_at) ||
      claims.issued_at > nowSeconds + 60 || claims.expires_at <= nowSeconds ||
      claims.expires_at - claims.issued_at !== TOKEN_TTL_SECONDS || !isPreparedStart(claims.prepared, env)) {
    throw new Error("invalid token");
  }
  // Origin and signed identity were verified above; extra query data is never
  // replayed as part of the access URL when resuming this account.
  const completed = claims.prepared.completedHandoff;
  if (completed) completed.handoff_url = canonicalStartHandoffUrl(completed.handoff_url, new URL(completed.handoff_url).origin);
  return claims;
}

const fallbackStartOrigin = "https://template7.internal";

function startSource(claims: ReturnType<typeof decryptClaims>) {
  const startOrigin = claims.gateway_landing_origin ?? claims.landing_origin ?? fallbackStartOrigin;
  const headers = new Headers({ "Content-Type": "application/json", Origin: startOrigin });
  if (claims.gateway_landing_origin) {
    headers.set("X-Builder-Verified-Landing-Source", startOrigin + "/l/" + claims.payload.landing_slug);
  }
  return { startOrigin, headers };
}

function sameSecret(supplied: string, expected: string): boolean {
  const left = Buffer.from(supplied);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function handleTemplate7PreparationComplete(
  request: Request,
  env: PreparationEnvironment = process.env,
  deps: StartDependencies = productionDependencies(),
  now = Date.now(),
): Promise<Response> {
  if (request.method !== "POST" || !/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "")) {
    return json({ error: "invalid_request" }, 400);
  }
  try {
    const expected = requireSecret("TEMPLATE7_PREPARATION_API_KEY", env);
    const authorization = request.headers.get("authorization") || "";
    if (!authorization.startsWith("Bearer ") || !sameSecret(authorization.slice(7), expected)) {
      return json({ error: "unauthorized" }, 401);
    }
    const data = await readJson(request, MAX_TOKEN_LENGTH + 128) as { token?: unknown };
    if (!data || typeof data !== "object" || typeof data.token !== "string") return json({ error: "invalid_request" }, 400);
    const claims = decryptClaims(data.token, env, now);
    const { startOrigin, headers } = startSource(claims);
    for (const [field, value] of Object.entries(entryRequestTrace(request))) if (["flow_id", "attempt_id", "navigation_id", "request_id"].includes(field)) headers.set("x-entry-" + field.replace(/_/g, "-"), value);
    const cookies = [`${CLIENT_ID_COOKIE_NAME}=${claims.identity.deviceId}`];
    headers.set("Cookie", cookies.join("; "));
    if (claims.client_user_agent) headers.set("User-Agent", claims.client_user_agent);
    if (claims.client_ip) {
      headers.set("X-Vercel-Forwarded-For", claims.client_ip);
      headers.set("X-Forwarded-For", claims.client_ip);
    }
    const internalRequest = new Request(new URL("/api/template7/start", startOrigin), {
      method: "POST",
      headers,
      body: JSON.stringify(claims.payload),
    });
    return await handleTemplate7StartWithIdentity(internalRequest, deps, claims.identity);
  } catch {
    return json({ error: "invalid_or_expired_preparation" }, 410);
  }
}

export async function handleTemplate7PreparationAccount(
  request: Request,
  env: PreparationEnvironment = process.env,
  deps: StartDependencies = productionDependencies(),
  now = Date.now(),
  earlyStore?: EarlyAccountStore,
): Promise<Response> {
  if (request.method !== "POST" || !/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "")) {
    return json({ error: "invalid_request" }, 400);
  }
  const started = performance.now();
  let diagnosticContext: EntryFunnelContext | null = null;
  try {
    const expected = requireSecret("TEMPLATE7_PREPARATION_API_KEY", env);
    const authorization = request.headers.get("authorization") || "";
    const earlyProof = request.headers.get(EARLY_ACCOUNT_HEADER);
    if (!earlyProof && (!authorization.startsWith("Bearer ") || !sameSecret(authorization.slice(7), expected))) {
      return json({ error: "unauthorized" }, 401);
    }
    const data = await readJson(request, MAX_TOKEN_LENGTH + 128) as { token?: unknown };
    if (!data || typeof data !== "object" || typeof data.token !== "string") {
      return json({ error: "invalid_request" }, 400);
    }
    if (earlyProof && !sameSecret(earlyProof, earlyAccountProof(data.token, env)))
      return json({ error: "unauthorized" }, 401);
    const claims = decryptClaims(data.token, env, now);
    const attemptId = claims.early_account_attempt;
    if (earlyProof && !attemptId) return json({ error: "invalid_request" }, 400);
    diagnosticContext = validateEntryFunnelContext(claims.payload.entry_funnel, now, entryFunnelGatewayOrigins(env));
    // Each worker has its own request ID. The signed attempt joins its
    // provisioning trace with the gateway's distinct navigation and request.
    const trace = {
      ...entryRequestTrace(request, attemptId ? diagnosticContext : undefined),
      ...(earlyProof ? { request_id: randomUUID() } : {}),
    };
    const { startOrigin, headers } = startSource(claims);
    for (const [field, value] of Object.entries(trace)) if (["flow_id", "attempt_id", "navigation_id", "request_id"].includes(field)) headers.set("x-entry-" + field.replace(/_/g, "-"), value);
    const cookies = [`${CLIENT_ID_COOKIE_NAME}=${claims.identity.deviceId}`];
    headers.set("Cookie", cookies.join("; "));
    if (claims.client_user_agent) headers.set("User-Agent", claims.client_user_agent);
    if (claims.client_ip) {
      headers.set("X-Vercel-Forwarded-For", claims.client_ip);
      headers.set("X-Forwarded-For", claims.client_ip);
    }
    const internalRequest = new Request(new URL("/api/template7/start", startOrigin), {
      method: "POST",
      headers,
      body: JSON.stringify(claims.payload),
    });
    const completeAccount = async (prepared: Template7PreparedStart) => {
      // All gateways already accept a ready handoff and skip /finalize.
      const handoff = await finalizeTemplate7PreparedStart(prepared, deps);
      const continuationToken = encryptContinuation({ ...prepared, completedHandoff: handoff }, env, now);
      return json({
        username: prepared.account.username,
        account_created: prepared.account.created,
        ...(prepared.experiment ? { entry_experiment: prepared.experiment } : {}),
        ...(prepared.newAccountCredentials ? { password: prepared.account.password } : {}),
        ...(prepared.entryFunnel ? { entry_funnel: prepared.entryFunnel } : {}),
        continuation_token: continuationToken,
        handoff_url: handoff.handoff_url,
      }, 200);
    };
    let resolution: "live" | "saved" | "none" = "none";
    let accountStatus: number | undefined;
    const prepare = async () => {
      resolution = "live";
      const response = await handleTemplate7AccountWithIdentity(
        internalRequest,
        deps,
        claims.identity,
        // The account can outlive a gateway handoff. Issue the handoff only
        // after the gateway requests the saved account.
        prepared => earlyProof
          ? Promise.resolve(json({ continuation_token: encryptContinuation(prepared, env, Math.max(now, claims.issued_at * 1000)) }, 200))
          : completeAccount(prepared),
        Boolean(earlyProof),
      );
      accountStatus = response.status;
      return response;
    };
    const deliver = async (saved: Response) => {
      resolution = "saved";
      if (!saved.ok) return saved;
      const body = await saved.json() as { continuation_token: string };
      const { prepared } = decryptContinuation(body.continuation_token, env, now);
      prepared.diagnosticTrace = trace;
      const response = await completeAccount(prepared);
      // The saved timing ends when the account was stored: add what delivering it cost.
      const headers = new Headers(saved.headers);
      const timing = headers.get("server-timing");
      const delivery = (["link", "handoff", "finalize"] as const).flatMap(stage => {
        const ms = prepared.stageTimings?.[stage];
        return typeof ms === "number" && Number.isFinite(ms) && ms >= 0 ? [`t7-${stage};dur=${Math.round(ms)}`] : [];
      });
      if (timing && delivery.length && !/t7-(?:link|handoff|finalize);/.test(timing)) headers.set("Server-Timing", [timing, ...delivery].join(", "));
      return new Response(response.body, { status: response.status, headers });
    };
    const result = attemptId
      ? await runEarlyAccount(claims, env, Boolean(earlyProof), prepare, deliver, request.signal, earlyStore)
        .catch(() => json({ error: "preparation_unavailable", retryable: true }, 503))
      : await prepare();
    if (attemptId) {
      console.info(JSON.stringify({
        ...entryLogTrace(trace),
        source: "landing_builder.performance",
        flow: "template9_early_account",
        stage: earlyProof ? "issuer" : "gateway",
        early_account_attempt_id: attemptId,
        resolution,
        started_at_ms: now,
        duration_ms: Math.round(performance.now() - started),
        http_status: result.status,
        account_status: accountStatus,
      }));
    }
    separatePreparationTiming(result.headers);
    if (!result.ok && (diagnosticContext || result.status === 422)) {
      // Diagnostics and the return route come from the authenticated preparation.
      const body = await result.json();
      const returnUrl = result.status === 422 && body.error === "player_password_required" && claims.password_return_url
        ? new URL(claims.password_return_url) : undefined;
      returnUrl?.searchParams.set("__t9_choose_password", randomUUID());
      const failure = json({ ...body,
        ...(diagnosticContext ? { entry_funnel: diagnosticContext } : {}),
        ...(returnUrl ? { return_url: returnUrl.href } : {}),
      }, result.status);
      const timing = result.headers.get("server-timing");
      if (timing) failure.headers.set("Server-Timing", timing);
      const detailTiming = result.headers.get("X-Entry-Provision-Timing");
      if (detailTiming) failure.headers.set("X-Entry-Provision-Timing", detailTiming);
      const retryAfter = result.headers.get("retry-after");
      if (retryAfter && /^\d{1,4}$/.test(retryAfter)) failure.headers.set("retry-after", retryAfter);
      return failure;
    }
    return result;
  } catch {
    return json({ error: "invalid_or_expired_preparation", ...(diagnosticContext ? { entry_funnel: diagnosticContext } : {}) }, 410);
  }
}

export async function handleTemplate7PreparationWallet(
  request: Request,
  env: PreparationEnvironment = process.env,
  lookup = readEarlyWallet,
  now = Date.now(),
): Promise<Response> {
  if (request.method !== "POST" || request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return json({ error: "invalid_request" }, 400);
  const expected = env.TEMPLATE7_PREPARATION_API_KEY;
  const auth = request.headers.get("authorization");
  if (!expected || !auth?.startsWith("Bearer ") || !sameSecret(auth.slice(7), expected)) return json({ error: "unauthorized" }, 401);
  let claims: ContinuationClaims;
  try {
    const data = await readJson(request, MAX_TOKEN_LENGTH + 128) as { continuation_token?: unknown };
    if (typeof data?.continuation_token !== "string") return json({ error: "invalid_request" }, 400);
    claims = decryptContinuation(data.continuation_token, env, now);
  } catch { return json({ error: "invalid_or_expired_continuation" }, 410); }
  const { prepared } = claims;
  if (!prepared.account.created || !prepared.experiment?.early_bank || !prepared.experimentLandingId || !isUuid(prepared.player.manager_connection_id)) return json({ wallet: null }, 200);
  try { return json({ wallet: await lookup(prepared.experimentLandingId, prepared.player) }, 200); }
  catch { return json({ error: "wallet_unavailable" }, 503); }
}

export async function handleTemplate7PreparationFinalize(
  request: Request,
  env: PreparationEnvironment = process.env,
  deps: StartDependencies = productionDependencies(),
  now = Date.now(),
): Promise<Response> {
  if (request.method !== "POST" || !/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "")) {
    return json({ error: "invalid_request" }, 400);
  }
  const expected = (() => {
    try {
      return requireSecret("TEMPLATE7_PREPARATION_API_KEY", env);
    } catch {
      return "";
    }
  })();
  const authorization = request.headers.get("authorization") || "";
  if (!expected || !authorization.startsWith("Bearer ") || !sameSecret(authorization.slice(7), expected)) {
    return json({ error: "unauthorized" }, 401);
  }
  let claims: ContinuationClaims;
  let renewHandoff = false;
  try {
    const data = await readJson(request, MAX_TOKEN_LENGTH + 128) as { continuation_token?: unknown; renew_handoff?: unknown };
    if (!data || typeof data !== "object" || typeof data.continuation_token !== "string") {
      return json({ error: "invalid_request" }, 400);
    }
    claims = decryptContinuation(data.continuation_token, env, now);
    if (data.renew_handoff !== undefined && typeof data.renew_handoff !== "boolean") return json({ error: "invalid_request" }, 400);
    renewHandoff = data.renew_handoff === true;
  } catch {
    return json({ error: "invalid_or_expired_continuation" }, 410);
  }
  try {
    // Renew only the pass for this authenticated continuation. Do not resolve a
    // name, provision a player, or return the already consumed/expired pass.
    const prepared = renewHandoff ? { ...claims.prepared, completedHandoff: undefined } : claims.prepared;
    // A renewed transport is a new request, even though the account/attempt are unchanged.
    prepared.diagnosticTrace = entryRequestTrace(request, prepared.entryFunnel);
    const handoff = await finalizeTemplate7PreparedStart(prepared, deps);
    // Real integrations already canonicalize; apply it again to a renewed
    // handoff so continuation output cannot reintroduce unrelated parameters.
    if (!isPreparedStart({ ...prepared, completedHandoff: handoff }, env)) throw new Error("invalid handoff");
    const handoffUrl = canonicalStartHandoffUrl(handoff.handoff_url, new URL(handoff.handoff_url).origin);
    return json({ handoff_url: handoffUrl, username: prepared.account.username }, 200);
  } catch {
    return json({ error: "service_unavailable" }, 503);
  }
}
