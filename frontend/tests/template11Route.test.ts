import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { OPTIONS, POST } from "../app/api/mkt-landing-account/route";

test("T11 renews signed destinations under the same promo and account attempt", async t => {
  const environment = {
    SUPABASE_URL: "https://supabase.fixture.invalid",
    SUPABASE_SERVICE_ROLE_KEY: "fixture-service-role",
    TEMPLATE11_ASSIGNMENT_HMAC_KEY: "fixture-t11-signing-key-independent-of-db",
    API2_ORIGIN: "https://api2.fixture.invalid",
    API2_API_KEY: "fixture-api-key",
    API2_API_SECRET: "fixture-api-secret",
  };
  for (const [name, value] of Object.entries(environment)) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  let selected = 0;
  let phoneEnabled = true;
  let denyClientBucket = false;
  let providerCode = "landing_account_pending";
  const bucketCalls: string[] = [];
  const providerCalls: Record<string, unknown>[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, options?: RequestInit) => {
    const url = new URL(String(input));
    switch (url.pathname) {
      case "/rest/v1/rpc/consume_template7_rate_limit": {
        const maxHits = JSON.parse(String(options?.body)).p_max_hits;
        bucketCalls.push("client:" + maxHits);
        return Response.json(!(denyClientBucket && maxHits === 18));
      }
      case "/rest/v1/rpc/consume_t11_agency_slot":
        bucketCalls.push("agency");
        return Response.json(true);
      case "/rest/v1/landings": {
        const slug = url.searchParams.get("name")?.slice(3);
        return Response.json([{
          name: slug, id: "landing-" + slug, config: { template: "template11" },
          landing_config: { layout: { template: 11 }, template7Capture: { whatsapp: phoneEnabled } }, landing_tag: "fixture",
        }]);
      }
      case "/rest/v1/rpc/get_phone_for_landing":
        selected++;
        return Response.json({ phone: "549110000000" + selected, phoneId: selected, gerencia: { id: selected, externalId: 30 + selected } });
      case "/rest/v1/gerencia_phones":
        return Response.json([{ phone: "549110000000" + selected, pbadmin_manager_id: 40 + selected }]);
      default:
        if (url.hostname !== "api2.fixture.invalid") throw new Error("Unexpected request " + url.pathname);
        providerCalls.push({ path: url.pathname, ...JSON.parse(String(options?.body)) });
        return Response.json({ code: providerCode }, { status: providerCode === "landing_account_pending" ? 503 : 409 });
    }
  });

  const host = "https://mkt.panelbotadmin.com";
  const classic = "https://landing.panelbotadmin.com";
  const endpoint = host + "/api/mkt-landing-account";
  const preflight = OPTIONS(new Request(endpoint, { method: "OPTIONS", headers: { origin: classic } }));
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), classic);
  assert.equal(OPTIONS(new Request(endpoint, { headers: { origin: "https://foreign.fixture.invalid" } })).status, 403);

  const post = (body: Record<string, unknown>) => POST(new Request(endpoint, {
    method: "POST", headers: { origin: classic, "content-type": "application/json", "x-real-ip": "192.0.2.12" },
    body: JSON.stringify({ slug: "fixture", ...body }),
  }));
  const prepared = await post({ action: "prewarm" });
  assert.equal(prepared.status, 200);
  assert.equal(prepared.headers.get("Access-Control-Allow-Origin"), classic);
  const original = await prepared.json();
  const signup = (assignment: string, phone: string | undefined = "5491111111111") =>
    post({ action: "create", assignment, name: "Martin", phone });
  const refresh = (assignment: string, reason: string, extra = {}) =>
    post({ action: "prewarm", assignment, refresh: reason, ...extra });
  const bad = original.assignment.replace(/\..+$/, "." + "A".repeat(43));
  assert.equal((await refresh(bad, "destination_changed")).status, 409);
  assert.equal((await refresh(original.assignment, "destination_changed", { slug: "other" })).status, 409);
  assert.equal((await signup(bad)).status, 422);
  assert.equal(selected, 1);
  const legacyPayload = original.assignment.split(".")[0];
  const legacy = legacyPayload + "." + createHmac("sha256", environment.SUPABASE_SERVICE_ROLE_KEY)
    .update("t11-assignment:" + legacyPayload).digest("base64url");
  assert.equal((await signup(legacy)).status, 422);
  const exchanged = await refresh(legacy, "destination_changed");
  assert.equal(exchanged.status, 200);
  const rekeyed = await exchanged.json();
  assert.equal(rekeyed.phone, original.phone);
  assert.equal(rekeyed.eventId, original.eventId);
  assert.equal(rekeyed.promoCode, original.promoCode);
  assert.equal(rekeyed.expires, original.expires);
  assert.equal(selected, 1);

  bucketCalls.length = 0;
  denyClientBucket = true;
  assert.equal((await signup(original.assignment)).status, 429);
  assert.deepEqual(bucketCalls.sort(), ["client:18", "client:4"]);
  assert.equal(providerCalls.length, 0);
  denyClientBucket = false;
  assert.equal((await signup(original.assignment)).status, 503);

  now = original.expires + 1;
  const expired = await signup(original.assignment);
  assert.equal(expired.status, 409);
  assert.equal((await expired.json()).error, "assignment_expired");
  const renewedResponse = await refresh(original.assignment, "assignment_expired");
  assert.equal(renewedResponse.status, 200);
  const renewed = await renewedResponse.json();
  assert.equal(renewed.eventId, original.eventId);
  assert.equal(renewed.promoCode, original.promoCode);
  assert.equal(renewed.phone, original.phone);
  assert.equal(selected, 1);
  assert.equal((await signup(renewed.assignment)).status, 503);
  assert.deepEqual(providerCalls[1], providerCalls[0]);

  providerCode = "landing_destination_unavailable";
  const stale = await signup(renewed.assignment);
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).error, "destination_changed");
  const replacementResponse = await refresh(renewed.assignment, "destination_changed");
  assert.equal(replacementResponse.status, 200);
  const replacement = await replacementResponse.json();
  assert.equal(replacement.eventId, original.eventId);
  assert.equal(replacement.promoCode, original.promoCode);
  assert.notEqual(replacement.phone, original.phone);
  providerCode = "provision_identity_conflict";
  assert.equal((await signup(replacement.assignment)).status, 503);
  assert.deepEqual(providerCalls[3], {
    path: "/api/v1/bot/mkt/landing/managers/42/accounts",
    name: "Martin", agency_id: 32, destination: replacement.phone,
    promo_code: original.promoCode, attempt_id: original.eventId, form_phone: "5491111111111",
  });

  assert.equal((await signup(replacement.assignment, "123")).status, 503);
  assert.equal(providerCalls[4].form_phone, undefined);
  phoneEnabled = false;
  assert.equal((await signup(replacement.assignment)).status, 503);
  assert.equal(providerCalls[5].form_phone, undefined);
  now = replacement.expires + 1;
  assert.equal((await refresh(replacement.assignment, "assignment_expired")).status, 409);
  assert.equal((await refresh(legacy, "assignment_invalid")).status, 409);
  assert.equal(providerCalls.length, 6);
});
