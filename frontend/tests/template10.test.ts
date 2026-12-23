import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PGlite } from "@electric-sql/pglite";
import { LandingTemplateSection } from "../components/landing/LandingEditorForm";
import { LandingPixelSwitches } from "../components/landing/LandingPixelSwitches";
import { renderClassicPublicLandingHtml, renderClassicTemplate10InlineHtml, renderPublicLandingHtml } from "../components/public-landing/renderPublicLandingHtml";
import { renderTemplate9LegalHtml } from "../components/public-landing/template9Legal";
import { buildLandingConfig } from "../lib/landing/buildLandingConfig";
import { DEFAULT_CONFIG } from "../lib/landing/mocks";
import { switchLandingTemplate } from "../lib/landing/templateVariants";
import { type EntryFunnelEvent, validateEntryFunnelBatch } from "../lib/landing/entryFunnel";

const theme = switchLandingTemplate({ ...DEFAULT_CONFIG, template: "template2" }, "template10");
const payload = buildLandingConfig({
  id: "a0000000-0000-4000-8000-000000000001", name: "fixture", comment: "",
  pixelId: "123456789", postUrl: "https://events.invalid/conversions", landingTag: "FIXTURE",
  config: { ...theme, targetProvider: "multi_skin", multiSkinCode: "bet30",
    emailCaptureEnabled: true, interactionsEnabled: true, whatsappPrefillText: "Hola, quiero información",
    sendContactPixel: true },
});

test("Template 10 exposes both independent Pixel switches used by Template 2", () => {
  const render = (template: "template2" | "template10", checked: boolean) =>
    renderToStaticMarkup(createElement(LandingPixelSwitches, {
      config: { ...theme, template, sendViewContentPixel: checked, sendContactPixel: !checked },
      onChange() {},
    }));
  for (const checked of [true, false]) {
    const html = render("template10", checked);
    assert.equal(html, render("template2", checked));
    assert.ok(html.includes("Enviar ViewContent por Pixel"));
    assert.ok(html.includes("Enviar Contact por Pixel al tocar el CTA"));
  }
});
const landingConfig = { ...payload, layout: { ...payload.layout, ctaPosition: theme.ctaPosition } };

test("Template 10 is a private editor choice in the WhatsApp channel", () => {
  const props = { config: { ...theme, template: "template2" as const }, setConfig() {} };
  const options = (allowTemplate10: boolean) => renderToStaticMarkup(createElement(LandingTemplateSection, {
    ...props, allowAtrio: false, allowTemplate10,
  }));
  assert.doesNotMatch(options(false), /value="template10"/);
  assert.match(options(true), /value="template10"/);
  assert.doesNotMatch(options(true), /Plantilla 10 \(WhatsApp\)/);
  const locked = renderToStaticMarkup(createElement(LandingTemplateSection, { ...props, config: theme }));
  const selected = locked.match(/<input[^>]*value="template10"[^>]*>/)?.[0] ?? "";
  assert.match(selected, /\bdisabled\b/);
  assert.match(selected, /\bchecked\b/);
  assert.match(locked, /Plantilla 10 no está habilitada para este cliente/);
  assert.equal(theme.ctaDestination, "whatsapp");
  assert.equal(landingConfig.layout.template, 10);
  assert.equal(landingConfig.tracking.skin_code, "bet30");
});

test("both renderers use the selected brand, standard WhatsApp button and branded legal links", () => {
  for (const [base, html] of [
    ["/l/fixture", renderPublicLandingHtml({ slug: "fixture", config: landingConfig })],
    ["/fixture", renderClassicPublicLandingHtml({ slug: "fixture", config: landingConfig }, "")],
    ["/fixture", renderClassicTemplate10InlineHtml({ slug: "fixture", config: landingConfig })],
  ]) {
    assert.match(html, /class="public-landing template9"/);
    assert.match(html, /\/public-assets\/template9\/bet30_logo\.webp/);
    assert.match(html, /type="button" class="template9__cta" data-public-landing-cta/);
    assert.match(html, /<h1>Creá tu <b>cuenta gratis<\/b><\/h1>/);
    assert.match(html, /class="template9__phone-label" for="template10-email">Email \(opcional\)<\/label><input id="template10-email" data-inline-email-input/);
    assert.ok(html.includes(`href="${base}/privacidad"`));
    assert.doesNotMatch(html, /<form data-template7-form|data-template7-runtime|\[data-gateway-entry/);
    assert.match(html, /entry-funnel:v1:/);
    assert.doesNotMatch(html, /data-public-landing-social-proof|data-public-landing-trigger/);
    const privacy = renderTemplate9LegalHtml(landingConfig, "privacidad", base)!;
    assert.match(privacy, /WhatsApp/);
    assert.doesNotMatch(privacy, /Atrio/);
  }
});

test("Template 10 distinguishes Ganamos from Ganamos+ on WhatsApp landings and legal pages", () => {
  for (const [provider, label] of [["ganamos_net", "Ganamos"], ["multi_skin", "Ganamos+"]] as const) {
    const branded = buildLandingConfig({
      id: landingConfig.id, name: "fixture", comment: "", pixelId: "123456",
      postUrl: "https://events.invalid/conversions", landingTag: "T10",
      config: { ...theme, targetProvider: provider, multiSkinCode: "ganamos_plus" },
    });
    const config = { ...branded, layout: { ...branded.layout, ctaPosition: theme.ctaPosition } };
    assert.equal(config.tracking.target_provider, provider);
    assert.equal(config.tracking.ctaDestination, "whatsapp");
    const landing = { slug: "fixture", config };
    for (const html of [renderPublicLandingHtml(landing), renderClassicTemplate10InlineHtml(landing)]) {
      assert.ok(html.includes(`alt="${label}" class="template9__logo"`));
      assert.doesNotMatch(html, /Ganamos NET/);
    }
    const legal = renderTemplate9LegalHtml(config, "privacidad", "/fixture");
    assert.ok(legal);
    assert.ok(legal.includes(`Esta landing de ${label} permite iniciar una conversación por WhatsApp.`));
    assert.doesNotMatch(legal, /Ganamos NET/);
  }
});

test("Template 10 keeps the two title phrases together and only displays the first information line", () => {
  const custom = structuredClone(landingConfig);
  assert.ok(custom.content);
  custom.content.title = ["Jugá en", "Bet30 & más", "Línea vieja"];
  custom.content.subtitle = ["Online todo el día", "Información vieja", ""];
  custom.emailCapture = { enabled: false };
  const render = (config: typeof custom) => renderPublicLandingHtml({ slug: "fixture", config });
  const html = render(custom);
  assert.match(html, /<h1>Jugá en <b>Bet30 &amp; más<\/b><\/h1>/);
  assert.match(html, /<p class="template9__subtitle">Online todo el día<\/p>/);
  assert.doesNotMatch(html, /<h1>[^<]*Línea vieja|<p class="template9__subtitle">[^<]*Información vieja|data-inline-email-input/);
  custom.content.title = ["Creá tu cuenta gratis", "", ""];
  assert.match(render(custom), /<h1>Creá tu cuenta gratis<\/h1>/);
});

test("Template 10 defaults to the pilot and follows changes to the client permission", async () => {
  const db = new PGlite();
  const pilot = "a0000000-0000-4000-8000-000000000001";
  const other = "a0000000-0000-4000-8000-000000000002";
  const admin = "a0000000-0000-4000-8000-000000000003";
  try {
    await db.exec(`
      create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key, email text);
      create function auth.uid() returns uuid language sql stable
        as $$ select current_setting('request.jwt.claim.sub', true)::uuid $$;
      grant usage on schema auth to authenticated;
      insert into auth.users values ('${pilot}', 'goldencajeros@gmail.com'), ('${other}', 'other@example.invalid'), ('${admin}', 'admin@example.invalid');
      create table public.profiles (id uuid primary key, role text);
      insert into public.profiles values ('${pilot}', 'client'), ('${other}', 'client'), ('${admin}', 'admin');
      grant select on public.profiles to authenticated;
      create table public.client_module_permissions (user_id uuid primary key, show_atrio boolean default false);
      alter table public.client_module_permissions enable row level security;
      grant select on public.client_module_permissions to authenticated;
      create policy own_permission on public.client_module_permissions for select
        to authenticated using (user_id = (select auth.uid()));
      insert into public.client_module_permissions values ('${pilot}', true);
      create table public.landings (user_id uuid, config jsonb, landing_config jsonb);
      alter table public.landings enable row level security;
      grant select, insert, update on public.landings to authenticated;
      create policy existing_access on public.landings for all to authenticated using (true) with check (true);
    `);
    await db.exec(await readFile(new URL("../../supabase/migrations/20261210005500_template10_whatsapp_private_access.sql", import.meta.url), "utf8"));
    const { rows } = await db.query("select user_id, show_atrio, show_template10 from public.client_module_permissions");
    assert.deepEqual(rows, [{ user_id: pilot, show_atrio: true, show_template10: true }]);
    await db.exec(`set role authenticated; set "request.jwt.claim.sub" to '${other}'`);
    assert.deepEqual((await db.query("select user_id from public.client_module_permissions")).rows, []);
    await assert.rejects(db.query("insert into client_module_permissions (user_id, show_template10) values ($1, true)", [other]), { code: "42501" });
    await db.query("insert into landings values ($1, '{\"template\":\"template2\"}', '{}')", [other]);
    await assert.rejects(db.query("update landings set config = '{\"template\":\"template10\"}'"), { code: "42501" });
    for (const layout of ['{"layout":{"template":10}}', '{"layout":{"template":10.0}}', '{"layout":{"template":"10"}}']) {
      await assert.rejects(db.query("insert into landings values ($1, '{}', $2)", [other, layout]), { code: "42501" });
      await assert.rejects(db.query("update landings set landing_config = $1 where user_id = $2", [layout, other]), { code: "42501" });
    }
    await db.exec(`set "request.jwt.claim.sub" to '${pilot}'`);
    await assert.rejects(db.query("insert into landings values ($1, '{\"template\":\"template10\"}', '{}')", [other]), { code: "42501" });
    await db.query("insert into landings values ($1, '{\"template\":\"template10\"}', '{}')", [pilot]);
    await db.query("update landings set landing_config = '{\"layout\":{\"template\":10}}' where user_id = $1", [pilot]);
    await db.exec(`set "request.jwt.claim.sub" to '${other}'`);
    await assert.rejects(db.query("update landings set landing_config = landing_config where user_id = $1", [pilot]), { code: "42501" });
    await db.exec(`set "request.jwt.claim.sub" to '${admin}'`);
    assert.deepEqual((await db.query("select show_template10 from client_module_permissions where user_id = $1", [pilot])).rows, [{ show_template10: true }]);
    await db.query("update landings set landing_config = landing_config where user_id = $1", [pilot]);
    await assert.rejects(db.query("update landings set config = '{\"template\":\"template10\"}' where user_id = $1", [other]), { code: "42501" });
    await db.exec("reset role");
    await db.query("insert into client_module_permissions (user_id, show_template10) values ($1, true)", [other]);
    await db.query("update client_module_permissions set show_template10 = false where user_id = $1", [pilot]);
    await db.exec(`set role authenticated; set "request.jwt.claim.sub" to '${other}'`);
    await db.query("update landings set config = '{\"template\":\"template10\"}' where user_id = $1", [other]);
    await db.exec(`set "request.jwt.claim.sub" to '${pilot}'`);
    await assert.rejects(db.query("update landings set landing_config = landing_config where user_id = $1", [pilot]), { code: "42501" });
    assert.deepEqual((await db.query("select config, landing_config from landings where user_id = $1", [pilot])).rows, [{
      config: { template: "template10" }, landing_config: { layout: { template: 10 } },
    }]);
    await db.query("update landings set config = $1, landing_config = $2 where user_id = $3", [
      '{"template":"template2"}', '{"layout":{"template":2}}', pilot,
    ]);
  } finally {
    await db.close();
  }
});

test("mobile Template 10 prewarms WhatsApp and respects both Pixel switches while tracking Contact and diagnostics", {
  skip: process.env.RUN_TEMPLATE10_BROWSER !== "1",
  timeout: 90_000,
}, async () => {
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const previousKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://api.fixture.invalid";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "synthetic-key";
  const { chromium, webkit } = await import("playwright");
  try {
    for (const browserType of [chromium, webkit]) {
      const browser = await browserType.launch();
      try {
        for (const classic of [false, true]) for (const pixelEnabled of [true, false]) {
          const pilot = pixelEnabled;
          const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
          const config = {
            ...landingConfig,
            whatsappPilotDiagnostics: pilot,
            // Previously published configs may still have the pre-WhatsApp modal enabled.
            leadCapture: { ...landingConfig.leadCapture!, enabled: true },
            tracking: { ...landingConfig.tracking, sendContactPixel: pixelEnabled },
          };
          const html = classic
            ? `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${renderClassicTemplate10InlineHtml({ slug: "fixture", config })}`
            : renderPublicLandingHtml({ slug: "fixture", config });
          const errors: string[] = [];
          const requests: string[] = [];
          const diagnostics: EntryFunnelEvent[] = [];
          const pixel: Array<{ pixel: string; event: string; eventId?: string }> = [];
          page.on("pageerror", error => errors.push(error.message));
          await page.exposeFunction("recordFixturePixel", (call: typeof pixel[number]) => { pixel.push(call); });
          // WebKit's intercepted beacon omits its body. Exercise the same payload through fetch.
          await page.addInitScript(() => { navigator.sendBeacon = () => false; });
          await page.route("**/*", async route => {
            const url = new URL(route.request().url());
            requests.push(`${route.request().method()} ${url.hostname}${url.pathname}`);
            if (url.pathname === "/l/fixture") return route.fulfill({ contentType: "text/html", body: html });
            if (url.hostname === "wa.me") return route.fulfill({ status: 204 });
            if (url.hostname === "connect.facebook.net") {
              // Record the calls before the CTA navigates to WhatsApp and destroys this document.
              return route.fulfill({ contentType: "application/javascript", body: `
                const queue = window.fbq.queue;
                const record = call => {
                  if (call[0] === "trackSingle") {
                    window.recordFixturePixel({ pixel: call[1], event: call[2], eventId: call[4]?.eventID });
                  }
                };
                queue.forEach(record);
                const push = queue.push.bind(queue);
                queue.push = (...calls) => { calls.forEach(record); return push(...calls); };
                window.__fixturePixelDownloaded = true;
              ` });
            }
            if (url.pathname === "/api/journey-start") {
              const input = route.request().postDataJSON();
              const viewContent = input?.event_name === "AtrioMetaView" && input.provenance?.fbc_source === "url";
              return route.fulfill({ json: viewContent && pixelEnabled ? { eventId: "fixture-view", pixel: "123456789" } : {} });
            }
            if (url.pathname === "/api/entry-funnel") {
              const batch = validateEntryFunnelBatch(route.request().postDataJSON());
              requests.push(`entry batch: ${batch?.events.map(event => event.name).join(", ") ?? "invalid"}`);
              if (!batch) return route.fulfill({ status: 400, json: { accepted: false, reason: "invalid_batch" } });
              diagnostics.push(...batch.events);
              assert.doesNotMatch(JSON.stringify(batch), /fixture-private@example\.invalid/);
              return route.fulfill({ json: { accepted: true, event_ids: batch.events.map(event => event.id) } });
            }
            if (url.pathname === "/public-assets/template9/bet30_logo.webp") {
              const body = await readFile(new URL(`../public${url.pathname}`, import.meta.url));
              return route.fulfill({ contentType: "image/webp", body });
            }
            if (/^\/public-assets\/template-entry\/landing-[a-f0-9]{24}\.(css|js)$/.test(url.pathname)) {
              const body = await readFile(new URL(`../public${url.pathname}`, import.meta.url), "utf8");
              return route.fulfill({ contentType: url.pathname.endsWith(".css") ? "text/css" : "text/javascript", body });
            }
            const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "apikey, authorization, content-type, x-entry-request-id" };
            const body = url.pathname === "/functions/v1/landing-phone" ? { phone: "5491100000000", gerenciaId: 17 } : {};
            return route.fulfill({ status: 200, headers, contentType: "application/json", json: body });
          });
          await Promise.all([
            page.waitForRequest(request => new URL(request.url()).pathname === "/functions/v1/landing-phone"),
            page.waitForResponse(response => response.url().endsWith("/api/journey-start")
              && response.request().postDataJSON()?.event_name === "AtrioMetaView"),
            page.goto("https://fixture.invalid/l/fixture?fbclid=fixture-click&campana=fixture-campaign"),
          ]);
          await page.waitForFunction(() => Boolean(Reflect.get(window, "__fixturePixelDownloaded")));
          assert.equal(requests.filter(request => request.includes("/functions/v1/landing-phone")).length, 1);
          assert.ok(await page.getByRole("img", { name: "Bet30" }).evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0));
          await page.getByRole("button", { name: "Entendido" }).click();
          assert.equal(await page.locator("[data-template9-cookie-notice]").isVisible(), false);
          const email = page.getByRole("textbox", { name: "Email (opcional)" });
          assert.equal(await email.isVisible(), true);
          assert.equal(await email.getAttribute("required"), null);
          await email.fill("fixture-private@example.invalid");
          const [destination, contact, diagnostic] = await Promise.all([
            page.waitForRequest(request => new URL(request.url()).hostname === "wa.me", { timeout: 8000 }),
            page.waitForRequest(request => request.url().endsWith("/api/track") && request.postDataJSON()?.payload?.event_name === "Contact", { timeout: 8000 }),
            page.waitForRequest(request => request.url().endsWith("/api/entry-funnel")
              && validateEntryFunnelBatch(request.postDataJSON())?.events.some(event => event.name === "cta_clicked") === true, { timeout: 8000 }),
            page.getByRole("button", { name: "CONTINUAR POR WHATSAPP" }).click(),
          ]).catch(error => {
            throw new Error(`${browserType.name()} ${classic ? "classic" : "constructor"}: ${error.message}\n${requests.join("\n")}\n${errors.join("\n")}`);
          });
          const url = new URL(destination.url());
          assert.equal(url.pathname, "/5491100000000");
          assert.match(url.searchParams.get("text") ?? "", /Hola, quiero información/);
          const tracked = contact.postDataJSON().payload;
          assert.equal(tracked.redirect_channel, "whatsapp");
          assert.equal(tracked.campana, "fixture-campaign");
          assert.equal(tracked.sendContactPixel, pixelEnabled);
          assert.equal(requests.filter(request => request.includes("/functions/v1/landing-phone")).length, 1);
          assert.ok(pixel.some(event => event.pixel === "123456789" && event.event === "PageView"));
          assert.equal(pixel.some(event => event.event === "ViewContent" && event.eventId === "fixture-view"), pixelEnabled);
          assert.equal(pixel.some(event => event.event === "Contact" && event.eventId === tracked.event_id), pixelEnabled);
          const batch = validateEntryFunnelBatch(diagnostic.postDataJSON());
          assert.equal(batch?.template, 10);
          const click = batch.events.find(event => event.name === "cta_clicked");
          assert.ok(click?.attempt_id);
          assert.equal(click.engine, classic ? "classic" : "constructor");
          // Leaving for WhatsApp can resend an unacknowledged batch. The collector deduplicates by event ID.
          const starts = diagnostics.filter(event => event.name === "attempt_started");
          assert.equal(new Set(starts.map(event => event.id)).size, 1);
          assert.ok(starts.every(event => event.attempt_id === click.attempt_id && event.attempt_number === 1));
          for (const name of ["wa_email_focus", "wa_email_valid", "wa_cta_tapped"]) {
            assert.equal(diagnostics.some(event => event.name === name), pilot, name);
          }
          assert.deepEqual(errors, []);
          await page.close();
        }
      } finally {
        await browser.close();
      }
    }
  } finally {
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousKey;
  }
});
