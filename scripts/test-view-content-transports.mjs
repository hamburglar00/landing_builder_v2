import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(new URL("../frontend/package.json", import.meta.url));
const { build } = require("esbuild");
const landingId = "a1000000-0000-4000-8000-000000000001";
const sessionId = "a1000000-0000-4000-8000-000000000002";
const pixel = "123456789";
const time = Date.now();
const fbc = `fb.1.${time}.CurrentClick`;
const origin = "https://mkt.panelbotadmin.com";
const request = { url: origin + "/api/journey-start", nextUrl: new URL(origin),
  headers: new Headers({ origin }) };
const input = { landing_id: landingId, sessionId, fbc, provenance: {
  version: 2, landing_id: landingId, pixel_id: pixel, workspace_currency: "ARS",
  entry_source: "url", fbc_source: "url", captured_at: time,
} };

for (const [engine, folder] of [["Constructor", path.join(root, "frontend")],
  ["Clásica", process.argv[2] || path.join(root, "..", "landing-prueba-1")]]) {
  const fixture = { pending: [], sent: [], claims: 0 };
  globalThis.viewContentFixture = fixture;
  const bundle = await build({
    entryPoints: [path.join(folder, "lib/tracking/atrioMetaView.server.ts")],
    bundle: true, write: false, platform: "node", format: "esm",
    plugins: [{ name: "isolated-transport", setup(builder) {
      builder.onResolve({ filter: /(?:supabase\/server|next\/server)$/ }, args =>
        ({ path: args.path, namespace: "fixture" }));
      builder.onResolve({ filter: /^@\// }, args => ({ path: path.join(folder, args.path.slice(2) + ".ts") }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path: name }) => ({
        contents: name === "next/server"
          ? "export const after=callback=>globalThis.viewContentFixture.pending.push(callback); export const NextResponse=Response;"
          : "export const getSupabaseServerClient=()=>globalThis.viewContentFixture.db;",
      }));
    } }],
  });
  const { captureAtrioMetaView } = await import("data:text/javascript;base64," +
    Buffer.from(bundle.outputFiles[0].text).toString("base64"));
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    assert.equal(url, `https://graph.facebook.com/v26.0/${pixel}/events`);
    fixture.sent.push(JSON.parse(init.body).data[0]);
    return Response.json({ events_received: 1 });
  };
  try {
    for (const destination of ["whatsapp", "atrio"]) {
      let expectedId;
      for (const [browser, capi] of [[false, false], [false, true], [true, false], [true, true]]) {
        Object.assign(fixture, { pending: [], sent: [], claims: 0 });
        const landing = { id: landingId, name: "fixture", user_id: "fixture-owner", pixel_id: pixel,
          workspace_currency: "ARS", config: { ctaDestination: destination, sendViewContentPixel: browser } };
        fixture.db = { from(table) {
          const rows = {
            landings: landing, conversions_config: { capi_workspace_settings: {} },
            conversions_pixel_configs: { meta_access_token: "fixture", meta_api_version: "v26.0",
              send_atrio_view_content: destination === "atrio" && capi,
              send_whatsapp_view_content: destination === "whatsapp" && capi },
            atrio_meta_journey_events: { event_id: "claim" },
          };
          const query = { select: () => query, eq: () => query,
            maybeSingle: async () => ({ data: rows[table] }),
            upsert: () => { fixture.claims++; return query; },
            update: () => query,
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
      }
    }
    console.log(`${engine}: Pixel/CAPI independientes, deduplicación y vigencia de origen OK`);
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.viewContentFixture;
  }
}
