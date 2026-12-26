import { submitTestEvent } from "./submit_test_event.ts";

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
    const result = await submitTestEvent(request, (url, init) => {
      sent = url === request.apiUrl && init?.method === "POST" && init.body === JSON.stringify(request.body);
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
