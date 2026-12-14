import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { usesWhatsAppLandingPilot, WHATSAPP_LANDING_PILOT_OWNER } from "../../supabase/functions/_shared/whatsapp-landing-pilot";

test("the configuration enables diagnostics for the pilot's WhatsApp landings only", () => {
  for (const template of [1, 2, 3, 4, 5, 6, 10, 11]) {
    const stored = { template: `template${template}` };
    assert.equal(usesWhatsAppLandingPilot(WHATSAPP_LANDING_PILOT_OWNER, template, stored), true);
    assert.equal(usesWhatsAppLandingPilot(randomUUID(), template, stored), false);
  }
  for (const template of [7, 8, 9]) {
    assert.equal(usesWhatsAppLandingPilot(WHATSAPP_LANDING_PILOT_OWNER, template, { template: `template${template}` }), false);
  }
  assert.equal(usesWhatsAppLandingPilot(WHATSAPP_LANDING_PILOT_OWNER, 2, { template: "template2", ctaDestination: "atrio" }), false);
  assert.equal(usesWhatsAppLandingPilot(WHATSAPP_LANDING_PILOT_OWNER, 2, { template: "template1" }), false);
});

test("the actual collector stores closed pilot events and refuses them for another tenant", async () => {
  const db = new PGlite();
  const pilotLanding = randomUUID();
  const unrelatedLanding = randomUUID();
  const atrioLanding = randomUUID();
  const flow = randomUUID();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create table public.landings (id uuid primary key, user_id uuid not null, config jsonb, landing_config jsonb);
      create table public.conversions (id uuid primary key);
      create table public.atrio_meta_journey_events (
        event_name text check (event_name in ('ViewContent','Lead','InitiateCheckout','CompleteRegistration'))
      );
      alter table public.landings enable row level security;
      grant select, insert, update on public.landings to authenticated;
      create policy test_insert on public.landings for insert to authenticated with check (true);
      create policy test_select on public.landings for select to authenticated using (true);
      create policy test_update on public.landings for update to authenticated using (true) with check (true);
    `);
    const migrations = [
      "20261008203009_template7_rate_limits",
      "20261030234129_entry_funnel_observability",
      "20261031132341_entry_funnel_chat_diagnostics",
      "20261104003407_entry_attempt_timings",
      "20261105193317_entry_render_timings",
      "20261110025708_entry_funnel_all_templates_provenance",
      "20261110163119_entry_funnel_navigation_delivery_observability",
      "20261120162200_optional_whatsapp_field_funnel",
      "20261126120000_entry_preparation_milestones",
      "20261210014456_template10_entry_funnel",
      "20261212045933_pilot_whatsapp_landing_diagnostics",
      "20261212143129_template11_landing_pilot",
    ];
    for (const migration of migrations) {
      await db.exec(await readFile(new URL(`../../supabase/migrations/${migration}.sql`, import.meta.url), "utf8"));
    }
    await db.query("insert into public.landings(id,user_id,config) values ($1,$2,$3),($4,$5,$3),($6,$2,$7)", [
      pilotLanding, WHATSAPP_LANDING_PILOT_OWNER, { template: "template2" },
      unrelatedLanding, randomUUID(), atrioLanding, { template: "template2", ctaDestination: "atrio" },
    ]);
    const event = (name: string) => ({ id: randomUUID(), name, elapsed_ms: 310 });
    const write = async (landing: string, events: object[]) => (await db.query<{ accepted: boolean }>(
      "select public.record_entry_funnel_events($1,$2,2,$3::jsonb) as accepted",
      [landing, flow, JSON.stringify(events)],
    )).rows[0].accepted;
    assert.equal(await write(pilotLanding, [event("wa_email_focus")]), true);
    assert.equal(await write(unrelatedLanding, [event("wa_cta_tapped")]), false);
    assert.equal(await write(atrioLanding, [event("wa_cta_tapped")]), false);
    assert.equal(await write(pilotLanding, [{ ...event("wa_email_focus"), value: "fixture-private@example.invalid" }]), false);
    assert.equal(await write(unrelatedLanding, [event("outbound_requested")]), true);
    assert.deepEqual((await db.query("select event_name from public.entry_funnel_events order by event_name")).rows, [
      { event_name: "outbound_requested" }, { event_name: "wa_email_focus" },
    ]);
    const template11 = randomUUID();
    const outsider = randomUUID();
    await db.exec("set role authenticated");
    await db.query("insert into public.landings(id,user_id,config) values ($1,$2,$3)", [
      template11, WHATSAPP_LANDING_PILOT_OWNER, { template: "template11" },
    ]);
    for (const [config, published] of [
      [{ template: "template11" }, null],
      [{ template: "template2", metaMatrix: {} }, null],
      [{ template: "template2" }, { tracking: { metaMatrix: {} } }],
    ]) {
      await assert.rejects(db.query("insert into public.landings values ($1,$2,$3,$4)", [
        randomUUID(), outsider, config, published,
      ]), /row-level security/);
    }
    await db.query("insert into public.landings values ($1,$2,$3,$4)", [
      randomUUID(), outsider, { template: "template2", metaMatrix: null }, { tracking: { metaMatrix: null } },
    ]);
    await assert.rejects(db.query("update public.landings set config = $1 where id = $2", [
      { template: "template11" }, unrelatedLanding,
    ]), /row-level security/);
    await db.exec("reset role");
    const eleven = await db.query<{ accepted: boolean }>(
      "select public.record_entry_funnel_events($1,$2,11,$3::jsonb) as accepted",
      [template11, flow, JSON.stringify([event("credentials_visible"), event("outbound_requested")])],
    );
    assert.equal(eleven.rows[0].accepted, true);

    const agencyKey = "a".repeat(64);
    const firstKey = "b".repeat(64);
    const secondKey = "c".repeat(64);
    const consume = async (attempt: string) => (await db.query<{ allowed: boolean }>(
      "select public.consume_t11_agency_slot($1,$2) as allowed", [agencyKey, attempt],
    )).rows[0].allowed;
    const hits = async (key: string) => (await db.query<{ hits: number }>(
      "select hits from public.template7_rate_limit_buckets where bucket_key = $1", [key],
    )).rows[0]?.hits;
    await db.exec("set role authenticated");
    await assert.rejects(consume(firstKey), /permission denied/);
    await db.exec("set role service_role");
    assert.deepEqual(await Promise.all([consume(firstKey), consume(firstKey)]), [true, true]);
    assert.equal(await hits(agencyKey), 1);
    await db.query("update public.template7_rate_limit_buckets set hits = 600 where bucket_key = $1", [agencyKey]);
    assert.equal(await consume(secondKey), false);
    assert.equal(await hits(secondKey), undefined);
    assert.equal(await consume(firstKey), true);
    assert.equal(await hits(agencyKey), 600);
    await db.query("update public.template7_rate_limit_buckets set expires_at = now() - interval '1 second' where bucket_key = $1", [agencyKey]);
    assert.equal(await consume(secondKey), true);
    assert.equal(await hits(agencyKey), 1);
  } finally {
    await db.close();
  }
});
