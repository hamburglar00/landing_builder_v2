// Lightweight token issuance: no database, provider client, or account-creation imports.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import type { StartRequest } from "./contracts";
import { gatewayOriginFor } from "./gatewayOrigins";
import { CLIENT_ID_COOKIE_NAME, getOrCreateClientIdentity, isDeviceId, withClientIdentityCookie, type ClientIdentity } from "./clientIdentity.server";
import { parseTemplate7StartPayload } from "./start-payload.server";
import { isMultiSkinCode } from "../multi-skin-catalog";

export const TOKEN_VERSION = "p1";

export const TOKEN_AAD = "landing-builder:template7-preparation:v1";

export const TOKEN_TTL_SECONDS = 5 * 60;

export const MAX_REQUEST_BYTES = 4096;

export const MAX_TOKEN_LENGTH = 12_000;

export type PreparationClaims = {
  version: 1;
  issued_at: number;
  expires_at: number;
  payload: StartRequest;
  identity: ClientIdentity;
  client_ip: string | null;
  landing_origin?: string;
  gateway_landing_origin?: string;
  client_user_agent?: string;
  early_account_attempt?: string;
  password_return_url?: string;
};

export type PreparationEnvironment = Record<string, string | undefined>;
export type QueueEarlyAccount = (token: string, proof: string) => void;
export const EARLY_ACCOUNT_HEADER = "x-template9-early-account";

export function json(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

export function validJsonRequest(request: Request): Response | null {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "")) {
    return json({ error: "invalid_request" }, 415);
  }
  if (request.headers.get("origin") && request.headers.get("origin") !== new URL(request.url).origin) {
    return json({ error: "invalid_request" }, 403);
  }
  const contentLength = Number(request.headers.get("content-length") || 0);
  return contentLength > MAX_REQUEST_BYTES ? json({ error: "invalid_request" }, 413) : null;
}

export async function readJson(request: Request, maxBytes = MAX_REQUEST_BYTES): Promise<unknown> {
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > maxBytes) throw new Error("request_too_large");
  return JSON.parse(raw);
}

export function requireSecret(name: string, env: PreparationEnvironment): string {
  const value = env[name] || "";
  if (Buffer.byteLength(value) < 32) throw new Error(`${name} unavailable`);
  return value;
}

export function encryptionKey(env: PreparationEnvironment): Buffer {
  return createHash("sha256")
    .update(requireSecret("TEMPLATE7_PREPARATION_TOKEN_KEY", env), "utf8")
    .digest();
}

export function earlyAccountProof(token: string, env: PreparationEnvironment) {
  return createHmac("sha256", encryptionKey(env)).update("template9:early-account\n").update(token).digest("hex");
}

export function clientIp(request: Request): string | null {
  for (const header of ["x-vercel-forwarded-for", "cf-connecting-ip", "x-real-ip", "x-forwarded-for"]) {
    const first = (request.headers.get(header) || "").split(",")[0]?.trim() || "";
    if (isIP(first)) return first;
  }
  return null;
}

export function encryptClaims(claims: PreparationClaims, env: PreparationEnvironment): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(env), iv);
  cipher.setAAD(Buffer.from(TOKEN_AAD));
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(claims), "utf8"),
    cipher.final(),
  ]);
  return [TOKEN_VERSION, iv.toString("base64url"), ciphertext.toString("base64url"), cipher.getAuthTag().toString("base64url")].join(".");
}

function isPublicLandingOrigin(value: unknown): value is string {
  return value === "https://mkt.panelbotadmin.com" || value === "https://landing.panelbotadmin.com";
}

function isClientUserAgent(value: unknown): value is string {
  return typeof value === "string" && /^[\x20-\x7e\x80-\xff]{1,1000}$/.test(value);
}

export function decryptClaims(token: string, env: PreparationEnvironment, now: number): PreparationClaims {
  if (!token || token.length > MAX_TOKEN_LENGTH) throw new Error("invalid token");
  const [version, encodedIv, encodedCiphertext, encodedTag, extra] = token.split(".");
  if (version !== TOKEN_VERSION || !encodedIv || !encodedCiphertext || !encodedTag || extra !== undefined) {
    throw new Error("invalid token");
  }
  const iv = Buffer.from(encodedIv, "base64url");
  const ciphertext = Buffer.from(encodedCiphertext, "base64url");
  const tag = Buffer.from(encodedTag, "base64url");
  if (iv.length !== 12 || tag.length !== 16 || !ciphertext.length) throw new Error("invalid token");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(env), iv);
  decipher.setAAD(Buffer.from(TOKEN_AAD));
  decipher.setAuthTag(tag);
  const claims = JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8")) as PreparationClaims;
  const nowSeconds = Math.floor(now / 1000);
  if (claims.version !== 1 || !Number.isInteger(claims.issued_at) || !Number.isInteger(claims.expires_at) ||
      claims.issued_at > nowSeconds + 60 || claims.expires_at <= nowSeconds ||
      claims.expires_at - claims.issued_at !== TOKEN_TTL_SECONDS ||
      !parseTemplate7StartPayload(claims.payload) ||
      !claims.identity || !isDeviceId(claims.identity.deviceId) || typeof claims.identity.needsCookie !== "boolean" ||
      (claims.landing_origin !== undefined && !isPublicLandingOrigin(claims.landing_origin)) ||
      (claims.gateway_landing_origin !== undefined && (claims.landing_origin !== undefined ||
        !claims.gateway_landing_origin.startsWith("https://") ||
        new URL(claims.gateway_landing_origin).origin !== claims.gateway_landing_origin)) ||
      (claims.client_user_agent !== undefined && !isClientUserAgent(claims.client_user_agent)) ||
      (claims.early_account_attempt !== undefined && !isDeviceId(claims.early_account_attempt)) ||
      Reflect.get(claims, "demo_requested") === true ||
      (claims.client_ip !== null && !isIP(claims.client_ip))) {
    throw new Error("invalid token");
  }
  return claims;
}

export function gatewayOrigin(payload: StartRequest, env: PreparationEnvironment): string {
  const raw = gatewayOriginFor(payload.attribution?.target_provider, payload.attribution?.skin_code, env) || "";
  const url = new URL(raw);
  const local = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
  if ((!local && url.protocol !== "https:") || url.pathname !== "/" || url.search || url.hash || url.username || url.password) {
    throw new Error("gateway unavailable");
  }
  return url.origin;
}

// The source is the serving landing host, never a redirect supplied in the POST.
function passwordReturnLanding(request: Request, slug: string, classic: boolean): string {
  const url = new URL(classic ? "/" + slug : "/l/" + slug, request.url);
  const rawReferer = request.headers.get("referer") || "";
  const referer = URL.canParse(rawReferer) ? new URL(rawReferer) : null;
  if (referer?.origin === url.origin) {
    for (const key of ["fbclid", "facebook", "portofolio", "cp", "campana", "conjunto", "anuncio",
      "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]) {
      const value = referer.searchParams.get(key);
      if (value && value.length <= 250) url.searchParams.set(key, value);
    }
  }
  return url.href.length <= 1200 ? url.href : url.origin + url.pathname;
}

export async function handleTemplate7Prepare(
  request: Request,
  env: PreparationEnvironment = process.env,
  now = Date.now(),
  queueEarlyAccount?: QueueEarlyAccount,
  classic = false,
  verifiedLandingSource?: string,
): Promise<Response> {
  const invalid = validJsonRequest(request);
  if (invalid) return invalid;
  const identity = getOrCreateClientIdentity(request);
  try {
    const body = await readJson(request);
    const payload = parseTemplate7StartPayload(body);
    if (!payload) return withClientIdentityCookie(json({ error: "invalid_request" }, 400), identity);
    const candidate = body && typeof body === "object" ? Reflect.get(body, "early_account_attempt") : undefined;
    const earlyAttempt = queueEarlyAccount && env.TEMPLATE9_EARLY_ACCOUNT_ENABLED === "1" &&
      !identity.needsCookie && !payload.card_index && isDeviceId(candidate)
      ? candidate : undefined;
    const passwordReturnUrl = !payload.player_password && !payload.card_index
      ? passwordReturnLanding(request, payload.landing_slug, classic) : undefined;
    // The serving URL is authenticated by the preparation. Ignore forwarded
    // origins, Referer, and arbitrary fields in the browser payload.
    const landingOrigin = new URL(request.url).origin;
    const verifiedGateway = !classic && landingOrigin.startsWith("https://") &&
      verifiedLandingSource === landingOrigin + "/l/" + payload.landing_slug;
    const userAgent = request.headers.get("user-agent")?.slice(0, 1000);
    const issuedAt = Math.floor(now / 1000);
    const token = encryptClaims({
      version: 1,
      issued_at: issuedAt,
      expires_at: issuedAt + TOKEN_TTL_SECONDS,
      payload,
      identity,
      client_ip: clientIp(request),
      ...(verifiedGateway ? { gateway_landing_origin: landingOrigin } :
        isPublicLandingOrigin(landingOrigin) ? { landing_origin: landingOrigin } : {}),
      ...((verifiedGateway || isPublicLandingOrigin(landingOrigin)) && isClientUserAgent(userAgent)
        ? { client_user_agent: userAgent } : {}),
      ...(earlyAttempt ? { early_account_attempt: earlyAttempt } : {}),
      ...(passwordReturnUrl ? { password_return_url: passwordReturnUrl } : {}),
    }, env);
    const destination = new URL("/prepare", gatewayOrigin(payload, env));
    destination.searchParams.set("t", token);
    const skin = payload.attribution?.skin_code;
    if (payload.attribution?.target_provider === "multi_skin" && isMultiSkinCode(skin) && skin !== "ganamos_plus")
      destination.searchParams.set("skin", skin);
    if (earlyAttempt) {
      try { queueEarlyAccount!(token, earlyAccountProof(token, env)); }
      catch { /* The gateway can still use this preparation. */ }
    }
    return withClientIdentityCookie(json({ handoff_url: destination.toString() }, 200), identity);
  } catch {
    return withClientIdentityCookie(json({ error: "service_unavailable" }, 503), identity);
  }
}
