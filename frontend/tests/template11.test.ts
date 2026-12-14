import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium } from "playwright";
import { renderClassicPublicLandingHtml, renderPublicLandingHtml } from "../components/public-landing/renderPublicLandingHtml";
import { buildLandingConfig } from "../lib/landing/buildLandingConfig";
import { DEFAULT_CONFIG } from "../lib/landing/mocks";

test("T11 discards an invalid unused assignment and offers the original WhatsApp after a possible creation", {
  skip: process.env.RUN_TEMPLATE11_BROWSER !== "1", timeout: 45_000,
}, async () => {
  const id = "a0000000-0000-4000-8000-000000000011";
  const oldEventId = "a0000000-0000-4000-8000-000000000015";
  const newEventId = "a0000000-0000-4000-8000-000000000016";
  const originalPhone = "5491100000000";
  const config = buildLandingConfig({
    id, name: "template11", comment: "", pixelId: "", postUrl: "", landingTag: "fixture",
    config: { ...DEFAULT_CONFIG, template: "template11" },
  });
  const html = renderPublicLandingHtml({ slug: config.name, config: {
    ...config, layout: { ...config.layout, ctaPosition: DEFAULT_CONFIG.ctaPosition },
  } });
  const browser = await chromium.launch();
  try {
    for (const requested of [false, true]) {
      const page = await browser.newPage();
      const warmups: Record<string, unknown>[] = [];
      const creates: Record<string, unknown>[] = [];
      await page.addInitScript(({ id, requested, originalPhone, oldEventId }) => {
        sessionStorage.setItem("t11:assignment:" + id, JSON.stringify({
          assignment: "prior", phone: originalPhone, phoneId: 10, eventId: oldEventId,
          expires: Date.now() - 86_400_000, promoCode: "fixture-aaaaaaaaaaaa",
        }));
        if (requested) sessionStorage.setItem("t11:contact:" + id, oldEventId);
      }, { id, requested, originalPhone, oldEventId });
      await page.route("**/*", async route => {
        const { pathname } = new URL(route.request().url());
        if (pathname === "/l/template11") return route.fulfill({ contentType: "text/html", body: html });
        if (pathname === "/api/mkt-landing-account") {
          const request = route.request().postDataJSON();
          if (request.action === "prewarm") {
            warmups.push(request);
            if (request.assignment === "prior")
              return route.fulfill({ status: 409, json: { error: "assignment_invalid" } });
            return route.fulfill({ json: { assignment: "fresh", phone: "5491100000001",
              phoneId: 11, eventId: newEventId, promoCode: "fixture-bbbbbbbbbbbb", expires: Date.now() + 60_000 } });
          }
          creates.push(request);
          return route.fulfill({ json: { username: "fixture209", password: "demo617", url: "https://casino.invalid/a/39" } });
        }
        if (/^\/public-assets\/template-entry\/landing-[a-f0-9]{24}\.(css|js)$/.test(pathname)) {
          const body = await readFile(new URL("../public" + pathname, import.meta.url), "utf8");
          return route.fulfill({ contentType: pathname.endsWith(".css") ? "text/css" : "text/javascript", body });
        }
        return route.fulfill({ json: {} });
      });
      await page.goto("https://fixture.invalid/l/template11");
      await page.getByRole("textbox", { name: "Tu nombre" }).fill("Martín");
      await page.locator("[data-public-landing-cta]").click();
      assert.equal(warmups[0].assignment, "prior");
      if (requested) {
        const help = page.getByRole("link", { name: "Hablar por WhatsApp" });
        await help.waitFor();
        assert.equal(await help.getAttribute("href"), "https://wa.me/" + originalPhone);
        await page.locator("[data-public-landing-cta]").click();
        await help.waitFor();
        assert.equal(warmups.length, 1);
        assert.deepEqual(creates, []);
      } else {
        await page.getByRole("heading", { name: "¡Cuenta creada!" }).waitFor();
        assert.deepEqual(warmups[1], { slug: "template11", action: "prewarm" });
        assert.equal(creates[0].assignment, "fresh");
      }
      await page.close();
    }
  } finally { await browser.close(); }
});

for (const engine of ["constructor", "classic"] as const) test("T11 " + engine + ": prewarms, retries the same account and keeps the WhatsApp message and tracking aligned", {
  skip: process.env.RUN_TEMPLATE11_BROWSER !== "1", timeout: 45_000,
}, async () => {
  const config = buildLandingConfig({
    id: "a0000000-0000-4000-8000-000000000011", name: "template11", comment: "",
    pixelId: "10000000000", postUrl: "https://fixture.invalid/conversions", landingTag: "fixture",
    config: { ...DEFAULT_CONFIG, template: "template11", template7WhatsappEnabled: true,
      template11WhatsappCta: "Hablar con mi asesor", template11CredentialsTitle: "Tu cuenta está lista",
      template11CredentialsHelp: "Abrí WhatsApp y tocá Enviar.",
      metaMatrix: { landing_cta: { event: "Lead", pixel: true, capi: true },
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
    const warmupRequests: Record<string, unknown>[] = [];
    const creates: unknown[] = [];
    const tracking: Record<string, unknown>[] = [];
    const milestones: Record<string, unknown>[] = [];
    const diagnostics: Record<string, unknown>[] = [];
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
          if (request.refresh === "restore") {
            assert.equal(request.assignment, "signed-fixture");
            return route.fulfill({ headers, json: { assignment: "signed-fixture",
              phone: "5491100000000", phoneId: 17, eventId: oldEventId,
              expires: Date.now() + 60_000, promoCode: "fixture-123456789abc" } });
          }
          warmups++;
          warmupRequests.push(request);
          if (warmups === 2) return route.fulfill({ status: 503, headers, json: {} });
          return route.fulfill({ headers, json: { assignment: warmups === 1 ? "signed-fixture" : "signed-replacement",
            phone: warmups === 1 ? "5491100000000" : "5491100000001", phoneId: warmups === 1 ? 17 : 18,
            eventId: oldEventId, expires: Date.now() + 60_000, promoCode: "fixture-123456789abc",
            gerencia: warmups === 1 ? { id: 25, externalId: 39 } : { id: 26, externalId: 40 } } });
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
      if (pathname.endsWith("/entry-funnel")) {
        const { events } = route.request().postDataJSON();
        diagnostics.push(...events);
        return route.fulfill({ json: { accepted: true, event_ids: events.map((event: { id: string }) => event.id) } });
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
    const spyPixel = () => page.evaluate("window.__fixtureMetaEvents = []; window.fbq = (...args) => { window.__fixtureMetaEvents.push(args); }");
    const pixelEvents = () => page.evaluate(() => (window as Window & { __fixtureMetaEvents?: unknown[][] }).__fixtureMetaEvents ?? []);
    await spyPixel();
    assert.equal(warmups, 1);
    assert.equal(legacyPhoneRequests, 0);
    const cta = page.locator("[data-public-landing-cta]");
    await cta.click();
    assert.equal(creates.length, 0);
    const field = page.getByRole("textbox", { name: "Tu nombre" });
    await field.fill("Martín");
    await page.getByRole("textbox", { name: "WhatsApp (opcional)" }).fill("123");
    await cta.click();
    await page.getByText("No pudimos completar el alta. Volvé a intentarlo.").waitFor();
    const firstPixelEvents = await pixelEvents();
    await page.reload();
    await page.waitForFunction(() => !document.querySelector<HTMLButtonElement>("[data-public-landing-cta]")?.disabled);
    await spyPixel();
    await field.fill("Martín");
    await page.getByRole("textbox", { name: "WhatsApp (opcional)" }).fill("11 4523-9821");
    const replacement = page.waitForResponse(response => response.request().url().endsWith("/api/mkt-landing-account") &&
      response.request().method() === "POST" && response.request().postDataJSON()?.action === "prewarm");
    await cta.click();
    assert.equal((await replacement).status(), 503);
    await page.getByText("No pudimos completar el alta. Volvé a intentarlo.").waitFor();
    await cta.click();
    const link = page.getByRole("link", { name: "Hablar con mi asesor" });
    await link.waitFor();
    const url = new URL((await link.getAttribute("href"))!);
    assert.equal(url.pathname, "/5491100000001");
    assert.equal(url.searchParams.get("text"), "Hola, ya creé mi cuenta.\nUsuario: fixture1982\nClave: demo630\nLink: https://casino.invalid/a/39\nCódigo: fixture-123456789abc");
    assert.equal(await page.getByRole("heading", { name: "Tu cuenta está lista" }).isVisible(), true);
    assert.equal(await page.getByText("Abrí WhatsApp y tocá Enviar.").isVisible(), true);
    assert.equal(await page.getByRole("textbox", { name: "Usuario" }).inputValue(), "fixture1982");
    assert.equal(await page.getByRole("textbox", { name: "Clave" }).inputValue(), "demo630");
    assert.equal(warmups, 3);
    assert.deepEqual(warmupRequests.slice(1), Array.from({ length: 2 }, () => ({
      slug: "template11", action: "prewarm", assignment: "signed-fixture", refresh: "destination_changed",
    })));
    assert.equal(creates.length, 3);
    assert.equal((creates[0] as { phone?: string }).phone, undefined);
    assert.equal((creates[1] as { phone?: string }).phone, "5491145239821");
    assert.equal((creates[0] as { assignment: string }).assignment, (creates[1] as { assignment: string }).assignment);
    assert.notDeepEqual(creates[1], creates[2]);
    assert.equal(tracking.length, 1);
    assert.equal(tracking[0].promo_code, "fixture-123456789abc");
    assert.equal(tracking[0].form_fn, "Martín");
    assert.equal(tracking[0].telefono_asignado, "");
    assert.equal(tracking[0].assigned_gerencia_id, undefined);
    assert.equal(tracking[0].landing_meta_cta_event, "Lead");
    assert.equal(tracking[0].event_id, oldEventId);
    assert.ok(!JSON.stringify(tracking).includes("demo630"));
    await link.evaluate(node => node.addEventListener("click", event => event.preventDefault()));
    const opened = page.waitForResponse(response => response.request().url().endsWith("/api/mkt-landing-account") &&
      response.request().method() === "POST" && response.request().postDataJSON()?.milestone === "whatsapp_click");
    const outbound = page.waitForResponse(response => response.url().includes("/entry-funnel") &&
      response.request().postDataJSON()?.events?.some((event: { name: string }) => event.name === "outbound_requested"));
    await link.click();
    assert.equal((await opened).status(), 202);
    assert.equal((await outbound).status(), 200);
    for (const name of ["cta_clicked", "credentials_visible", "outbound_requested"]) {
      const events = diagnostics.filter(event => event.name === name);
      assert.ok(events.length > 0, name);
      assert.ok(events.every(event => event.attempt_id === oldEventId), name);
    }
    assert.deepEqual(milestones.map(event => event.milestone), ["account_created", "whatsapp_click"]);
    assert.ok(!JSON.stringify(milestones).includes("demo630"));
    const events = [...firstPixelEvents, ...await pixelEvents()];
    assert.deepEqual(events.filter(args => args[0] === "trackSingle" && args[2] !== "PageView")
      .map(args => [args[2], args[4]]), [
      ["Lead", { eventID: oldEventId }],
      ["InitiateCheckout", { eventID: "account-1" }],
      ["Contact", { eventID: "whatsapp-1" }],
    ]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
