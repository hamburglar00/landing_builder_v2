import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { ConversionChannelCell, ConversionTableHeader, estadoBadge } from "../components/conversiones/ConversionPageUi";
import { ConversionAttributionDetails, ConversionCapiCell, ConversionRowDetailCell, ConversionRowIdCell, renderConversionJourneyCell } from "../components/conversiones/ConversionCapiCell";
import { ConversionColumnCheckbox, ConversionMilestonePayloadPermissions } from "../components/conversiones/ConversionColumnCheckbox";
import { readConversionMilestone } from "../components/conversiones/conversionMilestones";
import type { ConversionRow } from "../lib/conversionsDb";
import type { MetaCapiTrace } from "../lib/conversionCapiTrace";
import { getCapiColumn, readCapiColumn } from "../components/conversiones/conversionCapiColumns";
import {
  ALL_COLUMNS,
  ATTRIBUTION_DETAIL_COLUMNS,
  CONFIGURABLE_COLUMNS,
  columnLabel,
  columnTooltip,
  columnsForTableView,
  columnsForInteractiveTable,
  clearConfiguredTableColumns,
  interactiveTableColumnCount,
  prepareConversionTableRow,
  FRIENDLY_HIDDEN_COLUMNS,
  displayConversionStage,
  displayInternalConversionStage,
  conversionRowColor,
  displayMetaOriginEvidence,
  type ConversionColumnKey,
} from "../components/conversiones/conversionPageShared";

test("the canonical registration stage displays the actual CompleteRegistration event", () => {
  assert.equal(displayConversionStage({estado:"registration",source_platform:"landing"}),"CompleteRegistration");
  assert.equal(displayConversionStage({estado:"lead",source_platform:"landing"}),"lead");
  assert.equal(displayConversionStage({estado:"lead",source_platform:"whatsapp_cloud_api"}),"LeadSubmitted");
});

test("historical rows without journey traces retain their stored Meta stage in the table and PDF", async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL ??= "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "test-anon-key";
  const { conversionPdfCellText } = await import("../components/conversiones/exportConversionTablePdf");
  for (const capi_traces of [undefined, []]) {
    const historical = { capi_traces, estado: "lead", source_platform: "whatsapp_cloud_api",
      contact_event_id: "original-cta", lead_event_id: "original-lead", lead_status_capi: "skipped_lead_capi_disabled" } as ConversionRow;
    assert.equal(displayConversionStage(historical), "LeadSubmitted");
    assert.equal(conversionPdfCellText(historical, "estado"), "LeadSubmitted");
    assert.equal(displayConversionStage({ ...historical, estado: "registration" }), "CompleteRegistration");
    assert.equal(displayConversionStage({ ...historical, estado: "contact", purchase_event_id: "old-copy" }), "contact");
  }
});

test("the table and PDF distinguish operational stages from accepted Meta events", () => {
  const row = { internal_events_version: 1, cta_clicked_event_id: "cta", cta_clicked_event_time: 100,
    contact_event_id: "cta", lead_event_id: "cta", lead_status_capi: "enviado", estado: "lead" };
  assert.equal(displayConversionStage(row), "lead");
  assert.equal(displayInternalConversionStage(row), "Clic en el CTA");
  assert.equal(displayInternalConversionStage(row, true), "cta_clicked");
  assert.equal(displayInternalConversionStage({ ...row, conversation_started_event_id: "human-message" }), "Conversación iniciada");
  assert.equal(displayMetaOriginEvidence({ classification: "meta_ads", method: "meta_campaign", parameters: ["utm_source", "utm_medium"], values: {} }), "meta_campaign · utm_source, utm_medium");
  assert.deepEqual(columnsForTableView(["phone", "estado"], "friendly"), ["phone", "internal_event", "estado"]);
});

test("an internal conversation without a public event does not invent a Meta Lead", () => {
  const row = { internal_events_version: 1, conversation_started_event_id: "human-message", estado: "lead", lead_event_id: "" };
  assert.equal(displayConversionStage(row), "Sin evento Meta");
  assert.equal(displayInternalConversionStage(row), "Conversación iniciada");
  assert.equal(displayConversionStage({ ...row, internal_events_version: null }), "lead");
  assert.equal(displayConversionStage({ ...row, lead_event_id: "actual-meta-lead" }), "lead");
  const registered = { ...row, conversation_started_event_id: "", confirmed_registration_event_id: "created-account" };
  assert.equal(displayInternalConversionStage(registered), "Cuenta creada");
  assert.equal(displayConversionStage(registered), "Sin evento Meta");
});

test("an unmapped gateway greeting keeps the selected CTA color without overriding a purchase", () => {
  const cta = { internal_events_version: 1, cta_clicked_event_id: "cta-a", lead_event_id: "cta-a", estado: "lead" };
  const account = { ...cta, confirmed_registration_event_id: "account-a" };
  const entry = { ...account, gateway_entry_event_id: "greeting-a", gateway_entry_event_time: 100 };
  const message = { ...entry, conversation_started_event_id: "human-a" };
  assert.equal(conversionRowColor(cta), "bg-amber-950/18");
  assert.equal(conversionRowColor(account), conversionRowColor(cta));
  assert.equal(displayInternalConversionStage(entry), "Ingresó al gateway");
  assert.equal(displayInternalConversionStage(entry, true), "gateway_visible_entry");
  assert.equal(conversionRowColor(entry), "bg-amber-950/18");
  assert.equal(displayInternalConversionStage(message), "Conversación iniciada");
  assert.equal(conversionRowColor(message), conversionRowColor(entry));
  assert.equal(displayConversionStage(entry), displayConversionStage(cta));
  const paid = { ...message, purchase_confirmed_event_id: "purchase-a" };
  assert.equal(displayInternalConversionStage(paid), "El usuario cargó");
  assert.equal(conversionRowColor(paid), "bg-rose-950/18");
  assert.equal(conversionRowColor({ ...paid, purchase_type: "repeat" }), "bg-violet-950/20");
});

function trace(name: MetaCapiTrace["event_name"], event_time: number, milestone: string): MetaCapiTrace {
  return { event_id: `${name}-${event_time}`, event_name: name, event_time, source_milestone: milestone,
    delivery_status: "pending", http_status: null, events_received: null, input_payload: null, request_payload: null, response_payload: null };
}

test("both table views place the channel after ID and keep each enabled milestone beside its own event", () => {
  const enabled: ConversionColumnKey[] = ["phone", "mkt_username_requested_at", "lead_bot_phone", "lead_attribution_status"];
  for (const view of ["technical", "friendly"] as const) {
    const columns = columnsForInteractiveTable(enabled, view);
    const html = renderToStaticMarkup(createElement(ConversionTableHeader, { columns, view }));
    const headings = [...html.matchAll(/<th\b[^>]*>([^<]+)<\/th>/g)].map(match => match[1]);
    assert.deepEqual(headings.slice(0, 3), view === "technical" ? ["ID", "timestamp", "attention_channel"] : ["Registro", "Fecha y hora", "Canal"]);
    assert.deepEqual(headings.slice(-2), view === "technical" ? ["username_requested_meta_event", "Detalle"] : ["El jugador solicitó usuario", "Evento Meta · Pedido de usuario"]);
    assert.equal(headings.length, interactiveTableColumnCount(columns, view));
    assert.equal(renderToStaticMarkup(createElement(ConversionRowIdCell, { id: 7 })).replace(/<[^>]+>/g, ""), "7");
    assert.ok(!columns.includes("lead_bot_phone"));
    assert.equal(columns.includes("lead_attribution_status"), view === "technical");
  }
  const status = columnsForInteractiveTable(ALL_COLUMNS, "technical").filter(column => column.endsWith("_status_capi"));
  assert.deepEqual(status, ["view_content_status_capi", "contact_status_capi", "registration_status_capi", "lead_status_capi", "initiate_checkout_status_capi", "purchase_status_capi"]);
  const middleJourney: ConversionColumnKey[] = [
    "confirmed_registration_event_time", "registration_status_capi", "gateway_entry_event_time",
    "conversation_started_event_time", "lead_status_capi", "mkt_username_requested_at",
    "mkt_username_sent_at", "initiate_checkout_status_capi",
  ];
  assert.deepEqual(columnsForInteractiveTable([...middleJourney].reverse(), "technical"), middleJourney);
  assert.deepEqual(columnsForInteractiveTable([
    "purchase_status_capi", "contact_status_capi", "cta_clicked_event_time", "view_content_status_capi",
    "view_content_event_id", "sendContactPixel", "view_content_event_time", "contact_event_id",
  ], "technical"), [
    "view_content_event_id", "view_content_event_time", "view_content_status_capi", "cta_clicked_event_time",
    "sendContactPixel", "contact_event_id", "contact_status_capi", "purchase_status_capi",
  ]);
  const atrio = renderToStaticMarkup(createElement(ConversionChannelCell, { channel: "atrio" }));
  const whatsapp = renderToStaticMarkup(createElement(ConversionChannelCell, { channel: "whatsapp" }));
  assert.match(atrio, /^<td class="[^"]*">Atrio<\/td>$/);
  assert.match(whatsapp, /^<td class="[^"]*">WhatsApp<\/td>$/);
  assert.match(renderToStaticMarkup(createElement(ConversionChannelCell, { channel: null })), /title="Canal sin identificar">-<\/td>/);
});

test("the client column picker has a tooltip for every option and keeps historical preference keys", () => {
  for (const column of [...CONFIGURABLE_COLUMNS, ...ATTRIBUTION_DETAIL_COLUMNS]) {
    assert.notEqual(columnTooltip(column), column);
    assert.ok(ALL_COLUMNS.includes(column));
  }
  assert.ok(ALL_COLUMNS.includes("lead_bot_phone"));
  assert.ok(!CONFIGURABLE_COLUMNS.includes("lead_bot_phone"));
  assert.match(renderToStaticMarkup(createElement(ConversionColumnCheckbox, {
    column: "mkt_username_requested_at", checked: true, onChange() {},
  })), /title="Fecha del pedido de usuario[^\"]*columna contigua del evento de Meta/);
  assert.equal(columnLabel("lead_payload_raw", "technical"), "conversation_input_payload");
});

test("only the agreed duplicates leave the table, and JSON access is independently configurable", () => {
  const hidden = [
    "lead_player_username", "lead_atrio_id", "lead_atrio_players_id",
    "registration_bot_phone", "registration_player_username", "registration_agency_id", "registration_incoming_promo_code",
    "registration_atrio_id", "registration_atrio_players_id", "purchase_player_username", "purchase_atrio_id", "purchase_atrio_players_id",
    "contact_event_time", "lead_event_time", "registration_event_time", "purchase_event_time",
    "contact_payload_raw", "lead_payload_raw", "registration_payload_raw", "purchase_payload_raw",
  ] as const;
  for (const column of hidden) {
    assert.ok(ALL_COLUMNS.includes(column));
    assert.ok(!CONFIGURABLE_COLUMNS.includes(column));
    assert.deepEqual(columnsForInteractiveTable([column], "technical"), []);
    assert.ok(clearConfiguredTableColumns(new Set([column])).has(column));
  }
  for (const column of ["form_fn", "form_ln", "form_email", "form_phone", "clientIP", "agentuser", "sendContactPixel",
    "fbp", "fbc", "ctwa_clid", "meta_pixel_id", "test_event_code", "lead_event_id", "registration_attribution_status",
    "lead_attribution_status", "purchase_attribution_status"] as const) {
    assert.ok(CONFIGURABLE_COLUMNS.includes(column));
  }
  const permissions = renderToStaticMarkup(createElement(ConversionMilestonePayloadPermissions, {
    enabled: new Set<ConversionColumnKey>(["lead_payload_raw"]), onToggle() {},
  }));
  assert.match(permissions, /JSON de hitos en Vista técnica/);
  assert.match(permissions, /checked=""\/><span[^>]*>Conversación iniciada<\/span>/);
  assert.doesNotMatch(permissions, /lead_payload_raw|conversation_input_payload/);
});

test("clearing table columns preserves attribution detail and other hidden legacy preferences", () => {
  const previous = new Set<ConversionColumnKey>(["phone", "lead_attribution_status", "lead_gerencia_label", "lead_bot_phone", "purchase_attribution_conversion_id"]);
  const next = clearConfiguredTableColumns(previous);
  assert.deepEqual([...next], ["lead_gerencia_label", "lead_bot_phone", "purchase_attribution_conversion_id"]);
  assert.equal(previous.size, 5);
  assert.ok(!columnsForInteractiveTable([...next], "technical").length);
});

test("the attribution detail only displays enabled gerencia and reference fields for its stage", () => {
  const row = { lead_attribution_status: "lead-match", lead_gerencia_label: "Conversación A", lead_attribution_conversion_id: "lead-origin",
    purchase_attribution_status: "purchase-match", purchase_gerencia_label: "Compra B", purchase_attribution_conversion_id: "purchase-origin" } as ConversionRow;
  for (const stage of ["lead", "purchase"] as const) {
    const gerencia = `${stage}_gerencia_label` as const;
    const reference = `${stage}_attribution_conversion_id` as const;
    const render = (enabledColumns: ConversionColumnKey[]) => renderToStaticMarkup(createElement(ConversionAttributionDetails,
      { row, stage, enabledColumns: new Set(enabledColumns) }));
    const resolutionOnly = render([`${stage}_attribution_status`]);
    assert.ok(resolutionOnly.includes(`${stage}-match`));
    assert.doesNotMatch(resolutionOnly, /Gerencia resuelta|Fila de referencia|lead-origin|purchase-origin|Conversación A|Compra B/);
    assert.ok(render([gerencia]).includes(row[gerencia]!));
    assert.doesNotMatch(render([gerencia]), /Fila de referencia/);
    assert.ok(render([reference]).includes(row[reference]!));
    assert.doesNotMatch(render([reference]), /Gerencia resuelta/);
    assert.ok(render([...ALL_COLUMNS]).includes(row[gerencia]!));
    assert.ok(render([...ALL_COLUMNS]).includes(row[reference]!));
  }
});

test("Atrio milestone timestamps stay in the interactive table and out of the PDF column list", () => {
  const columns = ["confirmed_registration_event_time", "gateway_entry_event_time"] as const;
  assert.deepEqual(columnsForTableView(columns, "friendly"), []);
  assert.deepEqual(columnsForInteractiveTable(columns, "friendly"), [...columns]);
  assert.deepEqual(columnsForInteractiveTable(columns, "technical"), [...columns]);
});

test("a milestone shows only its associated Meta event and respects recorded omissions", () => {
  const skipped = { ...trace("InitiateCheckout", 12, "username_requested"), delivery_status: "skipped" as const };
  const off = { ...trace(null, 13, "username_sent"), delivery_status: "skipped" as const, response_payload: { reason: "milestone_not_mapped" } };
  const row = { capi_traces: [trace("ViewContent", 10, "landing_view"), skipped, off],
    mkt_username_requested_at: "2026-01-01T00:00:12Z", mkt_username_sent_at: "2026-01-01T00:00:13Z" } as ConversionRow;
  assert.equal(readConversionMilestone(row, "mkt_username_requested_at", "whatsapp").label, "InitiateCheckout · Omitido");
  assert.equal(readConversionMilestone(row, "mkt_username_sent_at", "whatsapp").label, "No aplica");
  assert.equal(readConversionMilestone({ ...row, capi_traces: undefined }, "mkt_username_sent_at", "whatsapp").label, "Sin consultar");
  assert.equal(readConversionMilestone(row, "conversation_started_event_time", "whatsapp").label, "Sin registro");
  assert.equal(readConversionMilestone({} as ConversionRow, "mkt_username_sent_at", "atrio").unavailable, "No aplica");
  const captured = { internal_events_version: 1, cta_clicked_event_id: "cta", contact_event_id: "cta",
    conversation_started_event_id: "atrio-conversation:first", lead_event_id: "later-observation",
    contact_payload_raw: JSON.stringify({ source_platform: "landing", landing_cta_event_version: 1, cta_destination: "atrio",
      contact_event_id: "cta", landing_cta_meta_event: "CompleteRegistration" }),
    conversation_started_payload_raw: '{"action":"INTERNAL_CONVERSATION_STARTED"}', lead_payload_raw: '{"action":"LEAD"}',
  } as ConversionRow;
  assert.equal(readConversionMilestone(captured, "cta_clicked_event_time", "atrio").label, "CompleteRegistration");
  assert.equal(readConversionMilestone(captured, "conversation_started_event_time", "atrio").label, "No aplica");
  assert.equal(readConversionMilestone(captured, "conversation_started_event_time", "atrio").incoming, captured.conversation_started_payload_raw);
  assert.equal(readConversionMilestone(captured, "confirmed_registration_event_time", "atrio").occurred, false);
});

test("one projection serves the row color, summary and cells without moving the highlight after a late message", () => {
  const rawRow = { internal_events_version: 1, conversation_started_event_id: "message", conversation_started_event_time: 200,
    purchase_confirmed_event_id: "paid", purchase_confirmed_event_time: 100, purchase_event_id: "paid",
    purchase_payload_raw: '{"action":"PURCHASE"}', purchase_status_capi: "enviado" } as ConversionRow;
  let projections = 0;
  const row = new Proxy(rawRow, { ownKeys(target) { projections++; return Reflect.ownKeys(target); } });
  const journey = prepareConversionTableRow(row);
  const message = renderConversionJourneyCell(row, "conversation_started_event_time", new Set(), "technical", "whatsapp", journey);
  const hiddenJson = renderConversionJourneyCell(row, "purchase_confirmed_event_time", new Set(["purchase_confirmed_event_time"]), "technical", "whatsapp", journey);
  const visibleJson = renderConversionJourneyCell(row, "purchase_confirmed_event_time", new Set(["purchase_confirmed_event_time", "purchase_payload_raw"]), "technical", "whatsapp", journey);
  const summary = renderConversionJourneyCell(row, "internal_event", new Set(), "friendly", "whatsapp", journey);
  assert.doesNotMatch(renderToStaticMarkup(message), /aria-current/);
  assert.match(renderToStaticMarkup(hiddenJson), /aria-current="step"/);
  assert.match(renderToStaticMarkup(hiddenJson), /<span class="[^"]*rounded-full[^"]*bg-emerald-800[^"]*">El usuario cargó<\/span>/);
  assert.doesNotMatch(renderToStaticMarkup(hiddenJson), /<button/);
  assert.match(renderToStaticMarkup(visibleJson), /<button[^>]*rounded-full[^"]*bg-emerald-800[^>]*aria-label="Ver detalle de El usuario cargó"[^>]*>El usuario cargó<\/button>/);
  assert.match(renderToStaticMarkup(summary), /El usuario cargó/);
  assert.equal(conversionRowColor(row, journey.stage), conversionRowColor(rawRow));
  assert.equal(projections, 1);
});

test("historical event times follow the milestone or JSON preference, never a hidden timestamp key", () => {
  const row = { lead_event_id: "message", lead_event_time: 1200, lead_payload_raw: '{"action":"LEAD"}',
    registration_event_id: "legacy", registration_event_time: 1300, registration_payload_raw: '{"action":"COMPLETEREGISTRATION"}',
  } as ConversionRow;
  const render = (columns: ConversionColumnKey[], view: "technical" | "friendly" = "technical") =>
    renderToStaticMarkup(createElement(ConversionRowDetailCell, { id: 154898, row, enabledColumns: new Set(columns),
      view, channel: "whatsapp", journey: prepareConversionTableRow(row) }));
  assert.doesNotMatch(render(["conversation_started_event_time", "lead_payload_raw", "lead_event_time"]), /<button/);
  assert.match(render(["lead_payload_raw"]), /Ver datos adicionales del registro 154898/);
  assert.match(render(["registration_payload_raw", "confirmed_registration_event_time"]), /Ver datos adicionales del registro 154898/);
  assert.match(render(["confirmed_registration_event_time"]), /Ver datos adicionales del registro 154898/);
  assert.doesNotMatch(render(["registration_event_time", "lead_event_time"]), /<button/);
  assert.doesNotMatch(render(["conversation_started_event_time"]), /<button/);
  assert.doesNotMatch(render(["lead_payload_raw", "registration_payload_raw"], "friendly"), /<button/);
});

test("absent milestones and associations display a dash with their explanation available", () => {
  const row = {} as ConversionRow;
  const html = renderToStaticMarkup(renderConversionJourneyCell(row, "gateway_entry_event_time",
    new Set(["gateway_entry_event_time"]), "friendly", "whatsapp", prepareConversionTableRow(row)));
  assert.equal([...html.matchAll(/title="No aplica">-<\/td>/g)].length, 2);
});

test("an omitted trace keeps the reason button and the technical JSON button in separate cells", () => {
  const omitted: MetaCapiTrace = { ...trace("InitiateCheckout", 12, "username_requested"), delivery_status: "skipped",
    response_payload: { reason: "workspace_capi_disabled", currency: "ARS" }, input_payload: { field: "fixture-private" } };
  const row = { mkt_username_requested_at: "2026-01-01T00:00:12Z", capi_traces: [omitted] } as ConversionRow;
  const render = (candidate: ConversionRow, view: "technical" | "friendly" = "friendly") => renderToStaticMarkup(renderConversionJourneyCell(candidate,
    "mkt_username_requested_at", new Set(["mkt_username_requested_at"]), view, "whatsapp", prepareConversionTableRow(candidate)));
  const [friendlyDate, friendlyEvent] = render(row).split("</td>");
  const [technicalDate, technicalEvent] = render(row, "technical").split("</td>");
  assert.doesNotMatch(friendlyDate, /<button/);
  assert.match(technicalDate, /<button[^>]+aria-label="Ver detalle de El jugador solicitó usuario"/);
  assert.equal(friendlyEvent, technicalEvent);
  assert.match(technicalEvent, /<button[^>]+aria-haspopup="dialog"[^>]*>InitiateCheckout · Omitido<\/button>/);
  assert.doesNotMatch(technicalEvent, /aria-label|fixture-private/);
  assert.doesNotMatch(render({ ...row, capi_traces: [{ ...omitted, delivery_status: "sent" }] }), /<button/);
});

test("historical omitted statuses open a reason from their own event cell without a trace", () => {
  const cases = [
    ["cta_clicked_event_time", { contact_event_id: "cta", contact_status_capi: "skipped_contact_capi_disabled" }, "Contact", /Contact está desactivado/],
    ["conversation_started_event_time", { lead_event_id: "message", lead_status_capi: "skipped_lead_capi_disabled", capi_traces: [trace("ViewContent", 1, "landing_view")] }, "Lead", /Lead está desactivado/],
    ["confirmed_registration_event_time", { confirmed_registration_event_id: "account", registration_event_id: "account", registration_status_capi: "skipped_registration_capi_disabled" }, "CompleteRegistration", /CompleteRegistration está desactivado/],
    ["purchase_confirmed_event_time", { purchase_event_id: "paid", purchase_status_capi: "skipped_purchase_below_min_amount" }, "Purchase", /debajo del importe mínimo/],
    ["purchase_confirmed_event_time", { purchase_event_id: "paid", purchase_status_capi: "skipped_unknown_old_status" }, "Purchase", /sin un motivo disponible/],
  ] as const;
  for (const [column, fields, event, message] of cases) {
    const row = fields as ConversionRow;
    const journey = prepareConversionTableRow(row);
    const milestone = readConversionMilestone(row, column, "whatsapp", journey.projected);
    assert.equal(milestone.omissions.length, 1);
    assert.equal(milestone.omissions[0].eventName, event);
    assert.match(milestone.omissions[0].message, message);
    const html = renderToStaticMarkup(renderConversionJourneyCell(row, column, new Set([column]), "friendly", "whatsapp", journey));
    const [dateCell, eventCell] = html.split("</td>");
    assert.doesNotMatch(dateCell, /<button/);
    assert.match(eventCell, new RegExp(`<button[^>]*>${event} · Omitido</button>`));
    assert.match(eventCell, message);
  }
});

test("purchase colors and badges use the stored type before historical notes", () => {
  const purchase = { estado: "purchase", purchase_event_id: "paid", observaciones: "REPEAT" } as ConversionRow;
  for (const [kind, repeat] of [["first", false], ["repeat", true], [null, true]] as const) {
    const row = { ...purchase, purchase_type: kind };
    assert.equal(conversionRowColor(row), repeat ? "bg-violet-950/20" : "bg-rose-950/18");
    const badge = renderToStaticMarkup(estadoBadge(row));
    assert.match(badge, repeat ? /bg-violet-950/ : /bg-rose-950/);
    assert.match(badge, repeat ? />purchase repeat</ : />purchase</);
  }
});

test("CAPI colors follow reached milestones even when pending or failed and keep purchases last", () => {
  const view = trace("ViewContent", 10, "landing_view");
  const checkout = trace("InitiateCheckout", 12, "username_requested");
  const registration = trace("CompleteRegistration", 13, "username_sent");
  const cta = { internal_events_version: 1, contact_event_id: "cta", contact_event_time: 11, estado: "contact" };
  assert.equal(conversionRowColor({ ...cta, capi_traces: [view] }), "bg-zinc-950/40");
  assert.equal(conversionRowColor({ ...cta, contact_event_time: 10, capi_traces: [view] }), "bg-zinc-950/40");
  assert.equal(conversionRowColor({ ...cta, contact_status_capi: "skipped_contact_capi_disabled", capi_traces: [view] }), conversionRowColor(cta));
  assert.equal(displayConversionStage({ ...cta, lead_event_id: "cta", lead_event_time: 11, lead_status_capi: "skipped_lead_capi_disabled", capi_traces: [view] }), "ViewContent");
  assert.equal(displayConversionStage({ ...cta, registration_event_id: "cta", registration_event_time: 11, registration_status_capi: "skipped_registration_capi_disabled", capi_traces: [view] }), "ViewContent");
  const observed = { ...cta, conversation_started_event_id: "message", capi_traces: [view, checkout] };
  assert.equal(conversionRowColor(observed), "bg-emerald-950/25");
  assert.equal(displayConversionStage(observed), "InitiateCheckout");
  assert.equal(conversionRowColor({ ...observed, capi_traces: [{ ...registration, delivery_status: "failed" }] }), "bg-sky-950/25");
  assert.equal(conversionRowColor({ ...observed, purchase_event_id: "paid" }), "bg-rose-950/18");
  assert.equal(conversionRowColor({ ...observed, purchase_event_id: "paid2", purchase_type: "repeat" }), "bg-violet-950/20");
  assert.equal(displayConversionStage({ ...observed, lead_event_id: "next", lead_event_time: 20 }), "lead");
});

test("a WhatsApp message routed through the journey sender does not invent a legacy Lead", () => {
  const row = { internal_events_version: 1, estado: "lead", contact_event_id: "cta",
    lead_event_id: "message", lead_event_time: 50, conversation_started_event_id: "message", lead_attribution_status: "promo_match",
    lead_payload_raw: '{"action":"FIRST_CUSTOMER_MESSAGE"}', capi_traces: [trace("ViewContent", 40, "landing_view")] };
  assert.equal(displayConversionStage(row), "ViewContent");
  assert.equal(displayConversionStage({ ...row, capi_traces: [...row.capi_traces, trace("Lead", 50, "first_message")] }), "lead");
  assert.equal(displayConversionStage({ ...row, lead_status_capi: "error" }), "lead");
  assert.equal(readCapiColumn(row as ConversionRow, getCapiColumn("lead_payload_raw")!).incoming, row.lead_payload_raw);
  const requested = { ...row, mkt_username_requested_at: "2026-12-01T00:01:00Z" };
  const delivered = { ...requested, mkt_username_sent_at: "2026-12-01T00:02:00Z" };
  assert.equal(displayInternalConversionStage(requested), "El jugador solicitó usuario");
  assert.equal(displayInternalConversionStage(delivered), "Usuario enviado");
  assert.equal(displayInternalConversionStage(delivered, true), "username_sent");
  assert.equal(displayConversionStage(delivered), "ViewContent");
  assert.equal(displayInternalConversionStage({ ...delivered, purchase_confirmed_event_id: "purchase" }), "El usuario cargó");
});

test("a mapped WhatsApp Lead omitted by the Meta Ads filter still advances the row", () => {
  const omittedLead: MetaCapiTrace = {
    ...trace("Lead", 52, "first_message"),
    delivery_status: "skipped",
    response_payload: { reason: "origin_filtered" },
  };
  const row = {
    internal_events_version: 1, estado: "lead", source_platform: "landing", from_meta_ads: false,
    contact_event_id: "cta", contact_event_time: 38, contact_status_capi: "skipped_not_meta_ads",
    lead_event_id: omittedLead.event_id, lead_event_time: 52, conversation_started_event_id: omittedLead.event_id,
    lead_attribution_status: "promo_coherent|gerencia:agency_id_bot_unmapped",
    lead_payload_raw: '{"action":"FIRST_CUSTOMER_MESSAGE"}', capi_traces: [omittedLead],
  } as ConversionRow;
  const leadStatus = getCapiColumn("lead_status_capi")!;
  assert.equal(displayConversionStage(row), "lead");
  assert.equal(conversionRowColor(row), "bg-amber-950/18");
  assert.equal(readCapiColumn(row, leadStatus).value, "skipped");
  for (const data of [row, { ...row, lead_status_capi: "skipped_not_meta_ads" }]) {
    const html = renderToStaticMarkup(createElement(ConversionCapiCell, { row: data, column: leadStatus }));
    assert.match(html, /title="origin_filtered"/);
    assert.match(html, /omitido.*origen no Meta Ads/i);
  }
  assert.deepEqual(readCapiColumn(row, getCapiColumn("lead_payload_raw")!), {
    value: "", incoming: row.lead_payload_raw, traces: [omittedLead], time: omittedLead.event_time, omission: omittedLead,
  });
  assert.equal(readCapiColumn(row, getCapiColumn("lead_event_id")!).value, omittedLead.event_id);
  assert.equal(readCapiColumn(row, getCapiColumn("lead_event_time")!).value, "52");

  for (const trace of [
    { ...omittedLead, event_name: null, response_payload: { reason: "milestone_not_mapped" } },
    { ...omittedLead, response_payload: { reason: "workspace_capi_disabled" } },
    { ...omittedLead, response_payload: { reason: "pixel_capi_not_configured" } },
  ]) {
    const otherOmission = { ...row, capi_traces: [trace] };
    assert.equal(displayConversionStage(otherOmission), "contact");
    assert.equal(readCapiColumn(otherOmission, leadStatus).value, "");
  }
  const sent = { ...trace("Lead", 46, "first_message"), delivery_status: "sent" as const };
  assert.equal(readCapiColumn({ ...row, capi_traces: [sent, omittedLead] }, leadStatus).value, "sent");
  assert.equal(readCapiColumn({ ...row, lead_status_capi: "enviado" }, leadStatus).value, "enviado");
});

test("origin-filtered username milestones advance the Meta stage for current and historical rows", () => {
  for (const [name, milestone, statusColumn, color] of [
    ["InitiateCheckout", "username_requested", "initiate_checkout_status_capi", "bg-emerald-950/25"],
    ["CompleteRegistration", "username_sent", "registration_status_capi", "bg-sky-950/25"],
  ] as const) {
    const omission: MetaCapiTrace = {
      ...trace(name, 70, milestone), delivery_status: "skipped",
      response_payload: { reason: "origin_filtered" },
    };
    for (const internal_events_version of [1, undefined]) {
      const row = {
        internal_events_version, estado: "lead", lead_event_id: "first-message", lead_event_time: 52,
        lead_status_capi: "skipped_not_meta_ads", capi_traces: [omission],
      } as ConversionRow;
      assert.equal(displayConversionStage({ ...row, capi_traces: undefined }), "lead");
      assert.equal(displayConversionStage(row), name);
      assert.equal(conversionRowColor(row), color);
      assert.equal(readCapiColumn(row, getCapiColumn(statusColumn)!).omission, omission);
    }
  }
});

test("historical origin skips show the same message in Contact, registration and Purchase", () => {
  const row = {
    contact_status_capi: "skipped_not_meta_ads",
    registration_status_capi: "skipped_not_meta_ads",
    purchase_status_capi: "skipped_not_meta_ads",
  } as ConversionRow;
  for (const prefix of ["contact", "registration", "purchase"] as const) {
    const key = `${prefix}_status_capi` as const;
    const html = renderToStaticMarkup(createElement(ConversionCapiCell, { row, column: getCapiColumn(key)! }));
    assert.match(html, /title="skipped_not_meta_ads"/);
    assert.match(html, /omitido.*origen no Meta Ads/i);
  }
});

test("event cells show the latest matching attempt, preserve all payloads and fall back to historical values", () => {
  const first = trace("CompleteRegistration", 100, "first_message");
  const second = { ...trace("CompleteRegistration", 110, "username_sent"), delivery_status: "failed" as const };
  const row = { registration_event_id: "old", registration_event_time: 5, registration_status_capi: "enviado",
    registration_payload_raw: '{"action":"COMPLETEREGISTRATION"}', capi_traces: [first, second] } as ConversionRow;
  for (const prefix of ["contact", "view_content", "lead", "registration", "initiate_checkout", "purchase"]) {
    for (const part of ["event_id", "event_time", "status_capi", "payload_raw"]) {
      const key = `${prefix}_${part}`;
      assert.ok(ALL_COLUMNS.includes(key as ConversionColumnKey) && getCapiColumn(key), key);
    }
  }
  const read = (col: string, data = row) => readCapiColumn(data, getCapiColumn(col)!);
  assert.equal(read("registration_event_id").value, second.event_id);
  assert.equal(read("registration_event_time").value, "110");
  assert.equal(read("registration_status_capi").value, "failed");
  assert.deepEqual(read("registration_payload_raw").traces, [first, second]);
  assert.equal(read("registration_payload_raw").incoming, row.registration_payload_raw);
  assert.equal(read("registration_status_capi", { ...row, registration_event_time: 120 }).value, "enviado");
  assert.equal(read("registration_event_id", { ...row, capi_traces: undefined }).value, "old");
  assert.equal(read("initiate_checkout_status_capi").value, "");
});

test("omitted WhatsApp events appear in their milestone without replacing an attempted CAPI event", () => {
  const sent = { ...trace("Lead", 100, "first_message"), delivery_status: "sent" as const };
  const skipped = { ...trace("Lead", 120, "username_requested"), delivery_status: "skipped" as const };
  const unmapped = { ...trace(null, 130, "username_sent"), delivery_status: "skipped" as const };
  const row = { internal_events_version: 1, estado: "lead", capi_traces: [sent, skipped, unmapped] } as ConversionRow;
  assert.deepEqual(readConversionMilestone(row, "mkt_username_requested_at", "whatsapp").traces, [skipped]);
  assert.deepEqual(readConversionMilestone(row, "mkt_username_sent_at", "whatsapp").traces, [unmapped]);
  assert.deepEqual(readConversionMilestone(row, "conversation_started_event_time", "whatsapp").traces.filter(trace => trace.delivery_status === "skipped"), []);
  assert.equal(readCapiColumn(row, getCapiColumn("lead_status_capi")!).value, "sent");
  assert.equal(displayConversionStage(row), "lead");
});

const EXPECTED_HIDDEN_COLUMNS: ConversionColumnKey[] = [
  "zip",
  "form_fn",
  "form_ln",
  "form_email",
  "form_phone",
  "fbc",
  "fbp",
  "dataset_id",
  "source_platform",
  "ctwa_clid",
  "atrio_id",
  "atrio_client_id",
  "atrio_slug",
  "atrio_players_id",
  "contact_event_id",
  "contact_event_time",
  "sendContactPixel",
  "contact_payload_raw",
  "lead_event_id",
  "lead_event_time",
  "lead_payload_raw",
  "purchase_event_id",
  "purchase_event_time",
  "purchase_payload_raw",
  "clientIP",
  "agentuser",
  "purchase_capi_route",
  "purchase_capi_route_reason",
  "contact_status_capi",
  "lead_status_capi",
  "registration_status_capi",
  "purchase_status_capi",
  "observaciones",
  "device_type",
  "geo_city",
  "geo_region",
  "geo_country",
  "geo_source",
  "cuit_cuil",
  "inferred_sex",
  "sex_source",
  "external_id",
  "test_event_code",
  "lead_bot_phone",
  "lead_player_username",
  "lead_agency_id",
  "lead_gerencia_label",
  "lead_incoming_promo_code",
  "lead_atrio_id",
  "lead_atrio_players_id",
  "lead_attribution_status",
  "lead_attribution_conversion_id",
  "registration_event_id",
  "registration_event_time",
  "registration_player_username",
  "registration_payload_raw",
  "registration_bot_phone",
  "registration_agency_id",
  "registration_gerencia_label",
  "registration_incoming_promo_code",
  "registration_atrio_id",
  "registration_atrio_players_id",
  "registration_attribution_status",
  "registration_attribution_conversion_id",
  "purchase_bot_phone",
  "purchase_player_username",
  "purchase_agency_id",
  "purchase_gerencia_label",
  "purchase_incoming_promo_code",
  "purchase_atrio_id",
  "purchase_atrio_players_id",
  "purchase_attribution_status",
  "purchase_attribution_conversion_id",
  "cta_clicked_event_id", "cta_clicked_event_time",
  "confirmed_registration_event_time", "gateway_entry_event_time",
  "conversation_started_event_id", "conversation_started_event_time",
  "purchase_confirmed_event_id", "purchase_confirmed_event_time",
  "view_content_event_id", "view_content_event_time", "view_content_status_capi", "view_content_payload_raw",
  "initiate_checkout_event_id", "initiate_checkout_event_time", "initiate_checkout_status_capi", "initiate_checkout_payload_raw",
  "mkt_username_requested_at", "mkt_username_sent_at",
];

test("la selección reducida que usa el PDF conserva las columnas técnicas excluidas", () => {
  assert.deepEqual(
    [...FRIENDLY_HIDDEN_COLUMNS],
    EXPECTED_HIDDEN_COLUMNS,
  );

  const friendlyColumns = columnsForTableView(ALL_COLUMNS, "friendly");
  for (const column of EXPECTED_HIDDEN_COLUMNS) {
    assert.equal(friendlyColumns.includes(column), false, column);
  }

  for (const column of [
    "phone",
    "email",
    "meta_pixel_id",
    "pixel_id",
  ] satisfies ConversionColumnKey[]) {
    assert.equal(friendlyColumns.includes(column), true, column);
  }
});

test("la vista técnica conserva todas las columnas y sus nombres originales", () => {
  assert.deepEqual(columnsForTableView(ALL_COLUMNS, "technical"), [
    ...ALL_COLUMNS,
  ]);
  assert.equal(columnLabel("phone", "technical"), "phone");
  assert.equal(columnLabel("assigned_gerencia_label", "technical"), "Nombre gerencia (ID)");
});

test("la vista reducida usa encabezados comprensibles", () => {
  assert.equal(columnLabel("phone", "friendly"), "Teléfono");
  assert.equal(columnLabel("timestamp", "friendly"), "Fecha y hora");
  assert.equal(columnLabel("test_event_code", "friendly"), "Test Event Code");
  assert.equal(columnLabel("meta_pixel_id", "friendly"), "Píxel recibido");
  assert.equal(columnLabel("pixel_id", "friendly"), "Píxel usado para CAPI");
});

test("los tooltips cambian segun la vista de tabla", () => {
  assert.match(
    columnTooltip("assigned_gerencia_label", "friendly"),
    /derivo el cliente/i,
  );
  assert.match(
    columnTooltip("assigned_gerencia_label", "technical"),
    /Gerencia historica/i,
  );
  assert.match(columnTooltip("phone", "friendly"), /cliente/i);
  assert.match(columnTooltip("phone", "technical"), /payload/i);
});
