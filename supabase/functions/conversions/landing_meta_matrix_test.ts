import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { WHATSAPP_LANDING_PILOT_OWNER as owner } from "../_shared/whatsapp-landing-pilot.ts";
import { publishedLandingMetaMatrix, scopedLandingPurchaseOptions } from "../_shared/landing-meta-matrix.ts";
import { freezeLandingCtaEvent } from "./landing_cta_event.ts";

const pixel = "12345001";
const purchaseOptions = {
  pixelId: pixel, currency: "ARS", include_purchase_type_capi: true,
  send_first_purchase_capi: true, send_repeat_purchase_capi: false,
  repeat_purchase_capi_window_days: null, repeat_purchase_capi_calendar_timezone: null,
  purchase_capi_min_amount_enabled: true, purchase_capi_min_amount: 1200.5,
};
const tracking = {
  pixelId: pixel, ctaMetaEvent: "CompleteRegistration",
  metaMatrix: { purchaseOptions, landing_cta: { event: "Contact", capi: false, pixel: false } },
};

Deno.test("only Atrio captures landing Purchase options and preserves its selected CTA", () => {
  for (const template of [7, 8, 9]) {
    const landing = { layout: { template }, tracking };
    const policy = publishedLandingMetaMatrix(owner, landing);
    assertEquals(policy, { purchaseOptions });
    const captured = freezeLandingCtaEvent({
      source_platform: "landing", cta_destination: "atrio", cta_meta_event: "CompleteRegistration",
      lead_capture_form: true, form_fn: "Prueba",
    }, landing);
    assertEquals(captured.landing_cta_meta_event, "CompleteRegistration");
    assertEquals(publishedLandingMetaMatrix(owner, { ...landing, tracking: { pixelId: pixel } }), undefined);
    assertEquals(publishedLandingMetaMatrix("other", landing), undefined);
    assertEquals(publishedLandingMetaMatrix(owner, {
      ...landing, tracking: { ...tracking, pixelId: "20000000000" },
    }), undefined);
    const row = { user_id: owner, landing_meta_matrix: policy };
    assertEquals(scopedLandingPurchaseOptions(row, pixel), purchaseOptions);
    assertEquals(scopedLandingPurchaseOptions(row, "20000000000"), undefined);
    assertEquals(scopedLandingPurchaseOptions({ ...row, user_id: "other" }, pixel), undefined);
  }
  for (const template of [1, 2, 3, 4, 5, 6, 10, 11, 12]) {
    assertEquals(publishedLandingMetaMatrix(owner, { layout: { template }, tracking }), undefined);
  }
});

Deno.test("invalid landing settings fall back to the pixel both on capture and on delivery", () => {
  for (const invalid of [
    { repeat_purchase_capi_calendar_timezone: "invalid/zone" },
    { repeat_purchase_capi_window_days: 7, repeat_purchase_capi_calendar_timezone: "UTC" },
    { repeat_purchase_capi_window_days: 31 },
    { purchase_capi_min_amount: -1 },
    { purchase_capi_min_amount: 1.001 },
    { send_repeat_purchase_capi: "false" },
  ]) {
    const metaMatrix = { purchaseOptions: { ...purchaseOptions, ...invalid } };
    assertEquals(publishedLandingMetaMatrix(owner, {
      layout: { template: 9 }, tracking: { ...tracking, metaMatrix },
    }), undefined);
    assertEquals(scopedLandingPurchaseOptions({ user_id: owner, landing_meta_matrix: metaMatrix }, pixel), undefined);
  }
});
