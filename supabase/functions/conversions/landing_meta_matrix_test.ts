import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { WHATSAPP_LANDING_PILOT_OWNER } from "../_shared/whatsapp-landing-pilot.ts";
import {
  landingMetaPurchaseRule, normalizeLandingMetaMatrix, publishedLandingMetaMatrix, publicLandingMetaRules,
  scopedLandingPurchaseOptions, snapshotLandingMetaMatrix, type LandingMetaMatrix,
} from "../_shared/landing-meta-matrix.ts";
import { capiEventStorage, freezeLandingCtaEvent, landingCtaCapiEnabled, landingCtaStoragePatch, serializeLandingCtaCapture } from "./landing_cta_event.ts";
import {
  buildFakeConversionRow, buildMetaRequest, resolvePurchaseCapiMinimumDecision, resolvePurchaseMilestoneDelivery,
  resolveRepeatPurchaseCapiWindowDecision,
} from "./shared.ts";

const owner = WHATSAPP_LANDING_PILOT_OWNER;
const pixel = "10000000000";
const matrix = {
  landing_cta: { event: "InitiateCheckout", pixel: true, capi: true },
  account_created: { event: "CompleteRegistration", pixel: true, capi: false },
  first_purchase: { event: "Purchase", pixel: false, capi: false },
  repeat_purchase: { event: "Lead", pixel: false, capi: true },
} satisfies LandingMetaMatrix;
const landing = { layout: { template: 11 }, tracking: { pixelId: pixel, metaMatrix: matrix } };

Deno.test("only the pilot publishes overrides and only browser milestones can use Pixel", () => {
  assertEquals(publishedLandingMetaMatrix("other-user", landing), undefined);
  assertEquals(publishedLandingMetaMatrix(owner, { ...landing, layout: { template: 9 } }), undefined);
  assertEquals(publishedLandingMetaMatrix(owner, landing), matrix);
  assertEquals(normalizeLandingMetaMatrix({
    first_message: { event: "Lead", pixel: true, capi: false },
    account_created: { event: "Contact", pixel: true, capi: true },
    landing_cta: { event: "arbitrary", pixel: true, capi: true },
  }, 2), { first_message: { event: "Lead", pixel: false, capi: false } });
});

Deno.test("the captured CTA uses the same Pixel event name and id, retains the CTA stage and rejects stale mapping", async () => {
  const payload = {
    event_id: "cta-1", source_platform: "landing", cta_destination: "whatsapp",
    landing_meta_cta_event: "InitiateCheckout", sendContactPixel: true, meta_pixel_id: pixel,
  };
  const captured = freezeLandingCtaEvent(payload, landing, { owner, pixel });
  const row = {
    ...buildFakeConversionRow("Contact"), user_id: owner, contact_event_id: "cta-1",
    contact_payload_raw: serializeLandingCtaCapture(captured, "{"), landing_meta_matrix: matrix,
  };
  assertEquals(landingCtaCapiEnabled({ send_contact_capi: false }, "Contact", row), true);
  assertEquals(landingCtaStoragePatch(row), {});
  assertEquals(capiEventStorage("Contact", row), {
    eventName: "InitiateCheckout", stage: "contact", statusField: "contact_status_capi",
  });
  const request = await buildMetaRequest({ user_id: owner, pixel_id: pixel, meta_access_token: "fixture",
    meta_api_version: "v25.0", meta_currency: "ARS", send_contact_capi: true, send_geo_capi: false,
    geo_use_ipapi: false, geo_fill_only_when_missing: false },
    row, "Contact", "cta-1", 1_700_000_000);
  assertEquals(request.eventPayload.event_name, "InitiateCheckout");
  assertEquals(request.eventPayload.event_id, "cta-1");
  assertEquals(request.eventPayload.event_time, 1_700_000_000);
  const stale = freezeLandingCtaEvent({ ...payload, landing_meta_cta_event: "Lead" }, landing, { owner, pixel });
  assertEquals(landingCtaCapiEnabled({}, "Contact", { ...row, contact_payload_raw: JSON.stringify(stale) }), false);
  assertEquals(landingCtaCapiEnabled({ send_contact_capi: false }, "Contact", { ...row, user_id: "other" }), false);
});

Deno.test("purchase overrides preserve the commercial classification and legacy rows inherit", () => {
  const row = { user_id: owner, landing_meta_matrix: matrix, purchase_type: "repeat" as const };
  assertEquals(landingMetaPurchaseRule(row, "first")?.capi, false);
  assertEquals(landingMetaPurchaseRule(row, "repeat")?.capi, true);
  assertEquals(capiEventStorage("Purchase", row), {
    eventName: "Lead", stage: "purchase", statusField: "purchase_status_capi",
  });
  assertEquals(capiEventStorage("Purchase", { purchase_type: "repeat" }).eventName, "Purchase");
  assertEquals(capiEventStorage("Contact", {}).eventName, "Contact");
});

Deno.test("landing Purchase options are frozen server-side and bound to the pilot, template and pixel", () => {
  const purchaseOptions = {
    pixelId: pixel, currency: "ARS", include_purchase_type_capi: true,
    send_first_purchase_capi: false, send_repeat_purchase_capi: true,
    repeat_purchase_capi_window_days: null, repeat_purchase_capi_calendar_timezone: "America/Argentina/Buenos_Aires",
    purchase_capi_min_amount_enabled: true, purchase_capi_min_amount: 1200.5,
  };
  const published = { ...landing, tracking: { ...landing.tracking, metaMatrix: { purchaseOptions } } };
  const frozen = publishedLandingMetaMatrix(owner, published);
  assertEquals(frozen?.purchaseOptions, { ...purchaseOptions, send_first_purchase_capi: true });
  const row = { user_id: owner, landing_meta_matrix: frozen };
  const snapshot = snapshotLandingMetaMatrix(row);
  assertEquals(snapshot?.purchaseOptions, frozen?.purchaseOptions);
  assertEquals(scopedLandingPurchaseOptions({ ...row, landing_meta_matrix: snapshot }, pixel), frozen?.purchaseOptions);
  assertEquals(publicLandingMetaRules(frozen), undefined);
  assertEquals(scopedLandingPurchaseOptions({ ...row, user_id: "other" }, pixel), undefined);
  assertEquals(scopedLandingPurchaseOptions(row, "20000000000"), undefined);
  assertEquals(publishedLandingMetaMatrix(owner, { ...published, tracking: { ...published.tracking, pixelId: "20000000000" } }), undefined);
  assertEquals(publishedLandingMetaMatrix(owner, { ...published, layout: { template: 12 } }), undefined);
  for (const template of [7, 8, 9]) {
    // A saved WhatsApp mapping must never change Atrio's fixed milestones.
    const atrio = {
      layout: { template },
      tracking: { pixelId: pixel, metaMatrix: { ...matrix, purchaseOptions } },
    };
    const policy = publishedLandingMetaMatrix(owner, atrio);
    assertEquals(policy, { purchaseOptions: frozen?.purchaseOptions });
    assertEquals(publicLandingMetaRules(policy), undefined);
    assertEquals(publishedLandingMetaMatrix("other-user", atrio), undefined);
    assertEquals(publishedLandingMetaMatrix(owner, { ...landing, layout: { template } }), undefined);
    assertEquals(publishedLandingMetaMatrix(owner, {
      ...atrio, tracking: { ...atrio.tracking, pixelId: "20000000000" },
    }), undefined);
  }
  for (const invalid of [
    { repeat_purchase_capi_calendar_timezone: "invalid/zone" },
    { repeat_purchase_capi_window_days: 7 },
    { purchase_capi_min_amount: -1 },
  ]) {
    assertEquals(normalizeLandingMetaMatrix({ purchaseOptions: { ...purchaseOptions, ...invalid } }, 11, pixel), undefined);
  }
});

Deno.test("Purchase master, milestone switch, first/repeat, window and currency are honored together", () => {
  const config = {
    send_purchase_capi: false, include_purchase_type_capi: true,
    send_first_purchase_capi: true, send_repeat_purchase_capi: false,
  };
  assertEquals(resolvePurchaseMilestoneDelivery(config, "repeat", true, false).enabled, true);
  assertEquals(resolvePurchaseMilestoneDelivery(config, "repeat", true, true).enabled, false);
  assertEquals(resolvePurchaseMilestoneDelivery(config, "first", true, true).enabled, true);
  assertEquals(resolvePurchaseMilestoneDelivery(config, "first", undefined, true).enabled, false);
  assertEquals(resolvePurchaseMilestoneDelivery({ ...config, send_purchase_capi: true }, "first", false, true).enabled, false);
  const standard = resolvePurchaseMilestoneDelivery({ ...config, include_purchase_type_capi: false }, "repeat", true, true);
  assertEquals([standard.enabled, standard.includePurchaseType], [true, false]);

  const first = Date.parse("2026-12-13T18:00:00Z") / 1000;
  const midnight = Date.parse("2026-12-14T03:00:00Z") / 1000;
  const zone = "America/Argentina/Buenos_Aires";
  assertEquals(resolveRepeatPurchaseCapiWindowDecision(null, first, midnight - 1, zone).enabled, true);
  assertEquals(resolveRepeatPurchaseCapiWindowDecision(null, first, midnight, zone).enabled, false);
  const minimum = { meta_currency: "ARS", purchase_capi_min_amount_enabled: true, purchase_capi_min_amount: 1200.50 };
  assertEquals(resolvePurchaseCapiMinimumDecision(minimum, 1200, "ARS").enabled, false);
  assertEquals(resolvePurchaseCapiMinimumDecision(minimum, 1200.50, "ARS").enabled, true);
  assertEquals(resolvePurchaseCapiMinimumDecision(minimum, 100, "PYG").enabled, true);
});
