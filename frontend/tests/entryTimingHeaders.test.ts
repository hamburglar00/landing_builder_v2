import assert from "node:assert/strict";
import test from "node:test";
import { provisionRequestDiagnostics, safeProvisionTiming, separatePreparationTiming, template7ServerTiming } from "../lib/reyDeAses/performance.server";

test("separates API2 handler time from transit and accepts only a task region", () => {
  const headers = new Headers({ "x-provision-region": "us-east-1", "server-timing": "atrio_provider_create;dur=80, atrio_total;dur=120" });
  assert.deepEqual(provisionRequestDiagnostics(headers, 131.8), {
    api2_region: "us-east-1", round_trip_to_headers_ms: 132, api2_total_ms: 120, outside_api2_handler_ms: 12,
  });
  assert.equal(provisionRequestDiagnostics(headers, 100).outside_api2_handler_ms, null);
  headers.set("x-provision-region", "untrusted value");
  headers.delete("server-timing");
  assert.deepEqual(provisionRequestDiagnostics(headers, 40), {
    api2_region: null, round_trip_to_headers_ms: 40, api2_total_ms: null, outside_api2_handler_ms: null,
  });
});

test("provider timings forward only bounded numeric phases and discard descriptions/unknown headers", () => {
  const timing = safeProvisionTiming('atrio_database_lookup;dur=12, atrio_provider_create;dur=940, username;desc="private", atrio_local_finalize;dur=20, atrio_provider_verify;dur=99999999');
  assert.equal(timing, "atrio_database_lookup;dur=12, atrio_provider_create;dur=940, atrio_local_finalize;dur=20");
  const result = template7ServerTiming(1000, true, { context: 50, identity: 30 }, timing);
  assert.match(result, /t7-account;dur=1000;desc="created"/);
  assert.match(result, /atrio_provider_create;dur=940/);
  assert.doesNotMatch(result, /private|username|99999999/);
  assert.equal(safeProvisionTiming("x".repeat(1025)), "");
});

test("preserves fractional API2 timings and the complete legacy gateway header for a cold account", () => {
  const durations = safeProvisionTiming([
    "atrio_database_lookup;dur=12.4", "atrio_provider_create;dur=1173.4", "atrio_provider_verify;dur=17.8",
    "atrio_local_finalize;dur=10.0", "atrio_manager_lookup;dur=8.7", "atrio_provider_configuration;dur=0.1",
    "atrio_manager_authentication;dur=118.5", "atrio_player_create;dur=1042.6", "atrio_player_create;dur=20",
  ].join(", "));
  const headers = new Headers({ "Server-Timing": template7ServerTiming(1300, true, {context: 45}, durations) });
  separatePreparationTiming(headers);
  assert.equal(headers.get("Server-Timing"), 't7-account;dur=1300;desc="created", t7-context;dur=45, atrio_database_lookup;dur=12, atrio_provider_create;dur=1173, atrio_provider_verify;dur=18, atrio_local_finalize;dur=10');
  assert.equal(headers.get("X-Entry-Provision-Timing"), "atrio_manager_lookup;dur=9, atrio_provider_configuration;dur=0, atrio_manager_authentication;dur=119, atrio_player_create;dur=1043");
  assert.equal(safeProvisionTiming('atrio_player_create;dur=86400000.1, atrio_manager_lookup;dur=3;desc="private", atrio_provider_create;dur=-4'), "");
});

test("does not synthesize timings when an older API2 or recovered account omits them", () => {
  const headers = new Headers({ "Server-Timing": template7ServerTiming(10, false, {}) });
  separatePreparationTiming(headers);
  assert.equal(headers.get("Server-Timing"), 't7-account;dur=10;desc="recovered"');
  assert.equal(headers.get("X-Entry-Provision-Timing"), null);
});
