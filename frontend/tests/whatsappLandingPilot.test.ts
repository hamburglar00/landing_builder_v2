import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { usesWhatsAppLandingPilot, WHATSAPP_LANDING_PILOT_OWNER } from "../../supabase/functions/_shared/whatsapp-landing-pilot";

test("the configuration enables diagnostics for the pilot's WhatsApp landings only", () => {
  for (const template of [1, 2, 3, 4, 5, 6, 10]) {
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
      create role service_role;
      create table public.landings (id uuid primary key, user_id uuid not null, config jsonb);
    `);
    const migrations = [
      "20261030234129_entry_funnel_observability",
      "20261031132341_entry_funnel_chat_diagnostics",
      "20261104003407_entry_attempt_timings",
      "20261105193317_entry_render_timings",
      "20261110025708_entry_funnel_all_templates_provenance",
      "20261110163119_entry_funnel_navigation_delivery_observability",
      "20261120162200_optional_whatsapp_field_funnel",
      "20261210014456_template10_entry_funnel",
      "20261212045933_pilot_whatsapp_landing_diagnostics",
    ];
    for (const migration of migrations) {
      await db.exec(await readFile(new URL(`../../supabase/migrations/${migration}.sql`, import.meta.url), "utf8"));
    }
    await db.query("insert into public.landings values ($1,$2,$3),($4,$5,$3),($6,$2,$7)", [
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
  } finally {
    await db.close();
  }
});
