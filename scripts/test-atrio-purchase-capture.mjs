// Real Edge handlers, synthetic PostgREST store, local Meta interception.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { handlerRuntime } from "./phase0/handler-runtime.mjs";
import { read, root } from "./phase0/local-runtime.mjs";

const { createClient } = createRequire(join(root, "frontend/package.json"))("@supabase/supabase-js");
const entry = "supabase/functions/conversions/index.ts";
const exportsForTest = "\nexport { resolveLandingForInbound, handleContact, handlePurchase, WHATSAPP_LANDING_PILOT_OWNER as owner };";

test("Atrio T7 keeps first-only Purchase from the original CTA after removing the override", async t => {
  const api = { url: "http://127.0.0.1", jwt: "synthetic-only" };
  const app = await handlerRuntime(api, {
    sourceOverrides: new Map([[join(root, entry), read(entry) + exportsForTest]]),
  });
  t.after(() => app.close());
  const { resolveLandingForInbound, handleContact, handlePurchase, owner } = app.modules.conversions;
  const pixelId = "19000001";
  const pixel = {
    user_id: owner, pixel_id: pixelId, meta_currency: "ARS", meta_access_token: "fixture",
    send_contact_capi: true, send_lead_capi: true, send_purchase_capi: true, include_purchase_type_capi: true,
    send_first_purchase_capi: true, send_repeat_purchase_capi: true, send_geo_capi: false, geo_use_ipapi: false,
  };
  const purchaseOptions = {
    pixelId, currency: "ARS", include_purchase_type_capi: true,
    send_first_purchase_capi: true, send_repeat_purchase_capi: false,
    repeat_purchase_capi_window_days: null, repeat_purchase_capi_calendar_timezone: null,
    purchase_capi_min_amount_enabled: false, purchase_capi_min_amount: 0,
  };
  const landing = {
    id: crypto.randomUUID(), user_id: owner, name: "fixture", pixel_id: pixelId, workspace_currency: "ARS",
    landing_config: { layout: { template: 7 }, tracking: { pixelId, ctaMetaEvent: "Lead", metaMatrix: { purchaseOptions } } },
  };
  const rows = [], unexpected = [];
  const db = createClient(api.url, api.jwt, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { async fetch(input, init) {
      const url = new URL(input);
      assert.equal(url.origin, api.url);
      const table = url.pathname.replace("/rest/v1/", "");
      const filters = url.searchParams;
      const body = init.body ? JSON.parse(init.body) : {};
      if (table === "rpc/purchase_ingest_event_pending") return Response.json(false);
      if (table === "rpc/claim_purchase_event") return Response.json({ claimed: true, event_id: body.p_candidate_event_id });
      if (["conversion_logs", "meta_purchase_delivery_history", "whatsapp_cloud_api_assignments"].includes(table)) return Response.json([]);
      const tables = { landings: [landing], conversions: rows, conversions_config: [pixel], conversions_pixel_configs: [pixel] };
      if (!tables[table]) {
        unexpected.push(table);
        return Response.json([]);
      }
      let values = tables[table].filter(row => [...filters].every(([key, value]) =>
        !value.startsWith("eq.") || String(row[key]) === value.slice(3)));
      if (init.method === "POST") {
        assert.equal(table, "conversions");
        values = [{ ...body, id: crypto.randomUUID(), created_at: new Date().toISOString() }];
        rows.push(...values);
      } else if (init.method === "PATCH") {
        assert.equal(table, "conversions");
        assert.equal(values.length, 1);
        Object.assign(values[0], body);
        return new Response(null, { status: 204, headers: { "Content-Range": "*/1" } });
      }
      const fields = filters.get("select")?.split(",");
      if (fields && !fields.includes("*")) values = values.map(row => Object.fromEntries(fields.map(key => [key, row[key]])));
      return Response.json(new Headers(init.headers).get("accept")?.includes("vnd.pgrst.object") ? values[0] ?? null : values);
    } },
  });
  const base = { landing_id: landing.id, promo_code: "TEST-0123456789ab", currency: "ARS", atrio_id: crypto.randomUUID() };
  const capture = {
    ...base, action: "CONTACT", source_platform: "landing", cta_destination: "atrio", cta_meta_event: "Lead",
    event_id: "cta-test", meta_pixel_id: pixelId, lead_capture_form: true, form_fn: "Test",
    event_source_url: "https://fixture.invalid/test",
  };
  for (const legacy of [
    { ...capture, cta_destination: "whatsapp" },
    { ...capture, source_platform: "atrio" },
  ]) {
    const original = await resolveLandingForInbound(db, owner, legacy, landing.name);
    assert.equal(original.id, landing.id);
    assert.equal("landing_config" in original, false);
    assert.equal("pixel_id" in original, false);
  }
  const resolved = await resolveLandingForInbound(db, owner, capture, landing.name);
  const response = await handleContact(db, capture, resolved, pixel, [pixel]);
  assert.equal(response.status, 200, await response.text());
  assert.equal(rows.length, 1);
  assert.equal(rows[0].contact_event_id, capture.event_id);
  assert.deepEqual(rows[0].landing_meta_matrix, { purchaseOptions });
  const contactId = rows[0].id;
  // New contacts would now inherit the pixel, which allows repeats.
  delete landing.landing_config.tracking.metaMatrix;
  for (const index of [1, 2]) {
    const purchase = {
      ...base, source_platform: "atrio", action: "PURCHASE", transaction_id: "PAY-" + index,
      amount: index * 1000, player_username: "test-user", is_valid_receipt: true,
    };
    const current = await resolveLandingForInbound(db, owner, purchase, landing.name);
    const result = await handlePurchase(db, purchase, current, pixel, [pixel]);
    assert.equal(result.status, 200, await result.text());
  }
  assert.deepEqual([...new Set(unexpected)], []);
  assert.equal(rows[0].id, contactId);
  assert.deepEqual(rows.map(row => row.landing_meta_matrix), [{ purchaseOptions }, { purchaseOptions }]);
  assert.deepEqual(rows.map(row => [row.purchase_type, row.valor, row.purchase_status_capi]), [
    ["first", 1000, "enviado"], ["repeat", 2000, "skipped_repeat_purchase_capi_disabled"],
  ]);
  const events = app.sent.flatMap(send => send.events);
  assert.deepEqual(events.map(event => event.event_name), ["Lead", "Purchase"]);
  assert.equal(events[0].event_id, capture.event_id);
  assert.equal(events[1].event_id, rows[0].purchase_event_id);
  assert.deepEqual(app.blocked, []);
});
