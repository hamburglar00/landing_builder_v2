import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migration = new URL("../../supabase/migrations/20261224183000_web_meta_recovery.sql", import.meta.url);

test("web Meta recovery reserves a pending milestone once and clears its context on completion", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create table public.atrio_meta_journey_events (
      event_id text primary key, delivery_status text not null, event_time bigint,
      event_name text, source_milestone text, request_payload jsonb
    );
    insert into public.atrio_meta_journey_events values
      ('whatsapp', 'pending', 1700000000, 'InitiateCheckout', 'username_sent', '{"channel":"whatsapp"}');
  `);
  await db.exec(await readFile(migration, "utf8"));
  await db.exec(`
    insert into public.atrio_meta_journey_events
      (event_id, delivery_status, event_time, event_name, source_milestone,
       web_delivery_context, web_delivery_due_at, web_delivery_attempts)
    values
      ('view', 'pending', 1700000000, 'ViewContent', 'landing_view', '{"fixture":1}', now(), 1),
      ('checkout', 'pending', 1700000001, 'InitiateCheckout', 'account_created', '{"fixture":2}', now(), 1);
  `);

  await t.test("only matching web events with valid retry data can carry context", async () => {
    for (const change of [
      "delivery_status = 'sent'", "delivery_status = 'failed'", "event_name = 'Lead'",
      "event_name = 'InitiateCheckout'", "source_milestone = 'account_created'",
      "source_milestone = null", "web_delivery_due_at = null", "web_delivery_context = null",
      "web_delivery_context = '[]'", "web_delivery_attempts = 0", "web_delivery_attempts = 6",
    ]) {
      await assert.rejects(
        db.query(`update public.atrio_meta_journey_events set ${change} where event_id = 'view'`),
        { code: "23514" }, change,
      );
    }
  });

  await t.test("two PATCHes from the same snapshot can advance the attempt only once", async () => {
    // PGlite serializes statements. Both workers read attempt 1 before either writes.
    const claim = () => db.query(`
      update public.atrio_meta_journey_events
         set web_delivery_attempts = 2, web_delivery_due_at = now() + interval '5 minutes'
       where event_id = 'view' and delivery_status = 'pending' and web_delivery_attempts = 1
       returning web_delivery_attempts, web_delivery_due_at > now() as deferred
    `);
    const results = await Promise.all([claim(), claim()]);
    assert.deepEqual(results.flatMap(result => result.rows), [{ web_delivery_attempts: 2, deferred: true }]);
    const due = await db.query(`
      select event_id from public.atrio_meta_journey_events
       where delivery_status = 'pending' and web_delivery_due_at <= now()
    `);
    assert.deepEqual(due.rows, [{ event_id: "checkout" }]);
  });

  await t.test("terminal updates erase transient context while WhatsApp remains independent", async () => {
    for (const [id, status, attempts] of [["view", "sent", 2], ["checkout", "failed", 1]] as const) {
      const finished = await db.query(`
        update public.atrio_meta_journey_events
           set delivery_status = $2, web_delivery_context = null, web_delivery_due_at = null
         where event_id = $1 and delivery_status = 'pending' and web_delivery_attempts = $3
         returning delivery_status, web_delivery_context, web_delivery_due_at, web_delivery_attempts
      `, [id, status, attempts]);
      assert.deepEqual(finished.rows, [{
        delivery_status: status, web_delivery_context: null, web_delivery_due_at: null, web_delivery_attempts: attempts,
      }]);
    }
    const whatsapp = await db.query(`
      select delivery_status, request_payload, web_delivery_attempts, web_delivery_context, web_delivery_due_at
        from public.atrio_meta_journey_events where event_id = 'whatsapp'
    `);
    assert.deepEqual(whatsapp.rows, [{
      delivery_status: "pending", request_payload: { channel: "whatsapp" },
      web_delivery_attempts: 0, web_delivery_context: null, web_delivery_due_at: null,
    }]);
    await assert.rejects(db.query(`
      update public.atrio_meta_journey_events
         set web_delivery_context = '{}', web_delivery_due_at = now(), web_delivery_attempts = 1
       where event_id = 'whatsapp'
    `), { code: "23514" });
  });
});
