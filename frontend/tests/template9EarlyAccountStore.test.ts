import assert from "node:assert/strict";
import test from "node:test";
import { earlyAccountStore } from "../lib/reyDeAses/early-account.server";

const job = { key: "a".repeat(64), worker: "11111111-1111-4111-8111-111111111111", expires: "2026-12-22T18:00:00.000Z", early: true };
const env = { TEMPLATE9_EARLY_ACCOUNT_STORE: "atrio", INTERNAL_CHAT_ORIGIN: "https://atrio.test", INTERNAL_CHAT_PLAYER_RESOLVE_KEY: "k".repeat(40) };

function atrio(answer: (body: Record<string, unknown>) => Response) {
  const requests: { url: string; authorization: string | null; body: Record<string, unknown> }[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    requests.push({ url: String(input), authorization: new Headers(init?.headers).get("authorization"), body });
    return answer(body);
  }) as typeof fetch;
  return { requests, store: earlyAccountStore(env, fetcher)! };
}

test("the Atrio store sends Builder's claim and reads every state the database store returns", async () => {
  const states = [{ state: "claimed" }, { state: "pending" }, { state: "delivered" }, { state: "expired" }, { state: "ready", sealed: "abc" }];
  for (const state of states) {
    const { requests, store } = atrio(() => Response.json(state));
    assert.deepEqual(await store.claim(job), state);
    assert.deepEqual(requests, [{ url: "https://atrio.test/api/gateway/early-account-jobs", authorization: "Bearer " + env.INTERNAL_CHAT_PLAYER_RESOLVE_KEY,
      body: { op: "claim", key: job.key, worker: job.worker, expires: job.expires, early: true } }]);
  }
  const { requests, store } = atrio(body => Response.json({ ok: body.op === "renew" || body.delivered === false }));
  assert.equal(await store.renew(job), true);
  assert.equal(await store.finish(job, "sealed", false), true);
  assert.equal(await store.finish(job, null, true), false);
  assert.deepEqual(requests.map(request => request.body), [
    { op: "renew", key: job.key, worker: job.worker },
    { op: "finish", key: job.key, worker: job.worker, sealed: "sealed", delivered: false },
    { op: "finish", key: job.key, worker: job.worker, sealed: null, delivered: true },
  ]);
});

test("an Atrio without the route is an unavailable store; a failing one is an error, never a claim", async () => {
  assert.deepEqual(await atrio(() => new Response(null, { status: 404 })).store.claim(job), { state: "unavailable" });
  for (const answer of [() => new Response(null, { status: 503 }), () => Response.json({ state: "owned" }), () => Response.json({ state: "ready" })])
    await assert.rejects(atrio(answer).store.claim(job));
  await assert.rejects(atrio(() => new Response(null, { status: 500 })).store.finish(job, "sealed", false));
});

test("the switch decides the store and an incomplete Atrio configuration gives none", () => {
  assert.equal(earlyAccountStore({ ...env, INTERNAL_CHAT_ORIGIN: undefined }), null);
  assert.equal(earlyAccountStore({ ...env, INTERNAL_CHAT_PLAYER_RESOLVE_KEY: undefined }), null);
  // Any other value keeps Builder's database, which needs its own credentials.
  assert.equal(earlyAccountStore({ ...env, TEMPLATE9_EARLY_ACCOUNT_STORE: undefined }), null);
  assert.notEqual(earlyAccountStore({ SUPABASE_URL: "https://db.test", SUPABASE_SERVICE_ROLE_KEY: "service" }), null);
});
