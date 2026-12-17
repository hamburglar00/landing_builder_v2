import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { once } from "node:events";
import { handleReyStart, type StartDependencies } from "../lib/reyDeAses/start.server";
import { api2Readiness, createProviderHandoff, gatewayReadiness, linkInternalChatProviderAccount, preparePlayerConnection, resolveInternalChatPlayer, resolveTargetAccount } from "../lib/reyDeAses/integrations.server";
import type { ResolvedPlayer } from "../lib/reyDeAses/contracts";
import type { TargetProvider } from "../lib/landing/types";

const landingId = "11111111-1111-4111-8111-111111111111";
const clientId = "22222222-2222-4222-8222-222222222222";
const advisorId = "33333333-3333-4333-8333-333333333333";
const deviceId = "44444444-4444-4444-8444-444444444444";
const playerId = "55555555-5555-4555-8555-555555555555";
const providerAccountId = "88888888-8888-4888-8888-888888888888";
const multiSkinAccountId = "99999999-9999-4999-8999-999999999999";
const ownerId = "66666666-6666-4666-8666-666666666666";
const demoDeviceId = "77777777-7777-4777-8777-777777777777";

test("internal account statistics record only confirmed new accounts for all four providers", async () => {
  for (const provider of ["rey_de_ases", "ases_del_norte", "ganamos_net", "multi_skin"] as const) {
    for (const created of [true, false]) {
      const { deps } = dependencies(null, provider);
      const original = deps.resolveAccount;
      deps.resolveAccount = async input => ({ ...await original(input), created });
      const outcomes: Parameters<NonNullable<StartDependencies["recordAccountCreated"]>>[0][] = [];
      deps.recordAccountCreated = outcome => { outcomes.push(outcome); };
      const start = request(validPayload);
      const response = await handleReyStart(start, deps);
      assert.equal(response.status, 200);
      assert.equal(outcomes.length, created ? 1 : 0);
      if (created) {
        const { meta, ...outcome } = outcomes[0];
        assert.deepEqual(outcome, { userId: ownerId, landingId, promoCode: "LP-a1b2",
          providerAccountId: provider === "multi_skin" ? multiSkinAccountId : providerAccountId, agencyId: 272 });
        assert.equal(meta?.request, start);
        assert.equal(meta?.landing.id, landingId);
        assert.equal(meta?.landing.user_id, ownerId);
        assert.deepEqual(meta?.landing.landing_config, { layout: { template: 7 } });
      }
    }
  }
});

test("statistics failure does not prevent normal account handoff or expose credentials", async () => {
  const { deps } = dependencies();
  const original = deps.resolveAccount;
  deps.resolveAccount = async input => ({ ...await original(input), created: true });
  deps.recordAccountCreated = () => { throw new Error("statistics unavailable"); };
  assert.equal((await handleReyStart(request(validPayload), deps)).status, 200);
});

function resolvedPlayer(provider: TargetProvider = "rey_de_ases", resolvedDeviceId = deviceId): ResolvedPlayer {
  return {
    manager_id: 1035, agency_id:272, advisor_id: advisorId, advisor_slug: "gera", player_id: playerId, device_id: resolvedDeviceId,
    created: true, player_provider_account_id: provider === "multi_skin" ? multiSkinAccountId : providerAccountId,
    target_provider: provider, provider_account_created: true,
  };
}

const validPayload = {
  landing_id: landingId, landing_slug: "landing-7", name: "Martín",
  atrio_client_id: clientId, advisor_id: advisorId, advisor_slug: "gera", promo_code: "LP-a1b2",
  attribution: { utm_campaign: "campana", fbp: "fb.1.123.abc" },
};

test("entry presentation comes only from the saved landing; old landings retain global fallback", async () => {
  for (const policy of [undefined, { mode: "direct", seconds: 4 }, { mode: "credentials", seconds: 9 }, { mode: "credentials", seconds: 100 }]) {
    const { deps } = dependencies(), read = deps.db.landing, create = deps.createHandoff;
    deps.db.landing = async id => {
      const row = (await read(id))!;
      return { ...row, config: { ...(row.config as object), ...(policy ? { gatewayEntry: policy } : {}) } };
    };
    const seen: unknown[] = [];
    deps.createHandoff = async (...args) => { seen.push(args[8]); return create(...args); };
    const response = await handleReyStart(request(validPayload), deps);
    assert.equal(response.status, 200);
    assert.deepEqual(seen, [policy && policy.seconds <= 60 ? {
      enabled: policy.mode === "credentials", seconds: policy.seconds, continueButtonEnabled: policy.mode === "credentials",
    } : undefined]);
  }
  const { deps } = dependencies();
  const create = deps.createHandoff, seen: unknown[] = [];
  deps.createHandoff = async (...args) => { seen.push(args[8]); return create(...args); };
  const response = await handleReyStart(request({ ...validPayload, gatewayEntry: { mode: "credentials", seconds: 60 } }), deps);
  assert.equal(response.status, 200); assert.deepEqual(seen, [undefined]);
});

test("Template 8 resolves the saved card skin for account preparation and signed handoff", async () => {
  const { deps } = dependencies(null, "multi_skin");
  const read = deps.db.landing;
  deps.db.landing = async id => {
    const row = (await read(id))!;
    return { ...row, config:{ template:"template8",ctaDestination:"atrio",gatewayEntry:{mode:"credentials",seconds:4},multiSkinCode:"ganamos_plus",template8Cover:{cardCount:2,cards:[{targetProvider:"multi_skin",multiSkinCode:"ganamos_plus"},{targetProvider:"multi_skin",multiSkinCode:"bet30"}]} } };
  };
  const skins: unknown[] = [];
  deps.resolveAccount = async input => {
    skins.push(input.skin_code);
    return { username:"secret-user",password:"secret-pass",platform:"multi_skin",created:true };
  };
  const handoff = deps.createHandoff;
  deps.createHandoff = async (...args) => {
    skins.push(args[5]);
    assert.equal(args[3].target_provider, "multi_skin");
    assert.deepEqual(args[8], { enabled: true, seconds: 4, continueButtonEnabled: true });
    return handoff(...args);
  };
  const response = await handleReyStart(request({...validPayload,card_index:2,attribution:{skin_code:"jugamos"}}), deps);
  assert.equal(response.status, 200);
  assert.deepEqual(skins, ["bet30","bet30"]);
});

function request(payload: unknown, headers: Record<string, string> = {}): Request {
  return new Request("https://example.com/api/rey-de-ases/start", {
    method: "POST", headers: { "Content-Type": "application/json", Cookie: `lb_cid=${deviceId}`, ...headers }, body: JSON.stringify(payload),
  });
}

function dependencies(status: ReturnType<StartDependencies["api2Status"]> = null, provider: unknown = "rey_de_ases") {
  const calls: string[] = [];
  const deps: StartDependencies = {
    db: {
      async landing(id) { calls.push("landing"); return id === landingId ? {
        id: landingId, name: "landing-7", user_id: ownerId, workspace_currency: "ARS",
        config: {
          template: "template7", ctaDestination: "atrio", targetProvider: provider,
          ...(provider === "multi_skin" ? { multiSkinCode: "ganamos_plus" } : {}),
        }, landing_config: { layout: { template: 7 } },
      } : null; },
      async blocked() { calls.push("plan"); return false; },
      async assignment(id, selectedClient) { calls.push("assignment"); return id === landingId && selectedClient === clientId
        ? { landing_id: landingId, atrio_client_id: clientId, user_id: ownerId } : null; },
      async advisor(id) { calls.push("advisor"); return id === clientId
        ? { id: clientId, user_id: ownerId, workspace_currency: "ARS", slug: "gera", atrio_id: advisorId } : null; },
    },
    api2Status() { calls.push("api2-readiness"); return status; },
    gatewayStatus(targetProvider) { calls.push("gateway-readiness:" + targetProvider); return null; },
    async allowStart() { calls.push("rate-limit"); return true; },
    async resolvePlayer(input) {
      calls.push("internal-chat");
      assert.equal(input.advisor.advisorId, advisorId);
      assert.equal(input.deviceId, deviceId);
      assert.equal(input.targetProvider, provider ?? "rey_de_ases");
      assert.equal(input.name, "Martín");
      assert.deepEqual({ landingId: input.landingId, landingSlug: input.landingSlug, promoCode: input.promoCode },
        { landingId, landingSlug: "landing-7", promoCode: "LP-a1b2" });
      return resolvedPlayer(input.targetProvider, input.deviceId);
    },
    async resolveAccount(accountRequest) {
      calls.push("api2");
      assert.deepEqual(accountRequest, {
        manager_id:1035, agency_id:272, external_user_id: playerId, name: "Martín", target_provider: provider,
        advisor_id: advisorId, advisor_slug: "gera",
        ...(provider === "multi_skin" ? { skin_code: "ganamos_plus" } : {}),
      });
      return { username: "secret-user", password: "secret-pass", platform: provider as TargetProvider, created: true };
    },
    async linkProviderAccount(_advisor, player, account) {
      calls.push("internal-chat-link");
      assert.equal(player.player_provider_account_id, provider === "multi_skin" ? multiSkinAccountId : providerAccountId);
      assert.ok(account.username);
      return {
        player_provider_account_id: player.player_provider_account_id,
        target_provider: player.target_provider,
        provider_username: account.username,
        provider_external_account_id: account.externalAccountId ?? null,
      };
    },
    async createHandoff(targetProvider, advisor, incomingDeviceId, player, account, _skinCode, promoCode) {
      calls.push("gateway");
      assert.equal(targetProvider, provider ?? "rey_de_ases");
      assert.equal(advisor.advisorSlug, "gera");
      assert.equal(incomingDeviceId, deviceId);
      assert.equal(player.player_id, playerId);
      assert.equal(player.player_provider_account_id, targetProvider === "multi_skin" ? multiSkinAccountId : providerAccountId);
      assert.equal(account.password, "secret-pass");
      assert.equal(promoCode, "LP-a1b2");
      return { handoff_url: "https://gateway.example.com/start?t=token", expires_at: "2026-10-08T12:00:00Z", binding_created: true };
    },
  };
  return { deps, calls };
}

test("profile analytics snapshot uses saved Template 7/9 settings for all four providers", async () => {
  for (const provider of ["rey_de_ases", "ases_del_norte", "ganamos_net", "multi_skin"] as const)
    for (const template of ["template7", "template9"] as const) for (const enabled of [true, false]) {
      const { deps } = dependencies(null, provider), read = deps.db.landing;
      deps.db.landing = async id => {
        const row = (await read(id))!;
        return { ...row, config: { ...(row.config as Record<string, unknown>), template, template7WhatsappEnabled: enabled }, landing_config: { layout: { template: template === "template9" ? 9 : 7 } } };
      };
      const resolve = deps.resolvePlayer;
      deps.resolvePlayer = async input => { assert.equal(input.whatsappRequested, enabled); return resolve(input); };
      assert.equal((await handleReyStart(request(validPayload), deps)).status, 200);
    }
});

test("a browser cannot supply a trusted profile analytics snapshot", async () => {
  const { deps } = dependencies();
  const resolve = deps.resolvePlayer;
  deps.resolvePlayer = async input => { assert.equal(input.whatsappRequested, false); return resolve(input); };
  assert.equal((await handleReyStart(request({ ...validPayload, whatsapp_requested: true }), deps)).status, 200);
});

test("start rechaza formato, tipo y tamaño inválidos antes de consultar la base", async () => {
  const { deps, calls } = dependencies();
  for (const payload of [{ ...validPayload, name: " " }, { ...validPayload, landing_id: "invalid" }, { ...validPayload, advisor_id: "invalid" }]) {
    const result = await handleReyStart(request(payload), deps);
    assert.equal(result.status, 400);
  }
  assert.equal((await handleReyStart(request(validPayload, { "Content-Type": "text/plain" }), deps)).status, 415);
  assert.equal((await handleReyStart(request(validPayload, { Origin: "https://evil.example" }), deps)).status, 403);
  assert.equal((await handleReyStart(request({ ...validPayload, promo_code: "x".repeat(5000) }), deps)).status, 413);
  assert.deepEqual(calls, []);
});

test("WhatsApp argentino se normaliza y un valor invalido no bloquea el start", async () => {
  for (const [phone, expected] of [["011 15-2345-6789", "5491123456789"], ["numero-invalido", undefined]] as const) {
    const { deps } = dependencies();
    const originalResolve = deps.resolvePlayer;
    deps.resolvePlayer = async (input) => {
      assert.equal(input.phone, expected);
      return originalResolve(input);
    };
    const result = await handleReyStart(request({ ...validPayload, phone }), deps);
    assert.equal(result.status, 200);
  }
});

test("start verifica en servidor landing, plan y asignación exacta del asesor", async () => {
  const { deps, calls } = dependencies();
  const result = await handleReyStart(request({ ...validPayload, advisor_id: deviceId }), deps);
  assert.equal(result.status, 403);
  assert.deepEqual(calls, ["landing", "plan", "rate-limit", "assignment", "advisor"]);
  assert.deepEqual(await result.json(), { error: "advisor_not_assigned" });
  const unassigned = dependencies();
  const unassignedResult = await handleReyStart(request({ ...validPayload, atrio_client_id: deviceId }), unassigned.deps);
  assert.equal(unassignedResult.status, 403);
  assert.deepEqual(unassigned.calls, ["landing", "plan", "rate-limit", "assignment"]);
});

test("start optimizado resuelve validación, límites y asesor en una sola operación", async () => {
  const { deps, calls } = dependencies();
  deps.resolveContext = async () => {
    calls.push("context-transaction");
    return {
      status: "ok",
      provider: "rey_de_ases",
      landing: {
        id: landingId, name: "landing-7", user_id: ownerId, workspace_currency: "ARS",
        config: { template: "template7", ctaDestination: "atrio", targetProvider: "rey_de_ases" },
        landing_config: { layout: { template: 7 } },
      },
      advisor: {
        id: clientId, user_id: ownerId, workspace_currency: "ARS", slug: "gera", atrio_id: advisorId,
      },
    };
  };

  const result = await handleReyStart(request(validPayload), deps);

  assert.equal(result.status, 200);
  assert.deepEqual(calls, [
    "context-transaction", "gateway-readiness:rey_de_ases", "api2-readiness",
    "internal-chat", "api2", "internal-chat-link", "gateway",
  ]);
});

test("sin API2 devuelve error controlado, no llama al gateway y no expone secretos", async () => {
  const { deps, calls } = dependencies("integration_pending");
  const result = await handleReyStart(request(validPayload), deps);
  assert.equal(result.status, 503);
  assert.equal(result.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await result.json(), { error: "integration_pending" });
  assert.ok(!calls.includes("gateway"));
  assert.ok(!calls.includes("internal-chat"));
});

test("T9 opens the Atrio socket during the live check; a denied scope sends zero HTTP requests", async () => {
  const { INTERNAL_CHAT_ORIGIN, INTERNAL_CHAT_PLAYER_RESOLVE_KEY } = process.env;
  const received: Array<Record<string, unknown>> = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    assert.equal(req.method, "POST");
    assert.equal(req.url, "/api/gateway/players/resolve");
    assert.equal(req.headers.authorization, "Bearer fixture-only");
    assert.equal(req.headers["content-length"], String(Buffer.byteLength(body)));
    received.push(JSON.parse(body));
    if (received.length === 2) { res.destroy(); return; }
    res.setHeader("Connection", "close");
    res.end(JSON.stringify(resolvedPlayer()));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    process.env.INTERNAL_CHAT_ORIGIN = "http://127.0.0.1:" + address.port;
    process.env.INTERNAL_CHAT_PLAYER_RESOLVE_KEY = "fixture-only";
    const payload = { ...validPayload, entry_funnel: { landing_id: landingId, flow_id: deviceId, template: 9,
      telemetry_origin: "https://landing.panelbotadmin.com", started_at: Date.now(), engine: "classic",
      release: "abcdef1234", environment: "development", source: "synthetic" } };
    for (const status of ["landing_unavailable", "advisor_not_assigned", "rate_limited", "ok", "lost_response"] as const) {
      const { deps, calls } = dependencies();
      deps.preparePlayerConnection = preparePlayerConnection;
      // Independent sockets for the proof of ordering, including on local Node versions that pool keep-alives.
      const opened = once(server, "connection", { signal: AbortSignal.timeout(2000) });
      deps.resolveContext = async () => {
        await opened;
        assert.equal(received.length, status === "lost_response" ? 1 : 0);
        if (status !== "ok" && status !== "lost_response") return { status };
        return { status: "ok", provider: "rey_de_ases", landing: (await deps.db.landing(landingId))!,
          advisor: (await deps.db.advisor(clientId))! };
      };
      const response = await handleReyStart(request(payload), deps);
      if (status === "ok") {
        assert.equal(response.status, 200);
        assert.equal(received[0].device_id, deviceId);
        assert.equal(received[0].advisor_id, advisorId);
        assert.equal(received[0].promo_code, validPayload.promo_code);
        assert.equal(calls.filter(call => call === "api2").length, 1);
      } else {
        assert.equal(response.status, status === "lost_response" ? 503 : status === "rate_limited" ? 429 : 403);
        assert.ok(!calls.includes("api2"));
        assert.equal(received.length, status === "lost_response" ? 2 : 0);
      }
      assert.ok(!calls.includes("internal-chat"));
    }
  } finally {
    if (INTERNAL_CHAT_ORIGIN === undefined) delete process.env.INTERNAL_CHAT_ORIGIN;
    else process.env.INTERNAL_CHAT_ORIGIN = INTERNAL_CHAT_ORIGIN;
    if (INTERNAL_CHAT_PLAYER_RESOLVE_KEY === undefined) delete process.env.INTERNAL_CHAT_PLAYER_RESOLVE_KEY;
    else process.env.INTERNAL_CHAT_PLAYER_RESOLVE_KEY = INTERNAL_CHAT_PLAYER_RESOLVE_KEY;
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
  }
});

test("el proveedor lo decide la landing, no un valor adulterado del navegador", async () => {
  const { deps } = dependencies(null, "multi_skin");
  const result = await handleReyStart(request({
    ...validPayload,
    target_provider: "rey_de_ases",
    attribution: { ...validPayload.attribution, target_provider: "rey_de_ases" },
  }), deps);
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { handoff_url: "https://gateway.example.com/start?t=token" });
});

test("el mismo jugador conserva player_id y obtiene una relacion diferente por proveedor", async () => {
  const accounts: string[] = [];
  for (const provider of ["rey_de_ases", "multi_skin"] as const) {
    const { deps } = dependencies(null, provider);
    deps.createHandoff = async (_provider, _advisor, _deviceId, player) => {
      assert.equal(player.player_id, playerId);
      assert.equal(player.target_provider, provider);
      accounts.push(player.player_provider_account_id);
      return { handoff_url: "https://gateway.example.com/start?t=token", expires_at: "2026-10-08T12:00:00Z", binding_created: true };
    };
    const response = await handleReyStart(request(validPayload), deps);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { handoff_url: "https://gateway.example.com/start?t=token" });
  }
  assert.deepEqual(accounts, [providerAccountId, multiSkinAccountId]);
});

test("proveedor invalido en la landing se rechaza antes de API2", async () => {
  const { deps, calls } = dependencies(null, "otro_proveedor");
  const result = await handleReyStart(request(validPayload), deps);
  assert.equal(result.status, 503);
  assert.deepEqual(await result.json(), { error: "integration_pending" });
  assert.deepEqual(calls, ["landing"]);
});

test("Template 7 anterior al selector conserva Rey de Ases", async () => {
  const { deps } = dependencies(null, null);
  deps.resolveAccount = async (accountRequest) => {
    assert.equal(accountRequest.target_provider, "rey_de_ases");
    return { username: "legacy-user", password: "secret-pass", platform: "rey_de_ases", created: false };
  };
  const result = await handleReyStart(request(validPayload), deps);
  assert.equal(result.status, 200);
});

test("Multi Skin permanece pendiente sin inventar un handoff", async () => {
  assert.equal(gatewayReadiness("multi_skin"), "integration_pending");
  const { deps, calls } = dependencies();
  deps.gatewayStatus = gatewayReadiness;
  const result = await handleReyStart(request(validPayload), {
    ...deps,
    db: { ...deps.db, landing: async () => ({
      id: landingId, name: "landing-7", user_id: ownerId, workspace_currency: "ARS",
      config: { template: "template7", ctaDestination: "atrio", targetProvider: "multi_skin" },
      landing_config: { layout: { template: 7 } },
    }) },
  });
  assert.equal(result.status, 503);
  assert.deepEqual(await result.json(), { error: "integration_pending" });
  assert.ok(!calls.includes("api2"));
  assert.ok(!calls.includes("internal-chat"));
});

test("con toda la cadena disponible el navegador recibe solo handoff_url", async () => {
  const { deps, calls } = dependencies();
  const result = await handleReyStart(request(validPayload), deps);
  assert.equal(result.status, 200);
  const body = await result.text();
  assert.deepEqual(JSON.parse(body), { handoff_url: "https://gateway.example.com/start?t=token" });
  assert.deepEqual(calls, ["landing", "plan", "rate-limit", "assignment", "advisor", "gateway-readiness:rey_de_ases", "api2-readiness", "internal-chat", "api2", "internal-chat-link", "gateway"]);
  assert.doesNotMatch(body, /secret-user|secret-pass|api_key/i);
});

test("device_id adulterado en JSON se ignora; internal-chat y gateway reciben la cookie", async () => {
  const { deps } = dependencies();
  const result = await handleReyStart(request({ ...validPayload, device_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }), deps);
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("set-cookie"), null);
});

test("dos starts concurrentes para la misma cookie solo avanzan una vez", async () => {
  const { deps, calls } = dependencies();
  const claimed = new Set<string>();
  deps.allowStart = async (_request, id, cid) => {
    const key = `${id}:${cid}`;
    if (claimed.has(key)) return false;
    claimed.add(key);
    return true;
  };
  const [first, second] = await Promise.all([
    handleReyStart(request(validPayload), deps),
    handleReyStart(request(validPayload), deps),
  ]);
  assert.deepEqual([first.status, second.status].sort(), [200, 429]);
  assert.equal(calls.filter((call) => call === "internal-chat").length, 1);
  assert.equal(calls.filter((call) => call === "api2").length, 1);
  assert.equal(calls.filter((call) => call === "gateway").length, 1);
});

test("start sin bootstrap crea lb_cid en servidor y usa ese mismo UUID", async () => {
  const { deps } = dependencies();
  let canonical = "";
  deps.resolvePlayer = async (input) => {
    canonical = input.deviceId;
    return resolvedPlayer(input.targetProvider, input.deviceId);
  };
  deps.createHandoff = async (_provider, _advisor, cid) => {
    assert.equal(cid, canonical);
    return { handoff_url: "https://gateway.example.com/start?t=token", expires_at: "2026-10-08T12:00:00Z", binding_created: true };
  };
  const result = await handleReyStart(request(validPayload, { Cookie: "lb_cid=invalid" }), deps);
  assert.equal(result.status, 200);
  assert.match(canonical, /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.match(result.headers.get("set-cookie") || "", new RegExp(`^lb_cid=${canonical};`));
  assert.deepEqual(await result.json(), { handoff_url: "https://gateway.example.com/start?t=token" });
});

test("respuesta de internal-chat con device_id alterado produce upstream_unavailable", async () => {
  const { deps } = dependencies();
  deps.resolvePlayer = async () => resolvedPlayer("rey_de_ases", demoDeviceId);
  const result = await handleReyStart(request(validPayload), deps);
  assert.equal(result.status, 503);
  assert.deepEqual(await result.json(), { error: "upstream_unavailable", retryable: false });
});

test("respuesta inconsistente de internal-chat nunca llega a API2 ni al gateway", async () => {
  const invalid: Array<[string, Record<string, unknown>]> = [
    ["advisor_id", { advisor_id: clientId }],
    ["advisor_slug", { advisor_slug: "otro" }],
    ["device_id", { device_id: demoDeviceId }],
    ["player_id", { player_id: "invalid" }],
    ["player_provider_account_id", { player_provider_account_id: "invalid" }],
    ["target_provider", { target_provider: "multi_skin" }],
    ["created", { created: "true" }],
    ["provider_account_created", { provider_account_created: null }],
  ];
  for (const [field, change] of invalid) {
    const { deps, calls } = dependencies();
    deps.resolvePlayer = async () => ({ ...resolvedPlayer(), ...change }) as ResolvedPlayer;
    const response = await handleReyStart(request(validPayload), deps);
    assert.equal(response.status, 503, field);
    assert.deepEqual(await response.json(), { error: "upstream_unavailable", retryable: false }, field);
    assert.ok(!calls.includes("api2") && !calls.includes("gateway"), field);
  }
});

test("API2 permanece apagado hasta configurar explícitamente el flag y ambos secretos", () => {
  const original = {
    enabled: process.env.TEMPLATE7_API2_PLAYER_CREATION_ENABLED,
    origin: process.env.API2_ORIGIN,
    apiKey: process.env.API2_API_KEY,
    apiSecret: process.env.API2_API_SECRET,
  };
  try {
    delete process.env.TEMPLATE7_API2_PLAYER_CREATION_ENABLED;
    delete process.env.API2_ORIGIN;
    delete process.env.API2_API_KEY;
    delete process.env.API2_API_SECRET;
    assert.equal(api2Readiness(), "integration_pending");

    process.env.TEMPLATE7_API2_PLAYER_CREATION_ENABLED = "true";
    process.env.API2_ORIGIN = "https://api2.example.com";
    process.env.API2_API_KEY = "api-key";
    assert.equal(api2Readiness(), "integration_pending");

    process.env.API2_API_SECRET = "api-secret";
    assert.equal(api2Readiness(), null);

    process.env.API2_ORIGIN = "http://api2.example.com";
    assert.equal(api2Readiness(), "integration_pending");
  } finally {
    for (const [key, value] of Object.entries({
      TEMPLATE7_API2_PLAYER_CREATION_ENABLED: original.enabled,
      API2_ORIGIN: original.origin,
      API2_API_KEY: original.apiKey,
      API2_API_SECRET: original.apiSecret,
    })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test("adaptador API2 crea o recupera la cuenta por advisor_id y valida la plataforma", async () => {
  const originalFetch = globalThis.fetch;
  const original = {
    enabled: process.env.TEMPLATE7_API2_PLAYER_CREATION_ENABLED,
    origin: process.env.API2_ORIGIN,
    apiKey: process.env.API2_API_KEY,
    apiSecret: process.env.API2_API_SECRET,
  };
  process.env.TEMPLATE7_API2_PLAYER_CREATION_ENABLED = "true";
  process.env.API2_ORIGIN = "https://api2.example.com";
  process.env.API2_API_KEY = "api-key";
  process.env.API2_API_SECRET = "api-secret";
  const platformCodes: Partial<Record<TargetProvider, number>> = {
    ases_del_norte: 1, ganamos_net: 2, rey_de_ases: 5, multi_skin: 7,
  };
  try {
    for (const provider of Object.keys(platformCodes) as TargetProvider[]) {
      globalThis.fetch = async (input, init) => {
        assert.equal(String(input), `https://api2.example.com/api/v1/bot/managers/1035/players`);
        const headers = new Headers(init?.headers);
        assert.equal(headers.get("apikey"), "api-key");
        assert.equal(headers.get("apisecret"), "api-secret");
        assert.deepEqual(JSON.parse(String(init?.body)), {
          external_user_id: playerId,
          name: "Martín", advisor_id:advisorId, agency_id:272,
          ...(["ganamos_net", "multi_skin"].includes(provider) ? { creation_mode: "create_only" } : {}),
        });
        return Response.json({
          success: true,
          username: `${provider}-user`,
          password: "provider-pass",
          platform: platformCodes[provider],
          ...(provider === "rey_de_ases" ? { isNew: true } : { is_new: false }),
        });
      };
      const account = await resolveTargetAccount({
        manager_id:1035, agency_id:272, external_user_id: playerId,
        name: "Martín",
        target_provider: provider,
        advisor_id: advisorId,
        advisor_slug: "gera",
        ...(provider === "multi_skin" ? { skin_code: "ganamos_plus" } : {}),
      });
      assert.deepEqual(account, {
        username: `${provider}-user`, password: "provider-pass", platform: provider,
        created: provider === "rey_de_ases",
        externalAccountId: playerId,
      });

      const chosen = "Prueba789";
      globalThis.fetch = async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        assert.equal(body.creation_mode, provider === "ganamos_net" || provider === "multi_skin"
          ? "create_only_with_player_password" : "complete_with_player_password");
        assert.equal(body.player_password, chosen);
        return Response.json({ success: true, username: "test-user", password: chosen, platform: platformCodes[provider], is_new: true });
      };
      const withPassword = await resolveTargetAccount({
        manager_id: 1035, agency_id: 272, external_user_id: playerId, name: "Martín",
        target_provider: provider, advisor_id: advisorId, advisor_slug: "gera", playerPassword: { value: chosen },
        ...(provider === "multi_skin" ? { skin_code: "ganamos_plus" } : {}),
      });
      assert.equal(withPassword.password, chosen);
    }

    globalThis.fetch = async () => Response.json({success:true,username:'wrong-provider',password:'secret',platform:2,is_new:true});
    await assert.rejects(resolveTargetAccount({
      manager_id:1035, agency_id:272, external_user_id: playerId, name: "Prueba", target_provider: "multi_skin",
      advisor_id: advisorId, advisor_slug: "gera",
    }), { code: "upstream_unavailable" });

    globalThis.fetch = async () => Response.json({
      success: true, username: "wrong-platform", password: "secret", platform: 1, is_new: true,
    });
    await assert.rejects(resolveTargetAccount({
      manager_id:1035, agency_id:272, external_user_id: playerId, name: "Martín", target_provider: "rey_de_ases",
      advisor_id: advisorId, advisor_slug: "gera",
    }), { code: "upstream_unavailable" });

    delete process.env.API2_API_KEY;
    globalThis.fetch = async () => { throw new Error("API2 must not be called"); };
    await assert.rejects(resolveTargetAccount({
      manager_id:1035, agency_id:272, external_user_id: playerId, name: "Martín", target_provider: "rey_de_ases",
      advisor_id: advisorId, advisor_slug: "gera",
    }), { code: "integration_pending" });
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries({
      TEMPLATE7_API2_PLAYER_CREATION_ENABLED: original.enabled,
      API2_ORIGIN: original.origin,
      API2_API_KEY: original.apiKey,
      API2_API_SECRET: original.apiSecret,
    })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test("adaptadores usan contrato servidor-servidor y no exponen credenciales", async () => {
  const originalFetch = globalThis.fetch;
  const oldChatOrigin = process.env.INTERNAL_CHAT_ORIGIN;
  const oldChatKey = process.env.INTERNAL_CHAT_PLAYER_RESOLVE_KEY;
  const oldGatewayOrigin = process.env.REY_GATEWAY_ORIGIN;
  const oldGatewayKey = process.env.REY_GATEWAY_HANDOFF_API_KEY;
  process.env.INTERNAL_CHAT_ORIGIN = "https://chat.example.com";
  process.env.INTERNAL_CHAT_PLAYER_RESOLVE_KEY = "test-chat-key";
  process.env.REY_GATEWAY_ORIGIN = "https://gateway.example.com";
  process.env.REY_GATEWAY_HANDOFF_API_KEY = "test-gateway-key";
  const advisor = { atrioClientId: clientId, advisorId, advisorSlug: "gera" };
  try {
    for (const provider of ["rey_de_ases", "multi_skin"] as const) {
      globalThis.fetch = async (input, init) => {
        assert.equal(String(input), "https://chat.example.com/api/gateway/players/resolve");
        assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer test-chat-key");
        assert.deepEqual(JSON.parse(String(init?.body)), {
          advisor_id: advisorId, advisor_slug: "gera", device_id: deviceId, name: "Martín",
          phone: "5491123456789",
          whatsapp_requested: true,
          landing_id: landingId, landing_slug: "landing-7", atrio_client_id: clientId,
          promo_code: "LP-a1b2", target_provider: provider, source: "landing_builder",
        });
        return Response.json(resolvedPlayer(provider));
      };
      const result = await resolveInternalChatPlayer({ advisor, deviceId, name: "Martín", phone: "5491123456789", whatsappRequested: true, landingId, landingSlug: "landing-7", promoCode: "LP-a1b2", targetProvider: provider });
      assert.equal(result.player_provider_account_id, provider === "rey_de_ases" ? providerAccountId : multiSkinAccountId);
      assert.equal(result.target_provider, provider);
    }
    const player = resolvedPlayer();
    globalThis.fetch = async () => Response.json(resolvedPlayer("rey_de_ases", demoDeviceId));
    await assert.rejects(
      resolveInternalChatPlayer({ advisor, deviceId, name: "Martín", landingId, landingSlug: "landing-7", promoCode: "LP-a1b2", targetProvider: "rey_de_ases" }),
      { code: "upstream_unavailable" },
    );
    globalThis.fetch = async (input, init) => {
      assert.equal(String(input), "https://chat.example.com/api/gateway/provider-accounts/link");
      assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer test-chat-key");
      assert.deepEqual(JSON.parse(String(init?.body)), {
        advisor_id: advisorId,
        advisor_slug: "gera",
        player_id: playerId,
        player_provider_account_id: providerAccountId,
        target_provider: "rey_de_ases",
        provider_username: "test-user",
        provider_external_account_id: "39557908",
        source: "landing_builder",
      });
      return Response.json({
        player_provider_account_id: providerAccountId,
        target_provider: "rey_de_ases",
        provider_username: "test-user",
        provider_external_account_id: "39557908",
      });
    };
    const linked = await linkInternalChatProviderAccount(advisor, player, {
      username: "test-user",
      password: "test-pass",
      platform: "rey_de_ases",
      created: true,
      externalAccountId: "39557908",
    });
    assert.equal(linked.provider_username, "test-user");
    globalThis.fetch = async (input, init) => {
      assert.equal(String(input), "https://gateway.example.com/api/handoffs");
      assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer test-gateway-key");
      assert.deepEqual(JSON.parse(String(init?.body)), {
        agency_id: player.agency_id,
        advisor_id: advisorId, advisor_slug: "gera", device_id: deviceId,
        external_user_id: playerId, player_provider_account_id: providerAccountId,
        target_provider: "rey_de_ases", platform: "rey_de_ases",
        username: "test-user", password: "test-pass", target_path: "/casino/list/home",
      });
      return Response.json({ handoff_url: "https://gateway.example.com/start?t=token", expires_at: "2026-10-08T12:00:00Z", binding_created: true });
    };
    const handoff = await createProviderHandoff("rey_de_ases", advisor, deviceId, player, { username: "test-user", password: "test-pass", platform: "rey_de_ases", created: true });
    assert.equal(handoff.handoff_url, "https://gateway.example.com/start?t=token");
    globalThis.fetch = async (input, init) => {
      assert.equal(String(input), "https://gateway.example.com/api/handoffs");
      assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer test-gateway-key");
      assert.equal(new Headers(init?.headers).get("X-Gateway-Presentation-Safari"), "1");
      const body = JSON.parse(String(init?.body));
      assert.equal(body.username, "demo-user");
      assert.equal(body.password, "demo-pass");
      return Response.json({ handoff_url: "https://gateway.example.com/start?t=demo", expires_at: "2026-10-08T12:00:00Z", binding_created: false });
    };
    const demoHandoff = await createProviderHandoff("rey_de_ases", advisor, demoDeviceId,
      resolvedPlayer("rey_de_ases", demoDeviceId),
      { username: "demo-user", password: "demo-pass", platform: "rey_de_ases", created: false },
      null, undefined, undefined, undefined, false, true, true,
    );
    assert.equal(demoHandoff.handoff_url, "https://gateway.example.com/start?t=demo");
    await assert.rejects(createProviderHandoff("rey_de_ases", advisor, deviceId,
      { ...player, target_provider: "multi_skin" },
      { username: "test-user", password: "test-pass", platform: "rey_de_ases", created: true }),
    { code: "upstream_unavailable" });
    await assert.rejects(createProviderHandoff("rey_de_ases", advisor, deviceId,
      { ...player, player_provider_account_id: "invalid" },
      { username: "test-user", password: "test-pass", platform: "rey_de_ases", created: true }),
    { code: "upstream_unavailable" });
    await assert.rejects(createProviderHandoff("multi_skin", advisor, deviceId, player, { username: "test-user", password: "test-pass", platform: "multi_skin", created: true }), { code: "integration_pending" });
  } finally {
    globalThis.fetch = originalFetch;
    if (oldChatOrigin === undefined) delete process.env.INTERNAL_CHAT_ORIGIN; else process.env.INTERNAL_CHAT_ORIGIN = oldChatOrigin;
    if (oldChatKey === undefined) delete process.env.INTERNAL_CHAT_PLAYER_RESOLVE_KEY; else process.env.INTERNAL_CHAT_PLAYER_RESOLVE_KEY = oldChatKey;
    if (oldGatewayOrigin === undefined) delete process.env.REY_GATEWAY_ORIGIN; else process.env.REY_GATEWAY_ORIGIN = oldGatewayOrigin;
    if (oldGatewayKey === undefined) delete process.env.REY_GATEWAY_HANDOFF_API_KEY; else process.env.REY_GATEWAY_HANDOFF_API_KEY = oldGatewayKey;
  }
});

for (const provider of ["rey_de_ases", "ases_del_norte", "ganamos_net", "multi_skin"] as const) {
  test(`Template 9 ${provider} keeps the T7 server account, advisor and opaque handoff`, async () => {
    const { deps, calls } = dependencies(null, provider);
    const read = deps.db.landing;
    deps.db.landing = async id => {
      const row = (await read(id))!;
      return { ...row, config: { ...(row.config as object), template: "template9" }, landing_config: { layout: { template: 9 } } };
    };
    const response = await handleReyStart(request(validPayload), deps);
    assert.equal(response.status, 200);
    const body = await response.text();
    assert.match(body, /handoff_url/);
    assert.doesNotMatch(body, /secret-user|secret-pass/);
    assert.equal(calls.filter(call => call === "api2").length, 1);
    assert.equal(calls.filter(call => call === "gateway").length, 1);
  });
}
