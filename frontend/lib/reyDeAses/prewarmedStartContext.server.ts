import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { StartRequest } from "./contracts";
import type { ResolvedStartContext } from "./start.server";
import { resolveEffectiveLandingConfig } from "../landing/effectiveLandingConfig";

const purpose = "template9:prewarmed-start:v1";
const cookie = "t9_start_context";
const lifetimeMs = 120_000;
const maxTokenLength = 3200;
const key = (secret: string) => createHash("sha256").update(purpose).update(secret).digest();

type ReadyContext = Required<ResolvedStartContext> & { status: "ok" };
type CachedContext = { context: ReadyContext; deviceId: string; expires: number };

export function writePrewarmedStartContext(
  response: Response, request: Request, context: ReadyContext, deviceId: string, secret: string,
  now = Date.now(),
) {
  const landing = context.landing;
  const effective = resolveEffectiveLandingConfig(landing.config, landing.landing_config);
  if (effective.template !== "template9" || effective.ctaDestination !== "atrio" || !landing.updated_at ||
    (effective.targetProvider || "rey_de_ases") !== context.provider) return;
  const published = landing.landing_config as { layout?: { template?: number }; gatewayEntry?: unknown; entryExperimentMask?: number } | null;
  const compact = {
    ...context,
    landing: {
      ...landing,
      config: {
        template: effective.template, ctaDestination: effective.ctaDestination,
        targetProvider: effective.targetProvider, multiSkinCode: effective.multiSkinCode,
        gatewayEntry: effective.gatewayEntry, template7WhatsappEnabled: effective.template7WhatsappEnabled,
      },
      landing_config: {
        layout: { template: published?.layout?.template },
        gatewayEntry: published?.gatewayEntry, entryExperimentMask: published?.entryExperimentMask,
      },
    },
  };
  const url = new URL(request.url);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(secret), iv);
  cipher.setAAD(Buffer.from(purpose + url.origin));
  const data = Buffer.concat([cipher.update(JSON.stringify({ context: compact, deviceId, expires: now + lifetimeMs })), cipher.final()]);
  const token = Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url");
  if (token.length > maxTokenLength) return;
  response.headers.append("Set-Cookie", `${cookie}=${token}; Path=/; Max-Age=${lifetimeMs / 1000}; HttpOnly; SameSite=Lax${url.protocol === "https:" ? "; Secure" : ""}`);
}

export function readPrewarmedStartContext(
  request: Request, payload: StartRequest, deviceId: string, secret: string, now = Date.now(),
): ReadyContext | undefined {
  const cookies = (request.headers.get("cookie") ?? "").split(";").map((part) => part.trim())
    .filter((part) => part.startsWith(cookie + "="));
  if (cookies.length !== 1 || cookies[0].length > maxTokenLength + cookie.length + 1) return;
  try {
    const data = Buffer.from(cookies[0].slice(cookie.length + 1), "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key(secret), data.subarray(0, 12));
    decipher.setAAD(Buffer.from(purpose + new URL(request.url).origin));
    decipher.setAuthTag(data.subarray(12, 28));
    const { context, expires, deviceId: boundDevice } = JSON.parse(
      Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8"),
    ) as CachedContext;
    if (expires <= now || expires > now + lifetimeMs || boundDevice !== deviceId ||
      context.landing.id !== payload.landing_id || context.landing.name !== payload.landing_slug ||
      !context.landing.updated_at || context.advisor.id !== payload.atrio_client_id ||
      context.advisor.atrio_id !== payload.advisor_id || context.advisor.slug !== payload.advisor_slug) return;
    return context;
  } catch { return; }
}
