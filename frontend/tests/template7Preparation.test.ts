import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test, { type TestContext } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { readEarlyWallet, TargetIntegrationError } from "../lib/reyDeAses/integrations.server";
import { EARLY_ACCOUNT_HEADER } from "../lib/reyDeAses/preparation-issue.server";
import { handleClassicTemplate7Prepare } from "../lib/reyDeAses/classic-preparation-issue.server";
import type { EarlyAccountStore } from "../lib/reyDeAses/early-account.server";
import type { StartDependencies } from "../lib/reyDeAses/start.server";
import { reserveAtrioMetaJourney } from "../lib/tracking/atrioMetaJourney.server";
import { handleGatewayLanding } from "../lib/landing/gatewayLanding.server";
import { GATEWAY_LANDING_PROOF_HEADER, signGatewayLandingRequest } from "../lib/gateway-landing-contract";
import {
  handleTemplate7PreparationAccount,
  handleTemplate7PreparationComplete,
  handleTemplate7PreparationFinalize,
  handleTemplate7PreparationWallet,
  handleTemplate7Prepare,
} from "../lib/reyDeAses/preparation.server";

const landingId = "11111111-1111-4111-8111-111111111111";
const clientId = "22222222-2222-4222-8222-222222222222";
const advisorId = "33333333-3333-4333-8333-333333333333";
const deviceId = "44444444-4444-4444-8444-444444444444";
const playerId = "55555555-5555-4555-8555-555555555555";
const ownerId = "66666666-6666-4666-8666-666666666666";
const providerAccountId = "88888888-8888-4888-8888-888888888888";
const now = 1_791_446_400_000;
const env = {
  REY_GATEWAY_ORIGIN: "https://gateway.example.com",
  TEMPLATE7_PREPARATION_TOKEN_KEY: "token-key-" + "x".repeat(40),
  TEMPLATE7_PREPARATION_API_KEY: "api-key-" + "y".repeat(40),
};
const payload = {
  landing_id: landingId,
  landing_slug: "landing-7",
  name: "Martin",
  atrio_client_id: clientId,
  advisor_id: advisorId,
  advisor_slug: "gera",
  promo_code: "LP-demo",
  attribution: { target_provider: "rey_de_ases" },
};

function enablePasswordForTest(t: TestContext) {
  const original = process.env.TEMPLATE9_PLAYER_PASSWORD_ENABLED;
  t.after(() => {
    if (original === undefined) delete process.env.TEMPLATE9_PLAYER_PASSWORD_ENABLED;
    else process.env.TEMPLATE9_PLAYER_PASSWORD_ENABLED = original;
  });
  process.env.TEMPLATE9_PLAYER_PASSWORD_ENABLED = "true";
}

for (const engine of ["constructor", "classic"] as const) {
  test(`${engine} requires the server rollout and the saved T9 opt-in to use a chosen password`, async t => {
    enablePasswordForTest(t);
    const ds = deps();
    const baseLanding = (await ds.db.landing(landingId))!;
    let template = "template9";
    let enabled = true, rollout = false;
    ds.db.landing = async () => ({
      ...baseLanding,
      config: { ...baseLanding.config as object, template, template9PlayerPasswordEnabled: enabled },
      landing_config: { layout: { template: Number(template.slice(-1)) }, tracking: { cta_destination: "atrio" } },
    });
    const captured: (string | undefined)[] = [];
    ds.resolveAccount = async input => {
      captured.push(input.playerPassword?.value);
      assert.equal(Boolean(input.playerPassword), rollout && template === "template9" && enabled);
      return { username: "player", password: input.playerPassword?.value ?? "Existing12", platform: "rey_de_ases", created: false };
    };
    const secret = "Ch0senABC";
    const issue = (password?: string) => {
      const request = new Request(`https://${engine}.example/api/template7/prepare`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: `https://${engine}.example`, Cookie: `lb_cid=${deviceId}`,
          Referer: `https://${engine}.example/?fbclid=ClickFixture&private_value=omitted` },
        body: JSON.stringify({ ...payload, device_id: deviceId, player_password: password }),
      });
      const issuerEnvironment = { ...env, TEMPLATE7_LANDING_ORIGINS: `https://${engine}.example` };
      return engine === "classic"
        ? handleClassicTemplate7Prepare(request, issuerEnvironment, now)
        : handleTemplate7Prepare(request, issuerEnvironment, now);
    };
    assert.equal((await issue("abc+123")).status, 400);
    for (const settings of [
      { template: "template9", enabled: true, rollout: false },
      { template: "template9", enabled: true, rollout: true },
      { template: "template9", enabled: false, rollout: true },
      { template: "template7", enabled: true, rollout: true },
    ]) {
      ({ template, enabled, rollout } = settings);
      if (rollout) process.env.TEMPLATE9_PLAYER_PASSWORD_ENABLED = "true";
      else delete process.env.TEMPLATE9_PLAYER_PASSWORD_ENABLED;
      const response = await issue(secret);
      assert.equal(response.status, 200);
      const { handoff_url } = await response.json();
      assert.equal(handoff_url.includes(secret), false);
      const token = new URL(handoff_url).searchParams.get("t");
      const completed = await handleTemplate7PreparationAccount(new Request("https://constructor.example/api/template7/preparations/account", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.TEMPLATE7_PREPARATION_API_KEY}` },
        body: JSON.stringify({ token }),
      }), env, ds, now);
      assert.equal(completed.status, 200);
      assert.equal((await completed.json()).password, undefined, "a returning player does not receive a new credential");
    }
    assert.deepEqual(captured, [undefined, secret, undefined, undefined]);
    template = "template9";
    enabled = true;
    ds.resolveAccount = async input => {
      assert.deepEqual(input.playerPassword, { value: undefined });
      throw new TargetIntegrationError("player_password_required");
    };
    const issued = await issue();
    const token = new URL((await issued.json()).handoff_url).searchParams.get("t");
    const refused = await handleTemplate7PreparationAccount(new Request("https://constructor.example/api/template7/preparations/account", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.TEMPLATE7_PREPARATION_API_KEY}` },
      body: JSON.stringify({ token }),
    }), env, ds, now);
    assert.equal(refused.status, 422);
    const error = await refused.json();
    assert.equal(error.error, "player_password_required");
    const back = new URL(error.return_url);
    assert.equal(back.origin, `https://${engine}.example`);
    assert.equal(back.pathname, engine === "classic" ? "/landing-7" : "/l/landing-7");
    assert.equal(back.searchParams.get("fbclid"), "ClickFixture");
    assert.equal(back.searchParams.has("private_value"), false);
    assert.match(back.searchParams.get("__t9_choose_password")!, /^[a-f0-9-]{36}$/);
  });
}

test("prepared T9 checkout sends the verified landing URL and preserves the ads-only decision", async t => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.example";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "fixture-key";
  t.after(() => {
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalKey;
  });
  const reservedUrls: string[] = [];
  const sentUrls: string[] = [];
  const browserAgent = "Mozilla/5.0 T9 fixture";
  const browserIp = "200.1.2.3";
  const outcomes: string[] = [];
  const visitor = "6f79cbe2-a987-4032-b01c-acde46893014";
  const captured = Date.now();
  const fbp = `fb.2.${captured}.12345.sdk`;
  const attempts: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.origin === "https://db.example") {
      if (url.pathname.endsWith("/conversions_config")) return Response.json([{ capi_workspace_settings: { ARS: true } }]);
      if (url.pathname.endsWith("/conversions_pixel_configs")) return Response.json([{
        meta_access_token: "fixture-meta", send_atrio_initiate_checkout: true, meta_ads_only_capi: true,
      }]);
      if (url.pathname.endsWith("/atrio_meta_journey_events") && init?.method === "POST") {
        const row = JSON.parse(String(init.body));
        reservedUrls.push(row.request_payload.data[0].event_source_url);
        assert.equal(row.source_milestone, "account_created");
        return Response.json({ event_id: row.event_id });
      }
      if (url.pathname.endsWith("/atrio_meta_journey_events") && init?.method === "PATCH") {
        outcomes.push(JSON.parse(String(init.body)).delivery_status);
        return new Response(null, { status: 204 });
      }
    }
    if (url.origin === "https://graph.facebook.com") {
      const [event] = JSON.parse(String(init?.body)).data;
      attempts.push(String(init?.body));
      if (attempts.length === 1) return Response.json({ error: { is_transient: true } }, { status: 503 });
      assert.deepEqual(event.user_data.external_id, [createHash("sha256").update(visitor).digest("hex")]);
      assert.equal(event.user_data.fbp, fbp);
      assert.equal(event.event_name, "InitiateCheckout");
      assert.equal(event.user_data.client_user_agent, browserAgent);
      assert.equal(event.user_data.client_ip_address, browserIp);
      sentUrls.push(event.event_source_url);
      return Response.json({ events_received: 1 });
    }
    assert.fail(`Unexpected request to ${url.origin}${url.pathname}`);
  });

  async function signedPrepare(request: Request) {
    const key = "verified-gateway-" + "a".repeat(36);
    const body = await request.text();
    const cookie = request.headers.get("cookie")!;
    const proof = signGatewayLandingRequest({
      backend: "builder", origin: env.REY_GATEWAY_ORIGIN, slug: payload.landing_slug, provider: "rey_de_ases",
      skin: null, resource: "api", operation: "template7/prepare", method: "POST", contentType: "application/json",
      body, cookie, clientIp: browserIp, userAgent: browserAgent,
    }, key, now);
    return handleGatewayLanding(new Request("https://builder.example/api/gateway-landings/rey_de_ases/landing-7/api/template7/prepare", {
      method: "POST", body, headers: { Cookie: cookie, "Content-Type": "application/json", [GATEWAY_LANDING_PROOF_HEADER]: proof,
        "x-builder-verified-landing-source": "https://untrusted.example/other", "User-Agent": "ProxyAgent" },
    }), { provider: "rey_de_ases", slug: payload.landing_slug, resource: ["api", "template7", "prepare"] }, {
      env: { ...env, REY_GATEWAY_HANDOFF_API_KEY: key }, now: () => now, blocked: async () => false,
      landing: async () => ({ id: landingId, user_id: ownerId, name: payload.landing_slug, publish_target: "gateway",
        config: { template: "template9", ctaDestination: "atrio", targetProvider: "rey_de_ases" }, landing_config: {} }),
      render: async () => assert.fail("Unexpected render"),
      dispatch: async (_, internal, verifiedSource) => handleTemplate7Prepare(internal, env, now, undefined, false, verifiedSource),
    });
  }
  for (const [origin, issue, complete, fromAd, expected] of [
    ["https://mkt.panelbotadmin.com", handleTemplate7Prepare, handleTemplate7PreparationAccount, true, "https://mkt.panelbotadmin.com/l/landing-7"],
    ["https://landing.panelbotadmin.com", handleClassicTemplate7Prepare, handleTemplate7PreparationAccount, true, "https://landing.panelbotadmin.com/landing-7"],
    ["https://mkt.panelbotadmin.com", handleTemplate7Prepare, handleTemplate7PreparationComplete, true, "https://mkt.panelbotadmin.com/l/landing-7"],
    ["https://mkt.panelbotadmin.com", handleTemplate7Prepare, handleTemplate7PreparationAccount, false, null],
    ["https://untrusted.example", handleTemplate7Prepare, handleTemplate7PreparationAccount, true, null],
    [env.REY_GATEWAY_ORIGIN, handleTemplate7Prepare, handleTemplate7PreparationAccount, true, null],
    [env.REY_GATEWAY_ORIGIN, signedPrepare, handleTemplate7PreparationAccount, true, env.REY_GATEWAY_ORIGIN + "/l/landing-7"],
    [env.REY_GATEWAY_ORIGIN, signedPrepare, handleTemplate7PreparationComplete, true, env.REY_GATEWAY_ORIGIN + "/l/landing-7"],
  ] as const) {
    const ds = deps();
    const row = (await ds.db.landing(landingId))!;
    ds.db.landing = async () => ({
      ...row,
      config: { ...row.config as object, template: "template9" },
      landing_config: { layout: { template: 9 }, tracking: { pixelId: "123456789" } },
    });
    ds.resolveAccount = async () => ({ username: "player", password: "secret", platform: "rey_de_ases", created: true });
    let tracking: Parameters<NonNullable<StartDependencies["recordAccountCreated"]>>[0]["meta"];
    ds.recordAccountCreated = input => { tracking = input.meta; };
    const issued = await issue(new Request(origin + "/api/template7/prepare", {
      method: "POST", headers: { "Content-Type": "application/json", Cookie: `lb_cid=${deviceId}`,
        Referer: "https://untrusted.example/other", "x-forwarded-host": "untrusted.example",
        "x-builder-verified-landing-source": origin + "/l/landing-7",
        "User-Agent": browserAgent, "X-Vercel-Forwarded-For": browserIp },
      body: JSON.stringify({ ...payload, device_id: deviceId, landing_origin: "https://landing.panelbotadmin.com", client_user_agent: "BodyAgent",
        attribution: { ...payload.attribution, external_id: visitor, fbp,
          fbc: `fb.1.${captured}.AdFixture`, landing_attribution: {
            version: 2, landing_id: fromAd ? landingId : clientId, workspace_currency: "ARS", pixel_id: "123456789",
            entry_source: "url", fbc_source: "url", captured_at: captured,
          } } }),
    }), env, now);
    assert.equal(issued.status, 200);
    const token = new URL((await issued.json()).handoff_url).searchParams.get("t");
    const response = await complete(new Request("https://gateway.example.com/account", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.TEMPLATE7_PREPARATION_API_KEY}`,
        "x-builder-verified-landing-source": "https://untrusted.example/other", "User-Agent": "GatewayAgent",
        "X-Forwarded-For": "200.1.2.4" }, body: JSON.stringify({ token }),
    }), env, ds, now);
    assert.equal(response.status, 200);
    assert.ok(tracking, "the new account still records its internal milestone");
    const before = sentUrls.length;
    const event = await reserveAtrioMetaJourney({ ...tracking, name: "InitiateCheckout", key: providerAccountId });
    await event?.deliver();
    assert.deepEqual(sentUrls.slice(before), expected ? [expected] : []);
  }
  assert.deepEqual(reservedUrls, sentUrls);
  assert.equal(attempts.length, 6);
  assert.equal(attempts[0], attempts[1], "preserve the original id, time and identity on retry");
  assert.deepEqual(outcomes, ["sent", "sent", "sent", "sent", "sent"]);
});

type DependencyTrace = { links: number; handoffs: number };

function deps(trace?: DependencyTrace): StartDependencies {
  return {
    db: {
      async landing() {
        return {
          id: landingId, name: "landing-7", user_id: ownerId, workspace_currency: "ARS",
          config: { template: "template7", ctaDestination: "atrio", targetProvider: "rey_de_ases" },
          landing_config: { layout: { template: 7 } },
        };
      },
      async blocked() { return false; },
      async assignment() { return { landing_id: landingId, atrio_client_id: clientId, user_id: ownerId }; },
      async advisor() { return { id: clientId, user_id: ownerId, workspace_currency: "ARS", slug: "gera", atrio_id: advisorId }; },
    },
    api2Status() { return null; },
    gatewayStatus() { return null; },
    async allowStart(_request, _landingId, incomingDeviceId, needsCookie) {
      assert.equal(incomingDeviceId, deviceId);
      assert.equal(needsCookie, false);
      return true;
    },
    async resolvePlayer(input) {
      assert.equal(input.deviceId, deviceId);
      return {
        advisor_id: advisorId, advisor_slug: "gera", player_id: playerId, device_id: deviceId,
        created: false, player_provider_account_id: providerAccountId, target_provider: "rey_de_ases",
        provider_account_created: false,
      };
    },
    async resolveAccount() { return { username: "player", password: "secret", platform: "rey_de_ases", created: false }; },
    async linkProviderAccount(_advisor, player, account) {
      if (trace) trace.links += 1;
      return {
        player_provider_account_id: player.player_provider_account_id,
        target_provider: player.target_provider,
        provider_username: account.username,
        provider_external_account_id: null,
      };
    },
    async createHandoff() {
      if (trace) trace.handoffs += 1;
      return { handoff_url: "https://gateway.example.com/start?t=handoff", expires_at: "2026-10-08T12:00:00Z", binding_created: false };
    },
  };
}

async function prepareToken(): Promise<string> {
  const response = await handleTemplate7Prepare(new Request("https://mkt.example.com/api/template7/prepare", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: `lb_cid=${deviceId}`,
      "X-Vercel-Forwarded-For": "200.1.2.3",
    },
    body: JSON.stringify(payload),
  }), env, now);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const body = await response.json() as { handoff_url: string };
  const url = new URL(body.handoff_url);
  assert.equal(url.origin, "https://gateway.example.com");
  assert.equal(url.pathname, "/prepare");
  assert.equal(url.searchParams.size, 1);
  const token = url.searchParams.get("t") || "";
  assert.ok(token.length > 100);
  // Random ciphertext can contain short words by chance. Assert the opaque
  // envelope and absence of complete plaintext fields, not four random bytes.
  assert.match(token, /^p1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  assert.doesNotMatch(token, /"(?:form_name|landing_slug|password)"\s*:/);
  return token;
}

test("T9 issuer starts once before the gateway arrives and only delivers the encrypted result to one gateway request", { timeout: 25_000 }, async t => {
  enablePasswordForTest(t);
  const at = Date.now();
  const earlyEnv = { ...env, TEMPLATE9_EARLY_ACCOUNT_ENABLED: "1" };
  const attempt = "99999999-9999-4999-8999-999999999999";
  const navigationId = "a0000000-0000-4000-8000-000000000002";
  const gatewayRequestId = "a0000000-0000-4000-8000-000000000003";
  const accountLogs: Array<Record<string, unknown>> = [];
  t.mock.method(console, "info", (entry: unknown) => {
    if (typeof entry === "string" && entry.includes('"flow":"template9_early_account"')) {
      accountLogs.push(JSON.parse(entry));
    }
  });
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
  await db.exec(await readFile(new URL("../../supabase/migrations/20261210143000_template9_early_account.sql", import.meta.url), "utf8"));
  assert.deepEqual((await db.query(`
    select has_table_privilege('anon','public.template9_early_account_jobs','SELECT') as exposed,
           has_function_privilege('authenticated','public.claim_template9_early_account(text,uuid,timestamptz,boolean)','EXECUTE') as claim,
           has_function_privilege('authenticated','public.renew_template9_early_account(text,uuid)','EXECUTE') as renew
  `)).rows, [{ exposed: false, claim: false, renew: false }]);

  const pending = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  const continueAccount = Promise.withResolvers<void>();
  const firstRenewal = Promise.withResolvers<boolean>();
  const store: EarlyAccountStore = {
    async claim(job) {
      const { rows } = await db.query<{ result: Awaited<ReturnType<EarlyAccountStore["claim"]>> }>(
        "select public.claim_template9_early_account($1,$2,$3,$4) as result",
        [job.key, job.worker, job.expires, job.early]);
      const result = rows[0].result;
      if (!job.early && result.state === "pending") pending.resolve();
      return result;
    },
    async renew(job) {
      const result = await db.query<{ renewed: boolean }>(
        "select public.renew_template9_early_account($1,$2) as renewed", [job.key, job.worker]);
      firstRenewal.resolve(result.rows[0].renewed);
      return result.rows[0].renewed;
    },
    async finish(job, sealed, delivered) {
      const result = await db.query<{ finished: boolean }>("select public.finish_template9_early_account($1,$2,$3,$4) as finished",
        [job.key, job.worker, sealed, delivered]);
      return result.rows[0].finished;
    },
  };
  const trace = { links: 0, handoffs: 0 };
  const ds = deps(trace);
  const loadLanding = ds.db.landing;
  ds.db.landing = async id => {
    const row = (await loadLanding(id))!;
    return { ...row, config: { ...(row.config as object), template: "template9", template9PlayerPasswordEnabled: true, gatewayEntry: { mode: "credentials_manual", seconds: 4 } },
      landing_config: { layout: { template: 9 }, gatewayEntry: { mode: "credentials_manual", seconds: 4 } } };
  };
  const chosenPassword = "SeCret012";
  const checkoutSources: Array<{ origin: string; agent: string | null; ip: string | null }> = [];
  ds.recordAccountCreated = input => {
    const request = input.meta?.request;
    if (request) checkoutSources.push({
      origin: new URL(request.url).origin, agent: request.headers.get("user-agent"), ip: request.headers.get("x-forwarded-for"),
    });
  };
  let resolves = 0;
  let provisioningRequestId: string | undefined;
  ds.resolveAccount = async request => {
    resolves++;
    const created = resolves === 1;
    if (created) provisioningRequestId = request.request_id;
    started.resolve();
    await continueAccount.promise;
    assert.equal(request.playerPassword?.value, chosenPassword);
    return { username: "player", password: chosenPassword, platform: "rey_de_ases", created };
  };
  const accountRequest = (token: string, proof?: string) => new Request("https://issuer.test/account", {
    method: "POST", headers: {
      "Content-Type": "application/json",
      ...(proof ? { [EARLY_ACCOUNT_HEADER]: proof } : {
        Authorization: `Bearer ${env.TEMPLATE7_PREPARATION_API_KEY}`,
        "x-entry-navigation-id": navigationId,
        "x-entry-request-id": gatewayRequestId,
      }),
    },
    body: JSON.stringify({ token }),
  });
  const request = (cookie: boolean, attemptId = attempt, origin = "https://mkt.panelbotadmin.com") => new Request(origin + "/api/template7/prepare", {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": "OriginalBrowser", "X-Vercel-Forwarded-For": "200.1.2.3",
      ...(cookie ? { Cookie: `lb_cid=${deviceId}` } : {}) },
    body: JSON.stringify({ ...payload, device_id: deviceId, early_account_attempt: attemptId, player_password: chosenPassword }),
  });
  let queued: { token: string; proof: string } | undefined;
  const queue = (token: string, proof: string) => { queued = { token, proof }; };
  await handleTemplate7Prepare(request(false), earlyEnv, at, queue);
  assert.equal(queued, undefined, "a lost first identity cookie must not orphan an account");
  await handleClassicTemplate7Prepare(request(false), { ...earlyEnv, TEMPLATE9_EARLY_ACCOUNT_ENABLED: "0" }, at, queue);
  assert.equal(queued, undefined);
  const issued = await handleClassicTemplate7Prepare(request(false, attempt, "https://landing.panelbotadmin.com"), earlyEnv, at, queue);
  const token = new URL((await issued.json()).handoff_url).searchParams.get("t")!;
  assert.equal(queued!.token, token);
  assert.equal((await handleTemplate7PreparationAccount(accountRequest(token, "bad-proof"), earlyEnv, ds, at, store)).status, 401);
  t.mock.timers.enable({ apis: ["setInterval"] });
  const early = handleTemplate7PreparationAccount(accountRequest(token, queued!.proof), earlyEnv, ds, at, store);
  await started.promise;
  await db.exec("update public.template9_early_account_jobs set lease_until = clock_timestamp() + interval '2 seconds'");
  t.mock.timers.tick(4000);
  assert.equal(await firstRenewal.promise, true);
  assert.deepEqual((await db.query("select lease_until > clock_timestamp() + interval '8 seconds' as extended from public.template9_early_account_jobs")).rows, [{ extended: true }]);

  // A retry can reissue the ciphertext. Both issuers share this signed attempt.
  const second = await handleTemplate7Prepare(request(true), earlyEnv, at + 100, queue);
  const newToken = new URL((await second.json()).handoff_url).searchParams.get("t")!;
  assert.notEqual(newToken, token);
  const gateway = handleTemplate7PreparationAccount(accountRequest(newToken), earlyEnv, ds, at + 200, store);
  await pending.promise;
  assert.equal(resolves, 1);
  continueAccount.resolve();
  const earlyResponse = await early;
  assert.equal(earlyResponse.status, 202);
  assert.deepEqual(await earlyResponse.json(), {});
  const result = await gateway;
  const account = await result.json();
  assert.equal(result.status, 200);
  assert.equal(account.password, chosenPassword);
  assert.match(result.headers.get("Server-Timing") || "", /desc="created"/);
  // A saved account also reports what delivering it cost, in the form every gateway forwards.
  assert.match(result.headers.get("Server-Timing") || "", /^t7-account;dur=\d+;desc="created"(?:, (?:t7-(?:context|identity|link|handoff|finalize|total)|atrio_\w+);dur=\d+)*$/);
  assert.match(result.headers.get("Server-Timing") || "", /t7-link;dur=\d+, t7-handoff;dur=\d+, t7-finalize;dur=\d+/);
  assert.deepEqual(trace, { links: 1, handoffs: 1 });
  assert.equal(resolves, 1);
  assert.deepEqual(checkoutSources, [{ origin: "https://landing.panelbotadmin.com", agent: "OriginalBrowser", ip: "200.1.2.3" }]);
  const issuerLog = accountLogs.find(log => log.stage === "issuer");
  const gatewayLog = accountLogs.find(log => log.stage === "gateway");
  assert.equal(issuerLog?.early_account_attempt_id, attempt);
  assert.equal(gatewayLog?.early_account_attempt_id, attempt);
  assert.match(String(provisioningRequestId), /^[a-f0-9-]{36}$/);
  assert.equal(issuerLog?.request_id, provisioningRequestId);
  assert.notEqual(issuerLog?.request_id, gatewayRequestId);
  assert.equal(gatewayLog?.request_id, gatewayRequestId);
  assert.equal(gatewayLog?.navigation_id, navigationId);
  assert.equal(gatewayLog?.resolution, "saved");
  assert.equal(gatewayLog?.started_at_ms, at + 200);
  assert.doesNotMatch(JSON.stringify(accountLogs), /password|SeCret012|continuation_token|p1\./);
  assert.deepEqual((await db.query("select delivered, sealed_result from public.template9_early_account_jobs")).rows,
    [{ delivered: true, sealed_result: null }]);
  t.mock.timers.reset();

  // Reloads follow live recovery for the same signed identity. The consumed
  // account-creation response never sends credentials a second time.
  const recovered = await handleTemplate7PreparationAccount(accountRequest(newToken), earlyEnv, ds, at + 300, store);
  assert.equal(recovered.status, 200);
  const recovery = await recovered.json();
  assert.equal(recovery.username, account.username);
  assert.equal(recovery.account_created, false);
  assert.equal(recovery.password, undefined);

  // If the worker finishes first the database only holds encrypted material.
  const finished = await handleTemplate7Prepare(request(true, "b0000000-0000-4000-8000-000000000001"), earlyEnv, at, queue);
  const finishedToken = new URL((await finished.json()).handoff_url).searchParams.get("t")!;
  ds.resolveAccount = async () => ({ username: "newplayer", password: "secret", platform: "rey_de_ases", created: true });
  assert.equal((await handleTemplate7PreparationAccount(accountRequest(finishedToken, queued!.proof), earlyEnv, ds, at, store)).status, 202);
  assert.deepEqual(trace, { links: 2, handoffs: 2 }, "do not mint a handoff before the gateway arrives");
  const encrypted = (await db.query<{sealed_result: string}>("select sealed_result from public.template9_early_account_jobs where sealed_result is not null")).rows;
  assert.equal(encrypted.length, 1);
  assert.match(encrypted[0].sealed_result, /^[a-zA-Z0-9_-]+$/);
  assert.doesNotMatch(encrypted[0].sealed_result, /"password"|"newplayer"/);
  // The first request arrives after the old result TTL and an example 120 s
  // handoff TTL. A failed handoff must leave the saved account for its retry.
  await db.exec("update public.template9_early_account_jobs set lease_until = clock_timestamp() - interval '110 seconds' where sealed_result is not null");
  ds.resolveAccount = async () => { throw new Error("The gateway must use the saved account."); };
  const createHandoff = ds.createHandoff;
  ds.createHandoff = async () => { throw new Error("Temporary gateway failure"); };
  const late = at + 125_000;
  assert.equal((await handleTemplate7PreparationAccount(accountRequest(finishedToken), earlyEnv, ds, late, store)).status, 503);
  ds.createHandoff = async (...args) => {
    // A gateway that claimed a valid result can finish an in-flight response
    // when the preparation expires during the handoff.
    await db.exec("update public.template9_early_account_jobs set expires_at = clock_timestamp() - interval '1 second' where sealed_result is not null");
    return createHandoff(...args);
  };
  const ready = await handleTemplate7PreparationAccount(accountRequest(finishedToken), earlyEnv, ds, at + 299_000, store);
  ds.createHandoff = createHandoff;
  const lateAccount = await ready.json();
  assert.equal(lateAccount.username, "newplayer");
  assert.equal(lateAccount.account_created, true);
  assert.equal(lateAccount.password, "secret");
  assert.equal(lateAccount.handoff_url, "https://gateway.example.com/start?t=handoff");
  assert.deepEqual(trace, { links: 4, handoffs: 3 });

  // A signed attempt cannot cause a different published template to register early.
  const wrongTemplate = await handleTemplate7Prepare(request(true, "b0000000-0000-4000-8000-000000000002"), earlyEnv, at, queue);
  const wrongToken = new URL((await wrongTemplate.json()).handoff_url).searchParams.get("t")!;
  assert.equal((await handleTemplate7PreparationAccount(accountRequest(wrongToken, queued!.proof), earlyEnv, deps(trace), at, store)).status, 202);
  assert.deepEqual(trace, { links: 4, handoffs: 3 });

  // A recent rejection keeps the status and only the unelapsed Retry-After.
  t.mock.timers.enable({ apis: ["Date"], now: at });
  const rejected = await handleTemplate7Prepare(request(true, "b0000000-0000-4000-8000-000000000003"), earlyEnv, at, queue);
  const rejectedToken = new URL((await rejected.json()).handoff_url).searchParams.get("t")!;
  ds.allowStart = async () => false;
  assert.equal((await handleTemplate7PreparationAccount(accountRequest(rejectedToken, queued!.proof), earlyEnv, ds, at, store)).status, 202);
  ds.allowStart = async () => { throw new Error("The gateway must reuse the first result."); };
  t.mock.timers.setTime(at + 3500);
  const limited = await handleTemplate7PreparationAccount(accountRequest(rejectedToken), earlyEnv, ds, Date.now(), store);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("Retry-After"), "7");
  assert.equal(accountLogs.at(-1)?.resolution, "saved");

  // A saved 429 that has aged past its window must use the live guard.
  const expired = await handleTemplate7Prepare(request(true, "b0000000-0000-4000-8000-000000000006"), earlyEnv, at, queue);
  const expiredToken = new URL((await expired.json()).handoff_url).searchParams.get("t")!;
  ds.allowStart = async () => false;
  assert.equal((await handleTemplate7PreparationAccount(accountRequest(expiredToken, queued!.proof), earlyEnv, ds, Date.now(), store)).status, 202);
  t.mock.timers.setTime(at + 13_500);
  let liveChecks = 0;
  ds.allowStart = async () => { liveChecks++; return true; };
  ds.resolveAccount = async () => ({ username: "afterlimit", password: "secret", platform: "rey_de_ases", created: true });
  const afterLimit = await handleTemplate7PreparationAccount(accountRequest(expiredToken), earlyEnv, ds, Date.now(), store);
  assert.equal(afterLimit.status, 200);
  assert.equal(afterLimit.headers.get("Retry-After"), null);
  assert.equal((await afterLimit.json()).username, "afterlimit");
  assert.equal(liveChecks, 1);
  assert.equal(accountLogs.at(-1)?.resolution, "live");
  t.mock.timers.reset();

  // A temporary error from the issuer must release the job, not replay the
  // error to the gateway. Its request can finish the same attempt.
  const failureAttempt = "b0000000-0000-4000-8000-000000000005";
  const failed = await handleTemplate7Prepare(request(true, failureAttempt), earlyEnv, at, queue);
  const failedToken = new URL((await failed.json()).handoff_url).searchParams.get("t")!;
  ds.allowStart = async () => true;
  let transientAttempts = 0;
  ds.resolveAccount = async () => {
    if (++transientAttempts === 1) throw new Error("temporary provider error");
    return { username: "retried", password: "secret", platform: "rey_de_ases", created: true };
  };
  const failureAck = await handleTemplate7PreparationAccount(accountRequest(failedToken, queued!.proof), earlyEnv, ds, at, store);
  assert.equal(failureAck.status, 202);
  const retried = await handleTemplate7PreparationAccount(accountRequest(failedToken), earlyEnv, ds, at, store);
  assert.equal(retried.status, 200);
  assert.equal((await retried.json()).username, "retried");
  assert.equal(transientAttempts, 2);
  const failureLogs = accountLogs.filter(log => log.early_account_attempt_id === failureAttempt);
  assert.deepEqual(failureLogs.map(log => [log.stage, log.resolution, log.account_status]), [
    ["issuer", "live", 503], ["gateway", "live", 200],
  ]);

  // An issuer that stopped without finishing leaves only a brief lease. The
  // gateway claims the same job and an expired worker cannot overwrite it.
  const stopped = await handleTemplate7Prepare(request(true, "b0000000-0000-4000-8000-000000000004"), earlyEnv, at, queue);
  const stoppedToken = new URL((await stopped.json()).handoff_url).searchParams.get("t")!;
  ds.allowStart = async () => true;
  let takeoverCount = 0;
  ds.resolveAccount = async () => {
    takeoverCount++;
    return { username: "resumed", password: "secret", platform: "rey_de_ases", created: true };
  };
  const abandonedWorker = "a0000000-0000-4000-8000-000000000001";
  const takeoverStore: EarlyAccountStore = {
    ...store,
    async claim(job) {
      const abandoned = { ...job, worker: abandonedWorker, early: true };
      assert.deepEqual(await store.claim(abandoned), { state: "claimed" });
      assert.deepEqual((await db.query(
        "select lease_until <= clock_timestamp() + interval '12 seconds' as brief from public.template9_early_account_jobs where worker_id = $1", [abandonedWorker]
      )).rows, [{ brief: true }]);
      await db.query("update public.template9_early_account_jobs set lease_until = clock_timestamp() - interval '1 second' where job_key = $1", [job.key]);
      assert.equal(await store.renew(abandoned), false);
      const resumed = await store.claim(job);
      assert.equal(await store.finish(abandoned, "late result", false), false);
      return resumed;
    },
  };
  const takenOver = await handleTemplate7PreparationAccount(accountRequest(stoppedToken), earlyEnv, ds, at, takeoverStore);
  assert.equal(takenOver.status, 200);
  assert.equal((await takenOver.json()).username, "resumed");
  assert.equal(takeoverCount, 1);
});

test("failed account preparation preserves only validated diagnostics and Retry-After", async () => {
  const at = Date.now();
  const context = { flow_id: "99999999-9999-4999-8999-999999999999", landing_id: landingId, template: 7,
    telemetry_origin: "https://landing.panelbotadmin.com", started_at: at };
  const issued = await handleTemplate7Prepare(new Request("https://mkt.example.com/api/template7/prepare", {
    method: "POST", headers: { "Content-Type": "application/json", Cookie: `lb_cid=${deviceId}` },
    body: JSON.stringify({ ...payload, entry_funnel: context }),
  }), env, at);
  assert.equal(issued.status, 200);
  const token = new URL((await issued.json()).handoff_url).searchParams.get("t");
  const dependencies = deps(); dependencies.allowStart = async () => false;
  const incoming = () => new Request("https://mkt.example.com/api/template7/preparations/account", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.TEMPLATE7_PREPARATION_API_KEY}` },
    body: JSON.stringify({ token }),
  });
  const failed = await handleTemplate7PreparationAccount(incoming(), env, dependencies, at + 1000);
  assert.equal(failed.status, 429);
  assert.match(failed.headers.get("retry-after") || "", /^\d+$/);
  const text = await failed.text();
  assert.deepEqual(JSON.parse(text).entry_funnel, context);
  assert.doesNotMatch(text, /Martin|secret|password|p1\./);
});

test("diagnostic context follows the confirmed account handoff; invalid context never blocks entry", async () => {
  const at = Date.now();
  const context = { flow_id: "99999999-9999-4999-8999-999999999999", landing_id: landingId, template: 7,
    telemetry_origin: "https://landing.panelbotadmin.com", started_at: at,
    attempt_id: "b0000000-0000-4000-8000-000000000001", attempt_number: 1 };
  const gatewayHeaders = {
    "x-entry-flow-id": "a0000000-0000-4000-8000-000000000001",
    "x-entry-attempt-id": "a0000000-0000-4000-8000-000000000002",
    "x-entry-request-id": "a0000000-0000-4000-8000-000000000003",
  };
  for (const candidate of [context, { ...context, landing_id: ownerId }, { ...context, telemetry_origin: "https://evil.test" }]) {
    const issued = await handleTemplate7Prepare(new Request("https://mkt.example.com/api/template7/prepare", {
      method: "POST", headers: { "Content-Type": "application/json", Cookie: `lb_cid=${deviceId}` },
      body: JSON.stringify({ ...payload, entry_funnel: candidate }),
    }), env, at);
    assert.equal(issued.status, 200);
    const token = new URL((await issued.json()).handoff_url).searchParams.get("t");
    const dependencies = deps(); let captured: unknown;
    const allowStart = dependencies.allowStart;
    dependencies.allowStart = async (...args) => {
      for (const [name, expected] of Object.entries(gatewayHeaders)) {
        assert.equal(args[0].headers.get(name), expected);
      }
      return allowStart(...args);
    };
    const resolveAccount = dependencies.resolveAccount;
    dependencies.resolveAccount = async input => {
      assert.equal(input.request_id, gatewayHeaders["x-entry-request-id"]);
      return resolveAccount(input);
    };
    dependencies.createHandoff = async (_provider,_advisor,_device, _player, account,_skin,_promo,entryFunnel) => {
      assert.equal(account.username,"player"); captured = entryFunnel;
      return { handoff_url:"https://gateway.example.com/start?t=handoff",expires_at:"2026-10-30T23:59:59Z",binding_created:false };
    };
    const response = await handleTemplate7PreparationAccount(new Request("https://mkt.example.com/api/template7/preparations/account", {
      method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${env.TEMPLATE7_PREPARATION_API_KEY}`,...gatewayHeaders},body:JSON.stringify({token}),
    }),env,dependencies,at+1000);
    assert.equal(response.status,200);
    const body=await response.json();
    assert.equal(body.username,"player");
    assert.deepEqual(captured,candidate===context?{...context,account_kind:"existing"}:undefined);
    assert.deepEqual(body.entry_funnel,candidate===context?{...context,account_kind:"existing"}:undefined);
  }
});

test("prepare responde de inmediato con un pase opaco y complete conserva identidad", async () => {
  const token = await prepareToken();
  const response = await handleTemplate7PreparationComplete(new Request("https://mkt.example.com/api/template7/preparations/complete", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.TEMPLATE7_PREPARATION_API_KEY}` },
    body: JSON.stringify({ token }),
  }), env, deps(), now + 1000);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { handoff_url: "https://gateway.example.com/start?t=handoff" });
});

test("cold account carries the full legacy timings and optional provider detail across the private boundary", async () => {
  const token = await prepareToken();
  const dependencies = deps();
  const resolve = dependencies.resolveAccount;
  dependencies.resolveAccount = async input => ({
    ...await resolve(input),
    created: true,
    provisionTiming: "atrio_provider_create;dur=1173.4, atrio_manager_lookup;dur=13.8, atrio_provider_configuration;dur=0.1, atrio_manager_authentication;dur=52.4, atrio_player_create;dur=1120.5",
  });
  const response = await handleTemplate7PreparationAccount(new Request("https://issuer.test/account", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.TEMPLATE7_PREPARATION_API_KEY}` },
    body: JSON.stringify({ token }),
  }), env, dependencies, now + 1000);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Server-Timing") || "", /^t7-account;dur=\d+;desc="created".*, atrio_provider_create;dur=1173$/);
  assert.equal(response.headers.get("X-Entry-Provision-Timing"), "atrio_manager_lookup;dur=14, atrio_provider_configuration;dur=0, atrio_manager_authentication;dur=52, atrio_player_create;dur=1121");
});

test("only a new T7/T9 account with published credentials mode can show its password before login", async () => {
  const token = await prepareToken();
  for (const [template, policy, draftMode, created, expected] of [
    [7, "credentials", "credentials", true, true], [9, "credentials", "credentials", true, true],
    [8, "credentials", "credentials", true, false], [7, "direct", "credentials", true, false],
    [7, "credentials", "direct", true, false], [7, undefined, "credentials", true, false],
    [9, "credentials", "credentials", false, false],
    [9, "credentials_manual", "credentials_manual", true, true],
    [9, "credentials_manual", "credentials_manual", false, false],
    [9, "direct", "direct", true, false],
  ] as const) {
    const ds = deps();
    const originalLanding = ds.db.landing;
    ds.db.landing = async id => {
      const row = (await originalLanding(id))!;
      return { ...row, config: { ...(row.config as object), template: template === 9 ? "template9" : "template7", gatewayEntry: { mode: draftMode, seconds: 4 } },
        landing_config: { layout: { template }, ...(policy ? { gatewayEntry: { mode: policy, seconds: 4 } } : {}) } };
    };
    const account = ds.resolveAccount;
    ds.resolveAccount = async input => ({ ...await account(input), created });
    const handoff = ds.createHandoff;
    ds.createHandoff = async (...args) => {
      assert.equal(args[9] === true, expected);
      assert.equal(args[8]?.template9Created, template === 9 && expected ? true : undefined);
      if (created && draftMode === "credentials_manual") assert.deepEqual(args[8], {
        enabled: false, seconds: 4, continueButtonEnabled: true, template9Created: true,
      });
      assert.equal(args[10], !created && template === 9 ? true : undefined);
      if (!created) assert.deepEqual(args[8], { enabled: false, continueButtonEnabled: false, seconds: 4 });
      return handoff(...args);
    };
    const result = await handleTemplate7PreparationAccount(new Request("https://issuer.test/account", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.TEMPLATE7_PREPARATION_API_KEY}` },
      body: JSON.stringify({ token }),
    }), env, ds, now + 1000);
    assert.equal(result.status, 200);
    assert.equal(result.headers.get("cache-control"), "no-store");
    const body = await result.json();
    assert.equal(body.account_created, created);
    assert.equal(body.username, "player");
    assert.equal(body.password, expected ? "secret" : undefined);
    assert.ok(!body.handoff_url.includes("secret"));
  }
});

test("account finaliza en el mismo viaje y finalize compatible no duplica la vinculación", async () => {
  const token = await prepareToken();
  const trace = { links: 0, handoffs: 0 };
  const dependencies = deps(trace);
  const account = await handleTemplate7PreparationAccount(new Request("https://mkt.example.com/api/template7/preparations/account", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.TEMPLATE7_PREPARATION_API_KEY}` },
    body: JSON.stringify({ token }),
  }), env, dependencies, now + 1000);

  assert.equal(account.status, 200);
  assert.match(account.headers.get("Server-Timing") || "", /^t7-account;dur=\d+;desc="recovered", t7-identity;dur=\d+, t7-link;dur=\d+, t7-handoff;dur=\d+, t7-finalize;dur=\d+, t7-total;dur=\d+$/);
  const rawAccount = await account.text();
  assert.doesNotMatch(rawAccount, /secret|password|clave/i);
  const accountBody = JSON.parse(rawAccount) as { username: string; continuation_token: string };
  assert.equal(accountBody.username, "player");
  assert.equal(Object.hasOwn(accountBody, "handoff_url"), true);
  assert.match(accountBody.continuation_token, /^c1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  assert.doesNotMatch(accountBody.continuation_token, /player|secret/i);
  assert.deepEqual(trace, { links: 1, handoffs: 1 });

  const finalize = await handleTemplate7PreparationFinalize(new Request("https://mkt.example.com/api/template7/preparations/finalize", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.TEMPLATE7_PREPARATION_API_KEY}` },
    body: JSON.stringify({ continuation_token: accountBody.continuation_token }),
  }), env, dependencies, now + 2000);
  assert.equal(finalize.status, 200);
  assert.deepEqual(await finalize.json(), { handoff_url: "https://gateway.example.com/start?t=handoff", username: "player" });
  assert.deepEqual(trace, { links: 1, handoffs: 1 });
});

test("renewing an expired pass preserves the account and never resolves or provisions a player again", async () => {
  const token = await prepareToken();
  const trace = { links: 0, handoffs: 0 }, dependencies = deps(trace);
  const readLanding = dependencies.db.landing;
  dependencies.db.landing = async id => {
    const row = (await readLanding(id))!;
    return { ...row, config: { ...(row.config as object), gatewayEntry: { mode: "credentials", seconds: 9 } } };
  };
  const account = await handleTemplate7PreparationAccount(new Request("https://mkt.example.com/api/template7/preparations/account", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.TEMPLATE7_PREPARATION_API_KEY}` },
    body: JSON.stringify({token}),
  }), env, dependencies, now + 1000);
  const {continuation_token} = await account.json() as {continuation_token:string};
  dependencies.resolvePlayer = async () => { throw Error("must not resolve another identity"); };
  dependencies.resolveAccount = async () => { throw Error("must not create another account"); };
  dependencies.createHandoff = async (_provider, _advisor, _device, player, selected, _skin, _promo, _funnel, entryWait) => {
    assert.equal(player.player_id, playerId); assert.equal(player.player_provider_account_id, providerAccountId);
    assert.equal(selected.username, "player"); trace.handoffs++;
    assert.deepEqual(entryWait, { enabled: true, seconds: 9, continueButtonEnabled: true });
    return {handoff_url:"https://gateway.example.com/start?t=fresh-pass",expires_at:"2026-10-29T23:00:00Z",binding_created:false};
  };
  const renewed = await handleTemplate7PreparationFinalize(new Request("https://mkt.example.com/api/template7/preparations/finalize", {
    method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${env.TEMPLATE7_PREPARATION_API_KEY}`},
    body:JSON.stringify({continuation_token,renew_handoff:true}),
  }), env, dependencies, now + 2000);
  assert.equal(renewed.status,200);
  assert.deepEqual(await renewed.json(),{handoff_url:"https://gateway.example.com/start?t=fresh-pass",username:"player"});
  assert.deepEqual(trace,{links:2,handoffs:2});
});

test("renewal logs the current physical request instead of replaying the account request trace", async () => {
  const token = await prepareToken(), logs: string[] = [], original = console.info;
  console.info = (value: string) => { logs.push(value); };
  try {
    const account = await handleTemplate7PreparationAccount(new Request("https://mkt.example.com/api/template7/preparations/account", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.TEMPLATE7_PREPARATION_API_KEY}`, "x-entry-request-id": clientId }, body: JSON.stringify({ token }),
    }), env, deps(), now + 1000);
    const { continuation_token } = await account.json();
    assert.ok(logs.some(value => JSON.parse(value).request_id === clientId));
    logs.length = 0;
    const renewed = await handleTemplate7PreparationFinalize(new Request("https://mkt.example.com/api/template7/preparations/finalize", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.TEMPLATE7_PREPARATION_API_KEY}`, "x-entry-request-id": advisorId }, body: JSON.stringify({ continuation_token, renew_handoff: true }),
    }), env, deps(), now + 2000);
    assert.equal(renewed.status, 200);
    assert.ok(logs.length > 0); assert.ok(logs.every(value => JSON.parse(value).request_id === advisorId));
    assert.doesNotMatch(logs.join(""), /secret|password|username|Martin/);
  } finally { console.info = original; }
});

test("finalize and renewal ignore unrelated parameters while preserving the signed account and strict access fields", async () => {
  const token = await prepareToken();
  for (const suffix of ["&ef=e1.diagnostic", "&ef=e1.one&ef=e1.two", "&fbclid=foreign", "&new_meta_field=x&new_meta_field=y&provider=evil&advisor_id=foreign&return_to=https://evil.test", "#unexpected"]) {
    const valid = !suffix.includes('ef=e1.two') && !suffix.startsWith('#');
    const dependencies = deps();
    let handoffs = 0;
    dependencies.createHandoff = async () => {
      handoffs++;
      return { handoff_url: `https://gateway.example.com/start?t=pass-${handoffs}${suffix}`, expires_at: "2026-10-30T23:59:59Z", binding_created: false };
    };
    const account = await handleTemplate7PreparationAccount(new Request("https://mkt.example.com/api/template7/preparations/account", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.TEMPLATE7_PREPARATION_API_KEY}` },
      body: JSON.stringify({ token }),
    }), env, dependencies, now + 1000);
    assert.equal(account.status, 200);
    const { continuation_token } = await account.json();
    dependencies.resolvePlayer = async () => { throw Error("must preserve player"); };
    dependencies.resolveAccount = async () => { throw Error("must preserve account"); };
    for (const renew_handoff of [false, true]) {
      const response = await handleTemplate7PreparationFinalize(new Request("https://mkt.example.com/api/template7/preparations/finalize", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.TEMPLATE7_PREPARATION_API_KEY}` },
        body: JSON.stringify({ continuation_token, renew_handoff }),
      }), env, dependencies, now + 2000);
      if (valid) {
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), { handoff_url: `https://gateway.example.com/start?t=pass-${renew_handoff ? 2 : 1}${suffix === '&ef=e1.diagnostic' ? suffix : ''}`, username: "player" });
      } else assert.equal(response.status, 410);
    }
    assert.equal(handoffs, valid ? 2 : 1);
  }
});

test("stage timings preserve parallel link and handoff work and never expose identity or credentials", { timeout: 1000 }, async () => {
  const token = await prepareToken();
  const dependencies = deps();
  dependencies.resolveContext = async () => ({
    status: "ok",
    landing: (await dependencies.db.landing(landingId))!,
    provider: "rey_de_ases",
    advisor: (await dependencies.db.advisor(clientId))!,
  });
  let releaseLink!: () => void;
  const handoffStarted = new Promise<void>(resolve => { releaseLink = resolve; });
  const originalLink = dependencies.linkProviderAccount;
  const originalHandoff = dependencies.createHandoff;
  let links = 0, handoffs = 0;
  dependencies.linkProviderAccount = async (...args) => {
    links++;
    await handoffStarted;
    return originalLink(...args);
  };
  dependencies.createHandoff = async (...args) => {
    handoffs++;
    releaseLink();
    return originalHandoff(...args);
  };
  const response = await handleTemplate7PreparationAccount(new Request("https://mkt.example.com/api/template7/preparations/account", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.TEMPLATE7_PREPARATION_API_KEY}` },
    body: JSON.stringify({ token }),
  }), env, dependencies, now + 1000);
  assert.equal(response.status, 200);
  assert.equal(links, 1);
  assert.equal(handoffs, 1);
  const timing = response.headers.get("Server-Timing") || "";
  assert.match(timing, /^t7-account;dur=\d+;desc="recovered", t7-context;dur=\d+, t7-identity;dur=\d+, t7-link;dur=\d+, t7-handoff;dur=\d+, t7-finalize;dur=\d+, t7-total;dur=\d+$/);
  assert.doesNotMatch(timing, /player|secret|gera|11111111|33333333/);
});

test("account y finalize protegen autenticacion, integridad y vencimiento", async () => {
  const token = await prepareToken();
  const unauthorized = await handleTemplate7PreparationAccount(new Request("https://mkt.example.com/api/template7/preparations/account", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer wrong" },
    body: JSON.stringify({ token }),
  }), env, deps(), now + 1000);
  assert.equal(unauthorized.status, 401);

  const account = await handleTemplate7PreparationAccount(new Request("https://mkt.example.com/api/template7/preparations/account", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.TEMPLATE7_PREPARATION_API_KEY}` },
    body: JSON.stringify({ token }),
  }), env, deps(), now + 1000);
  const { continuation_token: continuationToken } = await account.json() as { continuation_token: string };
  const tamperIndex = Math.floor(continuationToken.length / 2);
  const tampered = continuationToken.slice(0, tamperIndex) +
    (continuationToken[tamperIndex] === "a" ? "b" : "a") + continuationToken.slice(tamperIndex + 1);
  const finalize = (candidate: string, instant: number) => handleTemplate7PreparationFinalize(
    new Request("https://mkt.example.com/api/template7/preparations/finalize", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.TEMPLATE7_PREPARATION_API_KEY}` },
      body: JSON.stringify({ continuation_token: candidate }),
    }), env, deps(), instant,
  );
  assert.equal((await finalize(tampered, now + 2000)).status, 410);
  assert.equal((await finalize(continuationToken, now + 302_000)).status, 410);
});

test("complete rechaza autenticacion, adulteracion y vencimiento", async () => {
  const token = await prepareToken();
  const call = (candidate: string, authorization: string, instant: number) => handleTemplate7PreparationComplete(
    new Request("https://mkt.example.com/api/template7/preparations/complete", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: authorization },
      body: JSON.stringify({ token: candidate }),
    }), env, deps(), instant,
  );
  assert.equal((await call(token, "Bearer wrong", now + 1000)).status, 401);
  const tamperIndex = Math.floor(token.length / 2);
  const tampered = token.slice(0, tamperIndex) + (token[tamperIndex] === "a" ? "b" : "a") + token.slice(tamperIndex + 1);
  assert.equal((await call(tampered, `Bearer ${env.TEMPLATE7_PREPARATION_API_KEY}`, now + 1000)).status, 410);
  assert.equal((await call(token, `Bearer ${env.TEMPLATE7_PREPARATION_API_KEY}`, now + 301_000)).status, 410);
});

test("prepare valida formato y fija lb_cid HttpOnly cuando falta", async () => {
  const invalid = await handleTemplate7Prepare(new Request("https://mkt.example.com/api/template7/prepare", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...payload, name: "" }),
  }), env, now);
  assert.equal(invalid.status, 400);
  assert.match(invalid.headers.get("Set-Cookie") || "", /^lb_cid=[0-9a-f-]+; Max-Age=63072000; Path=\/; HttpOnly;/);
});

test("prepare dirige Ganamos+ a su dominio y conserva el origen general de Multi Skin", async () => {
  const response = await handleTemplate7Prepare(new Request("https://mkt.example.com/api/template7/prepare", {
    method: "POST", headers: { "Content-Type": "application/json", Cookie: `lb_cid=${deviceId}` },
    body: JSON.stringify({ ...payload, attribution: { target_provider: "multi_skin", skin_code: "ganamos_plus" } }),
  }), { ...env, MULTI_SKIN_GATEWAY_ORIGIN: "https://shared.example.workers.dev", GANAMOS_PLUS_GATEWAY_ORIGIN: "https://ganamosnet.global" }, now);
  assert.equal(response.status, 200);
  const body = await response.json() as { handoff_url: string };
  assert.equal(new URL(body.handoff_url).origin, "https://ganamosnet.global");
});

test("prepare dirige ganamos_net exclusivamente al gateway configurado", async () => {
  const response = await handleTemplate7Prepare(new Request("https://mkt.example.com/api/template7/prepare", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: `lb_cid=${deviceId}` },
    body: JSON.stringify({ ...payload, attribution: { target_provider: "ganamos_net" } }),
  }), {
    ...env,
    GANAMOS_NET_GATEWAY_ORIGIN: "https://ganamos-net.example.com",
  }, now);
  assert.equal(response.status, 200);
  const body = await response.json() as { handoff_url: string };
  assert.equal(new URL(body.handoff_url).origin, "https://ganamos-net.example.com");
});

test("Bet30 preparation uses the generic gateway and carries only a cosmetic skin hint", async () => {
  const response = await handleTemplate7Prepare(new Request("https://mkt.example.com/api/template7/prepare", {
    method: "POST", headers: { "Content-Type": "application/json", Cookie: `lb_cid=${deviceId}` },
    body: JSON.stringify({ ...payload, attribution: { target_provider: "multi_skin", skin_code: "bet30" } }),
  }), { ...env, MULTI_SKIN_GATEWAY_ORIGIN: "https://shared.example.workers.dev", GANAMOS_PLUS_GATEWAY_ORIGIN: "https://plus.example" }, now);
  assert.equal(response.status, 200);
  const url = new URL((await response.json()).handoff_url);
  assert.equal(url.origin, 'https://shared.example.workers.dev');
  assert.equal(url.searchParams.get('skin'), 'bet30');
  assert.match(url.searchParams.get('t') || '', /^p1\./);
  assert.equal(url.searchParams.size, 2);
});

test("early wallet requires a confirmed new T9 account, enabled branch and authenticated continuation", async () => {
  const at = Date.now();
  const makeRequest = (body: object, secret = env.TEMPLATE7_PREPARATION_API_KEY) => new Request("https://issuer.test/private", {
    method: "POST", headers: {"Content-Type":"application/json", Cookie:`lb_cid=${deviceId}`, Authorization:`Bearer ${secret}`},
    body: JSON.stringify(body),
  });
  const wallet = {cbu:"0000000000000000000001",holder:"Test",alias:null,revision:"2"};
  for (const [mask,cohort,created,eligible] of [
    [7,"v1-7-6",true,true], [7,"v1-7-0",true,false], [7,"v1-7-6",false,false], [0,"v1-7-6",true,false], [4,"v1-7-6",true,false],
  ] as const) {
    const d = deps();
    const original = d.db.landing;
    d.db.landing = async (...args) => {
      const base = await original(...args);
      return base && {...base,config:{template:"template9",ctaDestination:"atrio",targetProvider:"rey_de_ases"},landing_config:{layout:{template:9},entryExperimentMask:mask}};
    };
    const resolve = d.resolveAccount;
    d.resolveAccount = async input => ({...await resolve(input),created});
    const resolvePlayer = d.resolvePlayer;
    d.resolvePlayer = async input => ({...await resolvePlayer(input), manager_connection_id: ownerId});
    let safariHandoff = false;
    const createHandoff = d.createHandoff;
    d.createHandoff = async (...args) => {
      safariHandoff = args[11] === true;
      return createHandoff(...args);
    };
    const issued = await handleTemplate7Prepare(makeRequest({...payload,experiment_cohort:cohort}), env, at);
    const token = new URL((await issued.json()).handoff_url).searchParams.get("t");
    const result = await handleTemplate7PreparationAccount(makeRequest({token}),env,d,at+1);
    assert.equal(result.status,200);
    const body = await result.json();
    assert.equal(body.entry_experiment?.early_bank === true,eligible);
    const expectsSafari = mask === 7 && cohort === "v1-7-6";
    assert.equal(body.entry_experiment?.safari_tap === true, expectsSafari);
    assert.equal(safariHandoff, expectsSafari);
    let reads = 0;
    const lookup = async (id: string) => {assert.equal(id,landingId);reads++;return wallet;};
    const claims = {continuation_token:body.continuation_token};
    assert.equal((await handleTemplate7PreparationWallet(makeRequest(claims,"wrong"),env,lookup,at+2)).status,401);
    assert.equal((await handleTemplate7PreparationWallet(makeRequest({continuation_token:"invalid"}),env,lookup,at+2)).status,410);
    const opened = await handleTemplate7PreparationWallet(makeRequest(claims),env,lookup,at+2);
    assert.equal(opened.status,200);
    assert.deepEqual(await opened.json(),{wallet:eligible?wallet:null});
    assert.equal(reads,eligible?1:0);
    assert.ok(!JSON.stringify(body).includes(wallet.cbu));
  }
});

test("PBAdmin early wallet accepts a positive numeric revision and reads the new destination again before copy", async (t) => {
  const originalOrigin = process.env.INTERNAL_CHAT_ORIGIN;
  const originalSecret = process.env.INTERNAL_CHAT_PLAYER_RESOLVE_KEY;
  process.env.INTERNAL_CHAT_ORIGIN = "https://chat.example.com";
  process.env.INTERNAL_CHAT_PLAYER_RESOLVE_KEY = "test-wallet-read";
  t.after(() => {
    if (originalOrigin === undefined) delete process.env.INTERNAL_CHAT_ORIGIN; else process.env.INTERNAL_CHAT_ORIGIN = originalOrigin;
    if (originalSecret === undefined) delete process.env.INTERNAL_CHAT_PLAYER_RESOLVE_KEY; else process.env.INTERNAL_CHAT_PLAYER_RESOLVE_KEY = originalSecret;
  });
  const connectionId = "99999999-9999-4999-8999-999999999999";
  const player = { advisor_id: advisorId, advisor_slug: "test", player_id: playerId, device_id: deviceId,
    created: true, player_provider_account_id: providerAccountId, target_provider: "rey_de_ases" as const,
    provider_account_created: true, manager_connection_id: connectionId };
  let version = 1;
  let activeConnection = connectionId;
  const cbu = () => String(version).padStart(22, "0");
  t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    assert.equal(init.cache, "no-store");
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer test-wallet-read");
    if (url.pathname.endsWith("/configuration"))
      return Response.json({mode:"fixed",destinations:[{connection_id:activeConnection}]});
    assert.equal(url.pathname, "/api/gateway/players/early-wallet");
    assert.equal(JSON.parse(String(init.body)).player_provider_account_id, providerAccountId);
    return Response.json({wallet:{cbu:cbu(),holder:"Test",alias:null,revision:version}});
  });
  assert.deepEqual(await readEarlyWallet(landingId, player), {cbu:cbu(),holder:"Test",alias:null,revision:"1"});
  version = 2;
  assert.deepEqual(await readEarlyWallet(landingId, player), {cbu:cbu(),holder:"Test",alias:null,revision:"2"});
  version = 0;
  assert.equal(await readEarlyWallet(landingId, player), null);
  version = 3; activeConnection = providerAccountId;
  assert.equal(await readEarlyWallet(landingId, player), null);
});
