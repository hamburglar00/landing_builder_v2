import assert from "node:assert/strict";
import { loadCaptureAtrioView } from "./fixtures/capture-atrio-view.mjs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const landingId = "a1000000-0000-4000-8000-000000000001";
const sessionId = "a1000000-0000-4000-8000-000000000002";
const pixel = "123456789";
const time = Date.now();
const fbc = `fb.1.${time}.CurrentClick`;
const input = { landing_id: landingId, sessionId, fbc, provenance: {
  version: 2, landing_id: landingId, pixel_id: pixel, workspace_currency: "ARS",
  entry_source: "url", fbc_source: "url", captured_at: time,
} };

for (const [engine, folder] of [["Constructor", path.join(root, "frontend")],
  ["Clásica", process.argv[2] || path.join(root, "..", "landing-prueba-1")]]) {
  const origin = engine === "Constructor" ? "https://mkt.panelbotadmin.com" : "https://landing.panelbotadmin.com";
  const request = { url: origin + "/api/journey-start", nextUrl: new URL(origin),
    headers: new Headers({ origin }) };
  const fixture = { pending: [], sent: [], claims: 0 };
  globalThis.viewContentFixture = fixture;
  const captureAtrioMetaView = await loadCaptureAtrioView(folder);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    assert.equal(url, `https://graph.facebook.com/v26.0/${pixel}/events`);
    fixture.sent.push(JSON.parse(init.body).data[0]);
    return Response.json({ events_received: 1 });
  };
  try {
    for (const [template, destination] of [["template2", "whatsapp"], ["template10", "whatsapp"], ["template9", "atrio"]]) {
      let expectedId;
      for (const [browser, capi] of [[false, false], [false, true], [true, false], [true, true]]) {
        Object.assign(fixture, { pending: [], sent: [], claims: 0 });
        const ledger = new Map();
        const landing = { id: landingId, name: "fixture", user_id: "fixture-owner", pixel_id: pixel,
          workspace_currency: "ARS", config: { template, ctaDestination: destination, sendViewContentPixel: browser } };
        fixture.db = { from(table) {
          const rows = {
            landings: landing, conversions_config: { capi_workspace_settings: {} },
            conversions_pixel_configs: { meta_access_token: "fixture", meta_api_version: "v26.0",
              send_atrio_view_content: destination === "atrio" && capi,
              send_whatsapp_view_content: destination === "whatsapp" && capi },
          };
          let result;
          let patch;
          const query = { select: () => query, eq: (key, value) => {
              if (patch && key === "event_id") Object.assign(ledger.get(value), patch);
              return query;
            },
            maybeSingle: async () => ({ data: table === "atrio_meta_journey_events" ? result : rows[table] }),
            upsert: record => {
              fixture.claims++;
              if (!ledger.has(record.event_id)) {
                ledger.set(record.event_id, record);
                result = { event_id: record.event_id };
              }
              return query;
            },
            update: changes => { patch = changes; return query; },
          };
          return query;
        } };
        const event = await (await captureAtrioMetaView(request, input)).json();
        for (const callback of fixture.pending) await callback();
        assert.equal(event.pixel, browser ? pixel : undefined);
        assert.equal(fixture.claims, Number(capi));
        assert.equal(fixture.sent.length, Number(capi));
        if (browser || capi) {
          const id = browser ? event.eventId : fixture.sent[0].event_id;
          expectedId ??= id;
          assert.equal(id, expectedId);
          if (capi) assert.equal(fixture.sent[0].event_id, id);
        }
        const stale = { ...input, provenance: { ...input.provenance, entry_source: "persisted", fbc_source: "persisted" } };
        assert.deepEqual(await (await captureAtrioMetaView(request, stale)).json(), {});
        assert.equal(fixture.claims, Number(capi));
        fixture.pending.length = 0;
        await captureAtrioMetaView(request, input);
        for (const callback of fixture.pending) await callback();
        assert.equal(fixture.sent.length, Number(capi), "one visit may send at most once");
        assert.equal(ledger.size, Number(capi), "browser-only events have no CAPI receipt");
        if (capi) {
          const record = ledger.get(expectedId);
          assert.equal(record.source_milestone, "landing_view");
          assert.equal(record.event_name, "ViewContent");
          assert.equal(record.input_payload.landing_id, landingId);
          assert.equal(record.request_payload.data[0].event_id, expectedId);
          assert.equal(record.delivery_status, "sent");
          assert.equal(record.http_status, 200);
          assert.equal(record.response_payload.events_received, 1);
          assert.ok(fixture.sent[0].user_data.fbc, "the actual CAPI request still has attribution");
          assert.equal(record.request_payload.data[0].user_data, undefined);
          assert.equal(JSON.stringify(record).includes(fbc), false, "the diagnostic record excludes the click identifier");
        }
      }
    }
    console.log(`${engine}: T2, T9 y T10 conservan Pixel/CAPI independientes, deduplicación y vigencia de origen.`);
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.viewContentFixture;
  }
}
