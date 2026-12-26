import { handleTestEvent, submitTestEvent } from "./submit_test_event.ts";

const request = {
  apiUrl: "https://example.invalid/events?access_token=fixture-secret",
  body: { data: [{ user_data: { ph: "fixture-phone" } }], test_event_code: "fixture-code" },
  eventPayload: { event_id: "fixture-id" },
};

for (const test of [
  { status: 200, response: { events_received: 1, echo: request }, reason: "accepted" },
  { status: 200, response: { events_received: 0 }, reason: "unconfirmed_count" },
  { status: 403, response: { error: { code: 190, message: request.apiUrl } }, reason: "meta_error" },
  { status: 502, response: "fixture-raw-error", reason: "invalid_json" },
  { status: 0, response: null, reason: "transport_error" },
]) {
  Deno.test(`test delivery reports ${test.reason} without credentials or sample data`, async () => {
    let sent = false;
    const result = await submitTestEvent(request, "fixture-secret", (url, init) => {
      sent = url === "https://example.invalid/events" && init.method === "POST" &&
        init.cache === "no-store" && init.redirect === "error" && init.signal instanceof AbortSignal &&
        !init.signal.aborted && new Headers(init.headers).get("authorization") === "Bearer fixture-secret" &&
        init.body === JSON.stringify(request.body);
      if (!test.status) throw new Error(request.apiUrl);
      const body = typeof test.response === "string" ? test.response : JSON.stringify(test.response);
      return Promise.resolve(new Response(body, { status: test.status }));
    });
    if (!sent || result.status !== test.status || result.ok !== (test.reason === "accepted") ||
      (result.receipt?.reason ?? result.error) !== test.reason ||
      (test.status === 403 && !result.receipt?.accessRejected)) throw new Error("Unexpected test receipt");
    if (/fixture-|access_token|user_data|example\.invalid/.test(JSON.stringify(result))) {
      throw new Error("Sensitive value in test diagnostics");
    }
  });
}

Deno.test("a timed out response body retains the HTTP status without exposing the request", async () => {
  const result = await submitTestEvent(request, "fixture-secret", () => {
    const body = new ReadableStream({ start(controller) {
      controller.error(new DOMException(request.apiUrl, "TimeoutError"));
    } });
    return Promise.resolve(new Response(body, { status: 200 }));
  });
  if (result.ok || result.status !== 200 || result.error !== "transport_error" ||
    result.receipt !== null || JSON.stringify(result).includes("fixture-secret")) throw new Error("Unsafe timeout result");
});

function configOnly(overrides: Record<string, unknown> = {}) {
  return {
    from(table: string) {
      if (table !== "conversions_config") throw new Error("Unexpected access to player data");
      return {
        select() { return this; },
        eq(key: string, id: string) {
          if (key !== "user_id" || id !== "fixture-owner") throw new Error("Wrong account");
          return this;
        },
        maybeSingle() {
          return Promise.resolve({ error: null, data: {
            pixel_id: "123456", meta_api_version: "v26.0", meta_access_token: "fixture-secret",
            meta_currency: "USD", capi_workspace_settings: { ARS: false }, ...overrides,
          } });
        },
      };
    },
  } as unknown as Parameters<typeof handleTestEvent>[1];
}

function testInput(event: string, code: unknown = " TEST123 ") {
  return new Request("https://example.invalid", {
    method: "POST",
    body: JSON.stringify({
      event, test_event_code: code, user_id: "fixture-other", event_id: "fixture-event",
      event_time: 1, phone: "fixture-phone", user_data: { ph: "fixture-ph" }, valor: 123456789,
    }),
  });
}

for (const event of ["Contact", "Lead", "Purchase"]) {
  Deno.test(`${event} uses an independent synthetic sample on every submission`, async () => {
    const identities = new Set<string>();
    const ids = new Set<string>();
    for (let i = 0; i < 2; i++) {
      const before = Math.floor(Date.now() / 1000);
      let sent = false;
      const result = await handleTestEvent(testInput(event), configOnly(), "fixture-owner", (url, init) => {
        const payload = JSON.parse(String(init.body));
        const sample = payload.data[0];
        ids.add(sample.event_id);
        identities.add(sample.user_data.external_id);
        sent = url === "https://graph.facebook.com/v26.0/123456/events" &&
          payload.test_event_code === "TEST123" && payload.data.length === 1 && sample.event_name === event &&
          /^[a-f0-9-]{36}$/.test(sample.event_id) && sample.event_time >= before &&
          sample.event_time <= Math.floor(Date.now() / 1000) &&
          Object.keys(sample.user_data).sort().join(",") === "client_user_agent,em,external_id" &&
          !String(init.body).includes("fixture-") &&
          (event === "Purchase"
            ? sample.custom_data.currency === "USD" && sample.custom_data.value === 0 && sample.custom_data.purchase_type === "first"
            : !sample.custom_data);
        return Promise.resolve(Response.json({ events_received: 1, echo: payload }));
      });
      if (!sent || result.status !== 200 || !("sampleRowSource" in result.body) || result.body.sampleRowSource !== "fake" ||
        /fixture-|TEST123|event_id|user_data|access_token/.test(JSON.stringify(result.body))) {
        throw new Error("Unexpected synthetic request or response");
      }
    }
    if (ids.size !== 2 || identities.size !== 2) throw new Error("Reused synthetic identifiers");
  });
}

Deno.test("rejects invalid test or pixel settings and checks the configured workspace before sending", async () => {
  const blocked = () => { throw new Error("Unexpected send"); };
  for (const [req, config, status] of [
    [testInput("Purchase", "  "), {}, 400],
    [testInput("Purchase", {}), {}, 400],
    [testInput("Unknown"), {}, 400],
    [testInput("Lead"), { pixel_id: "123/other" }, 400],
    [testInput("Lead"), { meta_api_version: "v26.0?x" }, 400],
    [testInput("Purchase"), { capi_workspace_settings: { USD: false, ARS: true } }, 409],
  ] as const) {
    const result = await handleTestEvent(req, configOnly(config), "fixture-owner", blocked);
    if (result.status !== status) throw new Error("Wrong preflight result");
  }
});
