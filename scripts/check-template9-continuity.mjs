import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { loadProductPaths } from "./product-worktrees.mjs";
import { loadSource, targets } from "./gateway-browser-fixtures.mjs";

const product = loadProductPaths();
const { chromium, webkit } = createRequire(product("landing-builder", "frontend/package.json"))("playwright");
const { renderTemplate9View, TEMPLATE9_UI_SCRIPT, TEMPLATE9_CSS, ENTRY_FORM_BUSY_SCRIPT } = await loadSource(product("landing-builder", "frontend"), `
  export {renderTemplate9View,TEMPLATE9_UI_SCRIPT} from "./components/public-landing/template9View";
  export {TEMPLATE9_CSS} from "./components/public-landing/template9Css";
  export {ENTRY_FORM_BUSY_SCRIPT} from "./lib/landing/entryFormBusy";
`);
const landing = "https://landing.fixture.invalid";
const gateway = "https://gateway.fixture.invalid";
const account = {
  username: "jugador318", password: "fixture", account_created: true, entry_token: "fixture",
  continuation_token: "fixture", handoff_url: gateway + "/start?t=h1.fixture",
  entry_wait: { enabled: false, seconds: 4, continueButtonEnabled: true, template9Created: true },
};

async function geometry(page, selectors) {
  return page.evaluate(selectors => Object.fromEntries(Object.entries(selectors).map(([name, selector]) => {
    const node = document.querySelector(selector);
    const { x, y, width, height } = node.getBoundingClientRect();
    return [name, { x, y, width, height }];
  })), selectors);
}

function sameLayout(actual, reference, description) {
  for (const [element, box] of Object.entries(actual)) {
    for (const [dimension, value] of Object.entries(box)) {
      assert.ok(Math.abs(value - reference[element][dimension]) <= 1.5,
        `${description} ${element}.${dimension}: ${value} vs ${reference[element][dimension]}\n${JSON.stringify({ actual, reference })}`);
    }
  }
}

async function checkTimedEntry(browser, renderPreparationPage, theme, entry, continueButtonEnabled) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  try {
    const page = await context.newPage();
    await page.clock.install();
    let release;
    const waiting = new Promise(resolve => { release = resolve; });
    const result = {
      ...account,
      entry_wait: { enabled: true, seconds: 60, continueButtonEnabled,
        ...(continueButtonEnabled ? { template9Created: true } : {}) },
    };
    await context.route("**/*", async route => {
      const { pathname, searchParams } = new URL(route.request().url());
      if (pathname === "/prepare") return route.fulfill({ contentType: "text/html",
        body: renderPreparationPage("p1.fixture", theme, "", { template9: entry, template9Layout: searchParams.get("t9") }) });
      if (pathname === "/api/preparations/complete") {
        await waiting;
        return route.fulfill({ json: result });
      }
      if (pathname === "/start") return route.fulfill({ json: { ...result, redirect_url: "/entry",
        entry_confirmation: "fixture", entry_id: "fixture" } });
      if (pathname === "/api/session/recover") return route.fulfill({ json: { active: true, entry_confirmed: true, entry_id: "fixture" } });
      if (pathname === "/entry") return route.fulfill({ body: "Entry ready" });
      return route.fulfill({ status: 204 });
    });
    await page.goto(gateway + "/prepare?t=p1.fixture&t9=1-390-844-34-326-250-640#creando-cuenta", { waitUntil: "domcontentloaded" });
    const loading = await geometry(page, { cta: ".template9__loading-progress" });
    const login = page.waitForResponse(response => new URL(response.url()).pathname === "/start");
    release();
    await login;
    await page.locator('#state[data-view="account"] #status:empty').waitFor({ state: "attached" });
    const progress = page.getByRole("progressbar");
    assert.equal(await page.locator("#continue").isVisible(), continueButtonEnabled);
    assert.equal(await progress.isVisible(), !continueButtonEnabled, "The waiting indicator should use the hidden CTA's space");
    assert.equal(await page.locator("[data-entry-progress]").count(), 1);
    sameLayout(await geometry(page, { cta: continueButtonEnabled ? "#continue" : ".template9__account-action" }), loading,
      `timed entry (Continue ${continueButtonEnabled})`);
    await page.clock.fastForward(60_000);
    await page.waitForURL(gateway + "/entry");
  } finally {
    await context.close();
  }
}

const common = { card: ".template9__card", logo: ".template9__logo" };
for (const engine of [chromium, webkit]) {
  let checks = 0;
  const browser = await engine.launch();
  try {
    for (const { repo, code } of targets) {
      const { gatewayPreparationTheme, renderPreparationPage, template9EntryThemes, skinPreparationTheme } =
        await loadSource(product(repo), `
          export {gatewayPreparationTheme} from "./src/lib/gateway-entry-transition";
          export {renderPreparationPage} from "./src/lib/preparation-page";
          export {template9EntryThemes} from "./src/lib/template9-entry-themes";
          ${code === "multi_skin" ? 'export {skinPreparationTheme} from "./src/lib/skin-presentation";' : ""}
        `);
      for (const skin of code === "multi_skin" ? ["ganamos_plus", "bet30"] : [undefined]) {
        const theme = skin ? skinPreparationTheme(skin) : gatewayPreparationTheme(code);
        const entry = template9EntryThemes[skin ?? code];
        for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1280, height: 800 }]) {
          for (const whatsapp of [true, false]) for (const custom of !whatsapp && code === "ganamos_net" && viewport.width === 390 ? [false, true] : [false])
          for (const playerPassword of viewport.width === 390 && !custom ? [false, true] : [false]) {
            const description = [engine.name(), skin ?? code, viewport.width, whatsapp, custom, playerPassword].join(" ");
            const context = await browser.newContext({ viewport, reducedMotion: "reduce",
              ...(custom ? { isMobile: true, deviceScaleFactor: 2.625 } : {}) });
            const page = await context.newPage();
            let release;
            const wait = new Promise(resolve => { release = resolve; });
            try {
              const content = custom ? { title: ["Creá tu cuenta", "en unos segundos"], subtitle: ["Info en la primera línea", "y en la segunda"],
                ctaText: "CREAR MI CUENTA PARA JUGAR EN MI PLATAFORMA · +18" } : undefined;
              const html = renderTemplate9View({ layout: { template: 9 }, tracking: { target_provider: code, skin_code: skin }, content,
                template7Capture: { whatsapp, playerPassword } });
              await context.route("**/*", async route => {
                const { origin, pathname, searchParams } = new URL(route.request().url());
                if (origin === landing && pathname === "/") return route.fulfill({ contentType: "text/html", body:
                  '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>' + TEMPLATE9_CSS +
                  '</style>' + html + TEMPLATE9_UI_SCRIPT + '<script>' + ENTRY_FORM_BUSY_SCRIPT + '</script>' });
                if (pathname === "/prepare") return route.fulfill({ contentType: "text/html",
                  body: renderPreparationPage("p1.fixture", theme, "", { template9: entry, template9Layout: searchParams.get("t9") }) });
                if (pathname === "/api/preparations/complete" || pathname === "/api/preparations/account") {
                  await wait;
                  return route.fulfill({ json: account });
                }
                if (pathname === "/start") return route.fulfill({ json: { ...account, redirect_url: "/entry",
                  entry_confirmation: "fixture", entry_id: "fixture" } });
                if (pathname === entry.logo) return route.fulfill({ contentType: "image/webp",
                  body: await readFile(product(repo, "public", pathname.slice(1))) });
                return route.fulfill({ status: 204 });
              });
              await page.goto(landing);
              const reference = await geometry(page, { ...common, cta: "[data-public-landing-cta]", name: "#template9-name" });
              assert.equal(await page.locator("#template9-whatsapp").count(), whatsapp ? 1 : 0);
              assert.equal(await page.locator("#template9-password").count(), playerPassword ? 1 : 0);
              if (whatsapp || playerPassword) Object.assign(reference, await geometry(page, { secondRow: playerPassword ? "#template9-password" : "#template9-whatsapp" }));
              await page.evaluate(() => setEntryFormBusy(document.querySelector("[data-public-landing-cta]"), true, true));
              sameLayout(await geometry(page, { ...common, cta: "[data-template7-creating]" }), reference, description + " submit");
              let layout = await page.evaluate(() => window.__T9_PREPARE_LAYOUT__());
              assert.equal(layout.split("-").length, whatsapp && playerPassword ? 8 : 7);
              if (custom) {
                const [version, width, height, ...dimensions] = layout.split("-");
                // Simulate a one-pixel difference between the reported viewport and the media query.
                layout = [version, Number(width) + 1, Number(height) - 1, ...dimensions].join("-");
              }
              await page.goto(gateway + "/prepare?t=p1.fixture&t9=" + layout + "#creando-cuenta", { waitUntil: "domcontentloaded" });
              sameLayout(await geometry(page, { ...common, cta: ".template9__loading-progress" }), reference, description + " loading");
              assert.equal(await page.locator(".template9__logo").getAttribute("src"), entry.logo);
              release();
              await page.locator("#continue").waitFor();
              sameLayout(await geometry(page, { ...common, cta: "#continue", name: ".credential-row",
                ...(whatsapp || playerPassword ? { secondRow: ".credential-password .credential-row" } : {}) }), reference, description + " success");
              assert.equal(await page.locator("#username").innerText(), account.username);
              assert.equal(await page.locator("#password").innerText(), account.password);
              assert.equal(await page.locator("#continue").evaluate(node => getComputedStyle(node).textTransform), "uppercase");
              assert.equal(await page.locator("#copy").evaluate(node => getComputedStyle(node).backgroundColor), "rgba(0, 0, 0, 0)");
              assert.equal(await page.locator(".account-success-check").isVisible(), true);
              assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), description);
              if (process.env.TEMPLATE9_ARTIFACT_DIR && engine.name() === "webkit" && code === "ganamos_net" && viewport.width === 390 && whatsapp) {
                await page.screenshot({ path: resolve(process.env.TEMPLATE9_ARTIFACT_DIR, "template9-credenciales.png") });
              }
              if (custom) {
                const card = page.locator(".template9--preparation");
                const measuredAction = () => card.evaluate(node => getComputedStyle(node).getPropertyValue("--t9-landed-action").trim());
                assert.equal(await measuredAction(), `${Math.round(reference.cta.height * 10) / 10}px`, description);
                await page.setViewportSize({ ...viewport, width: viewport.width + 3 });
                assert.equal(await measuredAction(), "", description + " changed viewport");
              }
              checks++;
            } finally {
              release();
              await context.close();
            }
          }
        }
        for (const continueButtonEnabled of [true, false]) {
          await checkTimedEntry(browser, renderPreparationPage, theme, entry, continueButtonEnabled);
          checks++;
        }
      }
    }
  } finally {
    await browser.close();
  }
  console.log(engine.name(), checks, "checks of Template 9 continuity");
}
