import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium } from "playwright";
import { renderClassicPublicLandingHtml, renderPublicLandingHtml } from "../components/public-landing/renderPublicLandingHtml";
import { buildLandingConfig } from "../lib/landing/buildLandingConfig";
import { DEFAULT_CONFIG } from "../lib/landing/mocks";

for (const engine of ["constructor", "classic"] as const) test("T11 " + engine + ": prewarms, retries the same account and keeps the WhatsApp message and tracking aligned", {
  skip: process.env.RUN_TEMPLATE11_BROWSER !== "1", timeout: 45_000,
}, async () => {
  const config = buildLandingConfig({
    id: "a0000000-0000-4000-8000-000000000011", name: "template11", comment: "",
    pixelId: "10000000000", postUrl: "https://fixture.invalid/conversions", landingTag: "fixture",
    config: { ...DEFAULT_CONFIG, template: "template11", template11WhatsappCta: "Hablar con mi asesor",
      metaMatrix: { landing_cta: { event: "Lead", pixel: true, capi: false },
        whatsapp_click: { event: "Contact", pixel: true, capi: true } } },
  });
  const landing = { slug: config.name, config: {
    ...config, layout: { ...config.layout, ctaPosition: DEFAULT_CONFIG.ctaPosition }, whatsappPilotDiagnostics: true,
  } };
  const html = engine === "classic" ? renderClassicPublicLandingHtml(landing, "") : renderPublicLandingHtml(landing);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
    let warmups = 0;
    let legacyPhoneRequests = 0;
    const oldEventId = "a0000000-0000-4000-8000-000000000017";
    const newEventId = "a0000000-0000-4000-8000-000000000018";
    const creates: unknown[] = [];
    const tracking: Record<string, unknown>[] = [];
    const milestones: Record<string, unknown>[] = [];
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(() => { navigator.sendBeacon = () => false; });
    await page.route("**/*", async route => {
      const { pathname } = new URL(route.request().url());
      if (/\/(?:landing-phone|phone-cache|phone-selection)$/.test(pathname)) legacyPhoneRequests++;
      if (pathname === "/l/template11") return route.fulfill({ contentType: "text/html", body: html });
      if (pathname === "/api/mkt-landing-account") {
        const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type" };
        if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
        const request = route.request().postDataJSON();
        if (request.action === "prewarm") {
          warmups++;
          return route.fulfill({ headers, json: { assignment: warmups === 1 ? "signed-fixture" : "signed-replacement",
            phone: warmups === 1 ? "5491100000000" : "5491100000001", phoneId: 17,
            eventId: warmups === 1 ? oldEventId : newEventId, expires: Date.now() + 60_000,
            promoCode: warmups === 1 ? "fixture-123456789abc" : "fixture-456789abc012",
            gerencia: { id: 25, externalId: 39 } } });
        }
        if (request.action === "milestone") {
          milestones.push(request);
          return route.fulfill({ status: 202, headers, json: { accepted: true } });
        }
        creates.push(request);
        if (creates.length === 2) return route.fulfill({ status: 409, headers, json: { error: "destination_changed" } });
        return creates.length === 1 ? route.fulfill({ status: 503, headers, json: {} })
          : route.fulfill({ headers, json: { username: "fixture1982", password: "demo630", url: "https://casino.invalid/a/39",
            tracking: { assignment: "signed-milestones", pixel: "10000000000", events: {
              account_created: { pixel: true, capi: true, eventId: "account-1", event: "InitiateCheckout" },
              whatsapp_click: { pixel: true, capi: true, eventId: "whatsapp-1", event: "Contact" },
            } },
          } });
      }
      if (pathname === "/api/track") {
        tracking.push(route.request().postDataJSON().payload);
        return route.fulfill({ status: 200, json: {} });
      }
      if (/^\/public-assets\/template-entry\/landing-[a-f0-9]{24}\.(css|js)$/.test(pathname)) {
        const body = await readFile(new URL("../public" + pathname, import.meta.url), "utf8");
        return route.fulfill({ contentType: pathname.endsWith(".css") ? "text/css" : "text/javascript", body });
      }
      return route.fulfill({ status: 200, json: {} });
    });
    await page.goto("https://fixture.invalid/l/template11");
    await page.waitForFunction(() => !document.querySelector<HTMLButtonElement>("[data-public-landing-cta]")?.disabled);
    await page.evaluate("window.__fixtureMetaEvents = []; window.fbq = (...args) => { window.__fixtureMetaEvents.push(args); }");
    assert.equal(warmups, 1);
    assert.equal(legacyPhoneRequests, 0);
    const cta = page.locator("[data-public-landing-cta]");
    await cta.click();
    assert.equal(creates.length, 0);
    const field = page.getByRole("textbox", { name: "Tu nombre" });
    await field.fill("Martín");
    await cta.click();
    await page.getByText("No pudimos completar el alta. Volvé a intentarlo.").waitFor();
    const replacement = page.waitForResponse(response => response.request().url().endsWith("/api/mkt-landing-account") &&
      response.request().method() === "POST" && response.request().postDataJSON()?.action === "prewarm");
    await cta.click();
    assert.equal((await replacement).status(), 200);
    await page.getByText("No pudimos completar el alta. Volvé a intentarlo.").waitFor();
    await cta.click();
    const link = page.getByRole("link", { name: "Hablar con mi asesor" });
    await link.waitFor();
    const url = new URL((await link.getAttribute("href"))!);
    assert.equal(url.pathname, "/5491100000001");
    assert.equal(url.searchParams.get("text"), "Hola, ya creé mi cuenta.\nUsuario: fixture1982\nClave: demo630\nLink: https://casino.invalid/a/39\nCódigo: fixture-456789abc012");
    assert.equal(await page.getByRole("textbox", { name: "Usuario" }).inputValue(), "fixture1982");
    assert.equal(await page.getByRole("textbox", { name: "Clave" }).inputValue(), "demo630");
    assert.equal(warmups, 2);
    assert.equal(creates.length, 3);
    assert.deepEqual(creates[0], creates[1]);
    assert.notDeepEqual(creates[1], creates[2]);
    assert.equal(tracking.length, 2);
    assert.equal(tracking[0].promo_code, "fixture-123456789abc");
    assert.equal(tracking[0].form_fn, "Martín");
    assert.equal(tracking[0].telefono_asignado, "5491100000000");
    assert.equal(tracking[0].landing_meta_cta_event, "Lead");
    assert.equal(tracking[0].event_id, oldEventId);
    assert.equal(tracking[1].event_id, newEventId);
    assert.equal(tracking[1].telefono_asignado, "5491100000001");
    assert.ok(!JSON.stringify(tracking).includes("demo630"));
    await link.evaluate(node => node.addEventListener("click", event => event.preventDefault()));
    const opened = page.waitForResponse(response => response.request().url().endsWith("/api/mkt-landing-account") &&
      response.request().method() === "POST" && response.request().postDataJSON()?.milestone === "whatsapp_click");
    await link.click();
    assert.equal((await opened).status(), 202);
    assert.deepEqual(milestones.map(event => event.milestone), ["account_created", "whatsapp_click"]);
    assert.ok(!JSON.stringify(milestones).includes("demo630"));
    const events = await page.evaluate(() => (window as Window & { __fixtureMetaEvents?: unknown[][] }).__fixtureMetaEvents ?? []);
    assert.deepEqual(events.filter(args => args[0] === "trackSingle" && args[2] !== "PageView")
      .map(args => [args[2], args[4]]), [
      ["Lead", { eventID: oldEventId }],
      ["Lead", { eventID: newEventId }],
      ["InitiateCheckout", { eventID: "account-1" }],
      ["Contact", { eventID: "whatsapp-1" }],
    ]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
