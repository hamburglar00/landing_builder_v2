import { assert, assertEquals, assertMatch } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { sendMktWhatsAppUsernameMeta } from "./mkt_whatsapp_username_meta.ts";

Deno.test("WhatsApp delivery respects the pixel and workspace and reserves the event once", async () => {
  const lead = {
    leadId: "inbox-row", userId: "owner", conversionId: "conversion",
    phone: "5491100000000", promo: "FX-4abc", occurredAt: Math.floor(Date.now() / 1000),
  };
  const tables: Record<string, Record<string, unknown>[]> = {
    conversions: [{
      id: lead.conversionId, user_id: lead.userId, landing_id: "landing", promo_code: lead.promo,
      pixel_id: "123456789", meta_pixel_id: "", fbc: "", fbp: "", from_meta_ads: false,
      currency: "ARS", test_event_code: "",
    }],
    conversions_pixel_configs: [{
      user_id: lead.userId, pixel_id: "123456789", meta_access_token: "fixture",
      meta_ads_only_capi: true, whatsapp_username_meta_event: "off",
    }],
    conversions_config: [{ user_id: lead.userId, meta_currency: "PYG", capi_workspace_settings: { ARS: false } }],
    atrio_meta_journey_events: [],
  };
  const db = {
    from(table: string) {
      let rows = tables[table];
      let selectedColumns: string[] | undefined;
      let patch: Record<string, unknown> | undefined;
      const updateRows = () => {
        if (patch) for (const row of rows) Object.assign(row, patch);
        return { error: null };
      };
      const query = {
        select: (columns: string) => {
          if (table === "conversions" || table === "conversions_config") {
            selectedColumns = columns.split(",");
            for (const column of selectedColumns) {
              assert(Object.hasOwn(tables[table][0], column), `Unknown ${table} column: ${column}`);
            }
          }
          return query;
        },
        eq: (key: string, value: unknown) => { rows = rows.filter((row) => row[key] === value); return query; },
        maybeSingle: async () => {
          updateRows();
          const row = rows[0];
          const data = row && selectedColumns
            ? Object.fromEntries(selectedColumns.map((column) => [column, row[column]]))
            : row ?? null;
          return { data, error: null };
        },
        upsert: (row: Record<string, unknown>) => {
          if (rows.some((current) => current.event_id === row.event_id)) rows = [];
          else { rows.push(row); rows = [row]; }
          return query;
        },
        update: (value: Record<string, unknown>) => { patch = value; return query; },
        then: (resolve: (value: { error: null }) => void) => resolve(updateRows()),
      };
      return query;
    },
  } as unknown as Parameters<typeof sendMktWhatsAppUsernameMeta>[0];

  const sent: { url: string; body: Record<string, any> }[] = [];
  const send: typeof fetch = async (url, options) => {
    sent.push({ url: String(url), body: JSON.parse(String((options as { body?: string } | undefined)?.body)) });
    return Response.json({ events_received: 1 });
  };

  async function expectOmission(leadId: string, reason: string, currency: string) {
    const sentBefore = sent.length;
    await sendMktWhatsAppUsernameMeta(db, { ...lead, leadId, inputTrace: { action: "PLAYER_USERNAME" } }, send);
    const trace = tables.atrio_meta_journey_events.at(-1)!;
    assertEquals(trace.delivery_status, "skipped");
    assertEquals(trace.input_payload, { action: "PLAYER_USERNAME" });
    assertEquals(trace.response_payload, { reason, currency });
    assertEquals(trace.request_payload, null);
    assertEquals(sent.length, sentBefore);
    return trace;
  }

  const unmapped = await expectOmission("unmapped", "milestone_not_mapped", "ARS");
  assertEquals(unmapped.event_name, null);
  tables.conversions_pixel_configs[0].whatsapp_username_meta_event = "InitiateCheckout";
  const workspaceDisabled = await expectOmission("ars-capi-off", "workspace_capi_disabled", "ARS");
  assertEquals(workspaceDisabled.event_name, "InitiateCheckout");
  tables.conversions_config[0].capi_workspace_settings = { ARS: true };
  await expectOmission("origin-filtered", "origin_filtered", "ARS");
  tables.conversions[0].pixel_id = "";
  await expectOmission("pixel-unavailable", "pixel_unavailable", "ARS");
  tables.conversions[0].pixel_id = "123456789";
  tables.conversions_pixel_configs[0].meta_access_token = "";
  tables.conversions[0].from_meta_ads = true;
  await expectOmission("pixel-capi-off", "pixel_capi_not_configured", "ARS");
  tables.conversions_pixel_configs[0].meta_access_token = "fixture";
  tables.conversions_config[0].capi_workspace_settings = { ARS: true, PYG: false };
  tables.conversions[0].currency = "ZZZ";
  await expectOmission("fallback-pyg", "workspace_capi_disabled", "PYG");
  tables.conversions[0].currency = "ARS";
  await Promise.all([sendMktWhatsAppUsernameMeta(db, lead, send), sendMktWhatsAppUsernameMeta(db, lead, send)]);
  tables.conversions_pixel_configs[0].whatsapp_username_meta_event = "CompleteRegistration";
  await sendMktWhatsAppUsernameMeta(db, lead, send);
  assertEquals(sent.length, 1);
  assertEquals(sent[0].url, "https://graph.facebook.com/v25.0/123456789/events");
  const [event] = sent[0].body.data;
  assertEquals(event.event_name, "InitiateCheckout");
  const trace = tables.atrio_meta_journey_events.find(row => row.event_id === event.event_id)!;
  assertMatch(event.user_data.ph[0], /^[a-f0-9]{64}$/);
  assertEquals(trace.delivery_status, "sent");
  assertEquals(trace.conversion_id, lead.conversionId);
  assertEquals(trace.source_milestone, "username_sent");
  assertEquals(trace.request_payload, { data: [{ event_name: event.event_name, event_id: event.event_id,
    event_time: event.event_time, action_source: event.action_source }] });
  assertEquals(trace.response_payload, { events_received: 1 });

  await sendMktWhatsAppUsernameMeta(db, { ...lead, leadId: "second-inbox-row" }, send);
  assertEquals(sent[1].body.data[0].event_name, "CompleteRegistration");

  tables.conversions_pixel_configs[0].whatsapp_milestone_meta_events = {
    first_message: "off", username_requested: "Lead", username_sent: "InitiateCheckout",
  };
  const mapped = { ...lead, leadId: "mapped-inbox-row" };
  await sendMktWhatsAppUsernameMeta(db, { ...mapped, milestone: "first_message" }, send);
  assertEquals(sent.length, 2);
  assertEquals(tables.atrio_meta_journey_events.at(-1)?.response_payload, { reason: "milestone_not_mapped", currency: "ARS" });
  await sendMktWhatsAppUsernameMeta(db, { ...mapped, milestone: "requested" }, send);
  await sendMktWhatsAppUsernameMeta(db, { ...mapped, milestone: "sent" }, send);
  assertEquals(sent.slice(2).map((item) => item.body.data[0].event_name), ["Lead", "InitiateCheckout"]);

  tables.conversions_pixel_configs[0].whatsapp_milestone_meta_events = {
    first_message: "Lead", username_requested: "off", username_sent: "InitiateCheckout",
  };
  const firstMessage = { ...mapped, leadId: "different-journey", milestone: "first_message" as const };
  await sendMktWhatsAppUsernameMeta(db, firstMessage, send);
  tables.conversions_pixel_configs[0].whatsapp_milestone_meta_events = {
    first_message: "CompleteRegistration", username_requested: "off", username_sent: "InitiateCheckout",
  };
  await sendMktWhatsAppUsernameMeta(db, firstMessage, send);
  assertEquals(sent.slice(4).map((item) => item.body.data[0].event_name), ["Lead"]);

  const rejection = { ...firstMessage, leadId: "rejected-test", inputTrace: { action: "FIRST_CUSTOMER_MESSAGE", action_event_id: "17" } };
  await sendMktWhatsAppUsernameMeta(db, rejection, async () => Response.json({
    error: { message: "untrusted personal data", code: 100, error_subcode: 2, fbtrace_id: "Trace-1" },
  }, { status: 400 }));
  const failed = tables.atrio_meta_journey_events.at(-1)!;
  assertEquals(failed.delivery_status, "failed");
  assertEquals(failed.http_status, 400);
  assertEquals(failed.input_payload, rejection.inputTrace);
  assertEquals(failed.response_payload, { error: { code: 100, error_subcode: 2 }, fbtrace_id: "Trace-1" });
  const network = { ...firstMessage, leadId: "timeout-test" };
  await sendMktWhatsAppUsernameMeta(db, network, async () => { throw Error("private network failure"); });
  assertEquals(tables.atrio_meta_journey_events.at(-1)?.response_payload, { outcome: "transport_error" });
  let attempts = 0;
  await sendMktWhatsAppUsernameMeta(db, network, () => { attempts++; return Promise.resolve(Response.json({ events_received: 1 })); });
  assertEquals(attempts, 0);

  const redelivery = { ...lead, leadId: "ars-capi-off", inputTrace: { action: "PLAYER_USERNAME" } };
  const claimsBeforeRedelivery = tables.atrio_meta_journey_events.length;
  const requestsBeforeRedelivery = sent.length;
  await Promise.all([
    sendMktWhatsAppUsernameMeta(db, redelivery, send),
    sendMktWhatsAppUsernameMeta(db, redelivery, send),
  ]);
  await sendMktWhatsAppUsernameMeta(db, redelivery, send);
  assertEquals(sent.length, requestsBeforeRedelivery + 1);
  assertEquals(tables.atrio_meta_journey_events.length, claimsBeforeRedelivery);
  const [recoveredEvent] = sent.at(-1)!.body.data;
  assertEquals(recoveredEvent.event_id, workspaceDisabled.event_id);
  assertEquals(recoveredEvent.event_time, lead.occurredAt);
  assertEquals(workspaceDisabled.delivery_status, "sent");
  assertEquals(workspaceDisabled.response_payload, { events_received: 1 });

  tables.conversions[0].landing_id = null;
  const claimsBefore = tables.atrio_meta_journey_events.length;
  const requestsBefore = sent.length;
  await sendMktWhatsAppUsernameMeta(db, { ...firstMessage, leadId: "unattributed-conversion" }, send);
  assertEquals(tables.atrio_meta_journey_events.length, claimsBefore);
  assertEquals(sent.length, requestsBefore);
});
