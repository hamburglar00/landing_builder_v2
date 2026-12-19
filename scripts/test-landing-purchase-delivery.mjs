// Runs the actual Edge sender and retry handler against a local PostgREST fixture.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { handlerRuntime } from "./phase0/handler-runtime.mjs";
import { read, root } from "./phase0/local-runtime.mjs";

const require = createRequire(join(root, "frontend/package.json"));
const { createClient } = require("@supabase/supabase-js");
const entry = "supabase/functions/conversions/index.ts";
const testExports = `
  export { sendToMetaCAPI, publishedLandingMetaMatrix };
  export { buildFakeConversionRow } from "./shared.ts";
  export { WHATSAPP_LANDING_PILOT_OWNER as pilot } from "../_shared/whatsapp-landing-pilot.ts";
`;
const pixelId = "12345001";
const skippedMinimum = "skipped_purchase_below_min_amount";

test("Purchase delivery uses the published pilot policy for website and inherits for Business Messaging", async t => {
  let row, pixel, pixelRows, chatrace;
  const logs = [];
  const errors = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const filters = url.searchParams;
    const json = value => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(value));
    };
    const body = async () => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      return JSON.parse(Buffer.concat(chunks));
    };
    try {
      switch (url.pathname) {
        case "/rpc/purchase_ingest_event_pending": return json(false);
        case "/conversions_config": return json([pixel]);
        case "/conversions_pixel_configs": return json(pixelRows);
        case "/whatsapp_cloud_api_configs":
        case "/atrio_meta_journey_events":
        case "/conversion_inbox":
        case "/conversion_log_lead_backfill_replays": return json([]);
        case "/chatrace_client_configs":
          return json(chatrace ? [chatrace] : []);
        case "/conversion_logs":
          if (req.method === "GET") return json([]);
          logs.push(await body());
          return res.writeHead(201).end();
        case "/meta_purchase_delivery_history": return res.writeHead(201).end();
        case "/conversions": {
          const byId = filters.get("id") === "eq." + row.id;
          if (req.method === "PATCH") {
            assert.ok(byId);
            Object.assign(row, await body());
            return res.writeHead(204).end();
          }
          const queued = filters.get("estado") === "eq.purchase" &&
            (filters.get("purchase_status_capi") ?? "").startsWith("in.") &&
            row.purchase_status_capi === "error";
          if (!byId && !queued) return json([]);
          const columns = (filters.get("select") ?? "*").split(",");
          const selected = columns.includes("*") ? row : Object.fromEntries(columns.map(key => [key, row[key]]));
          return json(req.headers.accept?.includes("vnd.pgrst.object") ? selected : [selected]);
        }
        default: throw new Error("Unexpected fixture request " + url.pathname);
      }
    } catch (error) {
      errors.push(String(error));
      res.writeHead(500).end();
    }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => {
    server.closeAllConnections();
    server.close(resolve);
  }));

  const api = { url: "http://127.0.0.1:" + server.address().port, jwt: "synthetic-service" };
  const app = await handlerRuntime(api, {
    sourceOverrides: new Map([[join(root, entry), read(entry) + testExports]]),
  });
  t.after(() => app.close());
  const { pilot, sendToMetaCAPI, publishedLandingMetaMatrix, buildFakeConversionRow } = app.modules.conversions;
  const db = createClient(api.url, api.jwt, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => {
      const url = new URL(input);
      assert.equal(url.origin, api.url);
      url.pathname = url.pathname.replace(/^\/rest\/v1/, "");
      return fetch(url, init);
    } },
  });

  const purchaseOptions = {
    pixelId, currency: "ARS",
    include_purchase_type_capi: true, send_first_purchase_capi: true, send_repeat_purchase_capi: true,
    repeat_purchase_capi_window_days: null, repeat_purchase_capi_calendar_timezone: null,
    purchase_capi_min_amount_enabled: true, purchase_capi_min_amount: 1200,
  };
  const snapshot = publishedLandingMetaMatrix(pilot, {
    layout: { template: 9 }, tracking: { pixelId, metaMatrix: { purchaseOptions } },
  });
  assert.deepEqual(structuredClone(snapshot.purchaseOptions), purchaseOptions);

  async function exercise({ source = "landing", owner = pilot, currency = "ARS",
    targetPixel = pixelId, threshold = 400, amount = 700, expected = skippedMinimum,
    policy = snapshot, kind = "first", pixelRepeat = true, pixelEnabled = true,
    business = false, disabled = false, currencyChange = false, retry = true,
    baseOnly = false, otherDefault = false }) {
    logs.length = 0;
    app.sent.length = 0;
    pixel = {
      user_id: owner, pixel_id: targetPixel, meta_currency: currency, meta_access_token: "fixture",
      meta_api_version: "v25.0", send_purchase_capi: pixelEnabled, include_purchase_type_capi: true,
      send_first_purchase_capi: true, send_repeat_purchase_capi: pixelRepeat, send_geo_capi: false,
      purchase_capi_min_amount_enabled: true, purchase_capi_min_amount: threshold,
    };
    pixelRows = baseOnly ? [] : [pixel];
    if (otherDefault) pixelRows.push({ ...pixel, pixel_id: "12345003", is_default: true });
    chatrace = source === "chatrace" ? {
      user_id: owner, active: !disabled, send_meta_capi_events: !disabled,
      send_business_messaging_purchase_capi: business, whatsapp_business_account_id: "12345",
      meta_messaging_dataset_id: "67890", meta_messaging_access_token: "fixture",
    } : null;
    const eventId = "synthetic-purchase";
    const eventTime = Math.floor(Date.now() / 1000);
    const fixture = {
      ...buildFakeConversionRow("Purchase"), id: "fixture-purchase", user_id: owner,
      landing_id: null, promo_code: "", pixel_id: targetPixel, source_platform: source,
      ...(otherDefault ? { pixel_attribution_source: "contact_context" } : {}),
      meta_origin_evidence: { version: 1 }, currency, valor: amount,
      landing_meta_matrix: policy, observaciones: "", estado: "purchase", purchase_type: kind,
      purchase_event_id: eventId, purchase_event_time: eventTime,
      purchase_capi_route: null, purchase_capi_route_reason: null, ctwa_clid: business ? "synthetic-ctwa" : "",
      purchase_status_capi: "error", event_source_url: "https://fixture.invalid/landing",
      created_at: new Date().toISOString(),
    };
    for (const phase of retry ? ["send", "retry"] : ["send"]) {
      row = structuredClone(fixture);
      const before = app.sent.length;
      logs.length = 0;
      if (phase === "send") {
        assert.equal(await sendToMetaCAPI(db, pixel, pixelRows, { ...row }, row.id,
          "Purchase", eventId, eventTime, { value: amount, currency }), true);
      } else {
        const response = await app.request("retry-failed-conversions", { cron_secret: "synthetic-cron" });
        assert.equal(response.status, 200, JSON.stringify({ response, errors, logs: app.logs }));
      }
      const details = JSON.stringify({ phase, rowStatus: row.purchase_status_capi, logs, errors, runtimeLogs: app.logs });
      assert.equal(row.purchase_status_capi, expected, details);
      assert.equal(row.estado, "purchase");
      assert.equal(row.purchase_type, kind);
      assert.equal(row.valor, amount);
      assert.equal(app.sent.length - before, expected === "enviado" ? 1 : 0, details);
      if (expected === "enviado") {
        assert.equal(app.sent.at(-1).events[0].event_name, "Purchase");
        if (!business) assert.ok(app.sent.at(-1).path.endsWith(`/${targetPixel}/events`), details);
      }
      if (business) assert.equal(app.sent.at(-1).events[0].action_source, "business_messaging");
      const change = logs.find(log => log.message.includes("por cambio de moneda"));
      assert.equal(Boolean(change), currencyChange, details);
      if (change) assert.deepEqual(JSON.parse(change.detail), {
        pixel_id: pixelId, saved_currency: "ARS", pixel_currency: "PYG",
      });
    }
  }

  for (const template of [7, 8, 9]) {
    await t.test(`Atrio T${template} applies first-only and all purchases to sending and retries`, async () => {
      const policyFor = repeat => publishedLandingMetaMatrix(pilot, {
        layout: { template }, tracking: { pixelId, metaMatrix: {
          repeat_purchase: { event: "Lead", pixel: false, capi: true },
          purchaseOptions: { ...purchaseOptions, send_repeat_purchase_capi: repeat },
        } },
      });
      const firstOnly = policyFor(false);
      const all = policyFor(true);
      const skippedRepeat = "skipped_repeat_purchase_capi_disabled";
      await exercise({ policy: firstOnly, amount: 1200, expected: "enviado" });
      await exercise({ policy: firstOnly, kind: "repeat", amount: 1200, expected: skippedRepeat });
      await exercise({ policy: firstOnly, kind: "repeat", currency: "PYG", currencyChange: true, expected: skippedRepeat });
      await exercise({ policy: all, kind: "repeat", amount: 1200, pixelRepeat: false, expected: "enviado" });
      await exercise({ policy: all, kind: "repeat", expected: skippedMinimum });
      await exercise({ policy: all, pixelEnabled: false, amount: 1200, expected: "skipped_purchase_capi_disabled" });
      await exercise({ policy: null, kind: "repeat", pixelRepeat: false, expected: skippedRepeat });
    });
  }
  await t.test("a landing minimum blocks both attempts when the pixel minimum would allow them", () => exercise({}));
  await t.test("a missing purchase type preserves landing thresholds on send and retry", async () => {
    await exercise({ kind: null });
    await exercise({ kind: null, threshold: 2000, amount: 1500, expected: "enviado" });
  });
  await t.test("the attributed base pixel keeps the landing policy without a per-pixel row", async () => {
    const firstOnly = { purchaseOptions: { ...purchaseOptions, send_repeat_purchase_capi: false } };
    await exercise({ baseOnly: true });
    await exercise({ baseOnly: true, kind: "repeat", amount: 1500, policy: firstOnly,
      expected: "skipped_repeat_purchase_capi_disabled" });
    await exercise({ baseOnly: true, kind: "repeat", amount: 1500, pixelRepeat: false, expected: "enviado" });
    await exercise({ baseOnly: true, amount: 1500, pixelEnabled: false, expected: "skipped_purchase_capi_disabled" });
    await exercise({ baseOnly: true, targetPixel: "12345002", expected: "enviado" });
    await exercise({ baseOnly: true, source: "chatrace", business: true, expected: "enviado" });
  });
  await t.test("a different default pixel cannot replace the attributed base pixel for a landing Purchase", async () => {
    await exercise({ baseOnly: true, otherDefault: true });
    await exercise({ baseOnly: true, otherDefault: true, amount: 1500, expected: "enviado" });
  });
  await t.test("a different currency uses the pixel minimum and records the fallback", () =>
    exercise({ currency: "PYG", threshold: 2000, currencyChange: true }));
  await t.test("the old threshold is never interpreted in the new currency", () =>
    exercise({ currency: "PYG", currencyChange: true, expected: "enviado" }));
  await t.test("a different pixel uses its own minimum", () =>
    exercise({ targetPixel: "12345002", expected: "enviado" }));
  await t.test("Business Messaging ignores a custom minimum even for the same pilot pixel", () =>
    exercise({ source: "chatrace", business: true, expected: "enviado" }));
  await t.test("outside the pilot, the initial minimum precedes the disabled Chatrace check", () =>
    exercise({ source: "chatrace", owner: "other-owner", threshold: 2000, disabled: true, retry: false }));
  await t.test("disabled Chatrace still blocks a purchase above the pixel minimum", () =>
    exercise({ source: "chatrace", owner: "other-owner", disabled: true, expected: "skipped_chatrace_capi_disabled" }));
  assert.deepEqual(errors, []);
  assert.deepEqual(app.blocked, []);
  assert.deepEqual(app.dbErrors, []);
});
