import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { evaluateMetaReceipt, metaDeliveryExpired, metaDeliveryLimit, nextMetaDelivery } from "./meta_receipt.ts";

Deno.test("web delivery deadlines use the occurrence, with at most five claims", () => {
  const eventTime = 1_700_000_000;
  const now = eventTime * 1_000;
  const expiry = now + 86_400_000;
  for (const name of ["ViewContent", "InitiateCheckout"]) {
    assertEquals(metaDeliveryLimit(name), 5);
    assertEquals([1, 2, 3, 4, 5].map(claim => nextMetaDelivery(name, eventTime, claim, now)), [
      ...[1, 5, 25, 125].map(minutes => new Date(now + minutes * 60_000).toISOString()), null,
    ]);
    assertEquals(nextMetaDelivery(name, eventTime, 1, expiry - 500), new Date(expiry).toISOString());
    assertEquals(nextMetaDelivery(name, eventTime, 1, expiry), null);
    assertEquals(nextMetaDelivery(name, NaN, 1, now), null);
    assertEquals(nextMetaDelivery(name, eventTime, 0, now), null);
    assertEquals(metaDeliveryExpired(name, eventTime, expiry - 1), false);
    assertEquals(metaDeliveryExpired(name, eventTime, expiry), true);
  }
});

Deno.test("longer-lived conversions keep their own recovery budgets", () => {
  const eventTime = 1_700_000_000;
  const now = eventTime * 1_000;
  const expiry = now + 7 * 86_400_000;
  for (const name of ["Lead", "CompleteRegistration", "Purchase"]) {
    assertEquals(metaDeliveryExpired(name, eventTime, expiry - 1), false);
    assertEquals(nextMetaDelivery(name, eventTime, 1, expiry), null);
    const limit = name === "Purchase" ? 9 : 7;
    assertEquals(nextMetaDelivery(name, eventTime, limit, now), null);
    assertEquals(nextMetaDelivery(name, eventTime, limit - 1, now),
      new Date(now + (name === "Purchase" ? 60 : 5) * 60_000).toISOString());
  }
});

Deno.test("only explicit Graph access errors without a receipt defer a webchat Purchase", () => {
  for (const status of [400, 401, 403]) {
    for (const code of [190, "190", 102, 10, 200, 299]) {
      const receipt = evaluateMetaReceipt(status, JSON.stringify({ error: { code } }));
      assertEquals(receipt.accessRejected, true);
      assertEquals(receipt.retryable, false);
    }
  }
  for (const raw of ['{"error":{"code":100}}', '{"error":{"code":300}}', '{"error":{"code":"190abc"}}',
    '{"events_received":1,"error":{"code":190}}', "Access denied"]) {
    assertEquals(evaluateMetaReceipt(403, raw).accessRejected, undefined);
  }
  const time = 1_700_000_000;
  let now = time * 1000;
  const end = now + 7 * 86_400_000;
  for (const [index, minutes] of [15, 45, 180, 480, 720, 1440, 2880, 2880].entries()) {
    const due = nextMetaDelivery("Purchase", time, index + 1, now, true);
    now += minutes * 60_000;
    assertEquals(due, new Date(now).toISOString());
  }
  assertEquals(nextMetaDelivery("Purchase", time, 9, now, true), null);
  assertEquals(nextMetaDelivery("Purchase", time, 2, end, true), null);
  assertEquals(nextMetaDelivery("Lead", time, 1, now, true), nextMetaDelivery("Lead", time, 1, now));
});

Deno.test("Meta accepts only an explicit exact numeric receipt without an error", () => {
  assertEquals(evaluateMetaReceipt(200, '{"events_received":1}').accepted, true);
  assertEquals(evaluateMetaReceipt(201, '{"events_received":1,"fbtrace_id":"fixture"}').accepted, true);
  for (const body of ["", "<html>OK</html>", "null", "true", "1", "[]", "{}", '{"events_received":"1"}',
    '{"events_received":0}', '{"events_received":2}', '{"events_received":-1}', '{"events_received":1.5}']) {
    const receipt = evaluateMetaReceipt(200, body);
    assertEquals(receipt.accepted, false, body);
    assertEquals(receipt.retryable, true, body);
  }
  assertEquals(evaluateMetaReceipt(200, '{"events_received":1,"error":null}').accepted, false);
  assertEquals(evaluateMetaReceipt(400, '{"events_received":1}').accepted, false);
});

Deno.test("Meta errors preserve transient versus permanent retry behavior", () => {
  assertEquals(evaluateMetaReceipt(200, '{"error":{"is_transient":true}}').retryable, true);
  assertEquals(evaluateMetaReceipt(200, '{"error":{"code":190}}').retryable, false);
  assertEquals(evaluateMetaReceipt(400, '{"error":{"code":190}}').retryable, false);
  for (const status of [408, 429, 500, 503]) {
    assertEquals(evaluateMetaReceipt(status, "unavailable").retryable, true);
    assertEquals(evaluateMetaReceipt(status, '{"error":{}}').retryable, true);
  }
  assertEquals(evaluateMetaReceipt(400, "bad request").retryable, false);
});
