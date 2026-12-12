import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { WHATSAPP_LANDING_PILOT_OWNER } from "../_shared/whatsapp-landing-pilot.ts";
import {
  landingMetaPurchaseRule, normalizeLandingMetaMatrix, publishedLandingMetaMatrix, type LandingMetaMatrix,
} from "../_shared/landing-meta-matrix.ts";
import { capiEventStorage, freezeLandingCtaEvent, landingCtaCapiEnabled, landingCtaStoragePatch, serializeLandingCtaCapture } from "./landing_cta_event.ts";
import { buildFakeConversionRow, buildMetaRequest } from "./shared.ts";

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
