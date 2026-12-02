// Real mobile pages, buttons and styles. Capture the OS navigation request and
// simulate returning focus after Facebook cancels its native confirmation.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { loadProductPaths } from "./product-worktrees.mjs";
import { loadSource } from "./gateway-browser-fixtures.mjs";

const product = loadProductPaths();
const require = createRequire(product("landing-builder", "frontend/package.json"));
const { chromium, webkit } = require("playwright");
const brands = [
  ["landing-autologuin", "rey_de_ases", "#1a1a1f", "#d4af37"],
  ["ases-gateway", "ases_del_norte", "#242424", "#555555"],
  ["ganamos-gateway", "ganamos_net", "#1c082e", "#a726d9"],
  ["multi-skin-gateway", "multi_skin", "#1c082e", "#a726d9", "ganamos_plus"],
  ["multi-skin-gateway", "multi_skin", "#101010", "#da4167", "bet30", "#16161a"],
];
const origin = "https://gateway.fixture.invalid";
const androidUa = "Mozilla/5.0 (Linux; Android 13; wv) [FBAN/FB4A;FBAV/500.0]";
const mobileUa = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) [FBAN/FBIOS;FBAV/550.0]";
const assetPaths = new Set(["/gateway-compat/gateway-browser-transfer.js", "/gateway-pwa-guide.js"]);
const browserPass = origin + "/browser-transfer#a." + "T".repeat(43);
const proof = "confirmed-fixture";
const account = {
  username: "jugador318", password: "fixture", entry_confirmation: proof, entry_id: "entry-fixture",
  redirect_url: "/entry?gateway_chat=open&gateway_action=wallet",
};
const session = { active: true, entry_confirmed: true, entry_id: account.entry_id };
const entryWait = { enabled: false, seconds: 4, continueButtonEnabled: true };

async function checkContinue(page, path, android, control = false) {
  await page.goto(origin + path);
  const button = page.locator(path === "/318" ? "#agency-continue" : "#continue");
  await button.waitFor();
  await page.waitForFunction(() => window.gatewayBrowserTransfer?.prepare());
  await button.tap();
  const dialog = page.locator("dialog.gateway-browser-guide");
  if (control) {
    await dialog.waitFor();
    assert.deepEqual(await page.evaluate(() => window.fixtureExternalRequests), []);
  } else {
    await page.waitForFunction(() => window.fixtureExternalRequests.length === 1);
    const [requested] = await page.evaluate(() => window.fixtureExternalRequests);
    if (android) {
      assert.match(requested, /^intent:\/\/gateway\.fixture\.invalid\/browser-transfer#/);
    } else {
      assert.equal(requested, browserPass.replace(/^https:/, "x-safari-https:"));
      assert.equal(await dialog.count(), 0, "The iOS guide stays closed during native confirmation");
      await page.evaluate(() => {
        dispatchEvent(new Event("blur"));
        dispatchEvent(new Event("focus"));
      });
      await dialog.waitFor();
    }
  }
  await dialog.getByRole("button", { name: "Continuar acá", exact: true }).click();
  await page.waitForURL(url => url.pathname === "/entry");
  assert.match(page.url(), /\/entry\?gateway_chat=open/);
}

async function checkExternalContinuation(browser, page, browserTransferPage, android) {
  await page.goto(origin + "/prepare?t=p1.fixture");
  const next = page.locator("#continue");
  await next.waitFor();
  await page.waitForFunction(() => window.gatewayBrowserTransfer?.prepare());
  await next.tap();
  await page.waitForFunction(() => window.fixtureExternalRequests.length === 1);
  const [request] = await page.evaluate(() => window.fixtureExternalRequests);
  const url = android
    ? decodeURIComponent(request.split("S.browser_fallback_url=")[1].split(";")[0])
    : request.replace(/^x-safari-https:/, "https:");
  assert.equal(url, browserPass);
  if (!android) {
    await page.evaluate(() => {
      dispatchEvent(new Event("blur"));
      dispatchEvent(new Event("focus"));
      dispatchEvent(new Event("pagehide"));
    });
    assert.equal(await page.locator("dialog.gateway-browser-guide").count(), 0);
  }
  const external = await browser.newContext({
    userAgent: android ? "Mozilla/5.0 (Linux; Android 14) Chrome/131 Mobile Safari/537.36"
      : "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Version/18.1 Mobile Safari/605.1.15",
  });
  try {
    assert.deepEqual(await external.cookies(), []);
    let redeemed = false;
    await external.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/browser-transfer") {
        const response = browserTransferPage();
        return route.fulfill({ headers: Object.fromEntries(response.headers), body: await response.text() });
      }
      if (url.pathname === "/api/session/browser-transfer") {
        assert.equal(route.request().postDataJSON().ticket, browserPass.split("#")[1]);
        assert.equal(redeemed, false);
        redeemed = true;
        await external.addCookies([{ name: "fixture-session", value: account.username, url: origin }]);
        return route.fulfill({ json: { redirect: account.redirect_url } });
      }
      if (url.pathname === "/entry") {
        assert.equal(redeemed, true);
        assert.equal((await external.cookies(origin)).find(cookie => cookie.name === "fixture-session")?.value, account.username);
        return route.fulfill({ contentType: "text/html", body: '<p id="account-confirmed">jugador318</p>' });
      }
      return route.fulfill({ status: 404 });
    });
    const outside = await external.newPage();
    const errors = [];
    outside.on("pageerror", error => errors.push(error.message));
    outside.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
    await outside.goto(url);
    try {
      await outside.locator("#account-confirmed").waitFor({ timeout: 12000 });
    } catch (error) {
      throw new Error(JSON.stringify({ path: new URL(outside.url()).pathname, text: await outside.locator("body").innerText(), redeemed, errors }), { cause: error });
    }
    assert.equal(await outside.locator("#account-confirmed").innerText(), account.username);
    assert.equal(new URL(outside.url()).searchParams.get("gateway_action"), "wallet");
  } finally {
    await external.close();
  }
}
let checks = 0;
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const selected = brands.filter(([, code]) => !process.argv[2] || code === process.argv[2]);
    assert.ok(selected.length, "Unknown gateway provider");
    for (const [repo, code, background, accent, skin, preparationBackground] of selected) {
      const root = product(repo);
      const { gatewayAgencyPage, gatewayPreparationTheme, renderPreparationPage, skinPreparationTheme, skinPresentation, browserTransferPage } = await loadSource(root, [
        'export { gatewayAgencyPage } from "./src/lib/gateway-agency-page";',
        'export { gatewayPreparationTheme } from "./src/lib/gateway-entry-transition";',
        'export { renderPreparationPage } from "./src/lib/preparation-page";',
        'export { browserTransferPage } from "./src/lib/browser-transfer-page";',
        ...(skin ? ['export { skinPreparationTheme, skinPresentation } from "./src/lib/skin-presentation";'] : []),
      ].join("\n"));
      const authPage = await gatewayAgencyPage(code, 318, undefined, skin, skin ? skinPresentation(skin) : undefined, true).text();
      const preparer = renderPreparationPage("p1.fixture", skin ? skinPreparationTheme(skin) : gatewayPreparationTheme(code), "", { browserTransfer: true });
      for (const android of [false, true]) {
        const context = await browser.newContext({
          viewport: { width: android ? 320 : 375, height: 720 },
          userAgent: android ? androidUa : mobileUa, hasTouch: true, reducedMotion: "reduce", serviceWorkers: "block",
        });
        try {
          let scenario = new URLSearchParams();
          await context.route("**/*", async route => {
            const { pathname, searchParams } = new URL(route.request().url());
            if (pathname === "/318") return route.fulfill({ contentType: "text/html", body: authPage });
            if (pathname === "/prepare") {
              scenario = searchParams;
              return route.fulfill({ contentType: "text/html", body: preparer });
            }
            if (pathname === "/api/agency-entry/318") {
              assert.equal(route.request().postDataJSON().action, "resume");
              return route.fulfill({ json: { ...account, active: true } });
            }
            if (pathname === "/api/preparations/complete" || pathname === "/api/preparations/account") {
              const returning = scenario.has("returning");
              const control = scenario.has("control");
              return route.fulfill({ json: {
                ...account, entry_token: "fixture", continuation_token: "fixture", handoff_url: origin + "/start?t=h1.fixture",
                entry_wait: entryWait, returning_account: returning, account_created: !returning,
                entry_experiment: { safari_tap: !control },
              } });
            }
            if (pathname === "/start") return route.fulfill({ json: { ...account, entry_wait: entryWait } });
            if (pathname === "/api/session/recover") {
              assert.equal(route.request().postDataJSON().entry_confirmation, proof);
              return route.fulfill({ json: session });
            }
            if (pathname === "/entry") return route.fulfill({ contentType: "text/html", body: "<title>Casino de prueba</title>" });
            if (pathname === "/api/session/browser-transfer") {
              assert.ok([proof, "fixture"].includes(route.request().postDataJSON().entry_confirmation));
              return route.fulfill({ json: { url: browserPass, expiresAt: Date.now() + 30000 } });
            }
            if (assetPaths.has(pathname)) {
              const asset = await readFile(product(repo, "public", pathname.slice(1)), "utf8");
              const body = pathname.endsWith("/gateway-browser-transfer.js")
                ? asset.replaceAll("location.assign(", "window.fixtureExternalRequests.push(")
                : asset;
              return route.fulfill({ contentType: "text/javascript", body });
            }
            if (pathname.endsWith(".png") || pathname.endsWith(".webp") || pathname.endsWith(".avif")) {
              const image = await readFile(product(repo, "public", pathname.slice(1))).catch(() => null);
              if (image) return route.fulfill({ body: image });
            }
            return route.fulfill({ json: { active: false } });
          });
          const page = await context.newPage();
          await page.addInitScript(() => { window.fixtureExternalRequests = []; });
          const nativeEngine = android ? engine === chromium : engine === webkit;
          if (nativeEngine && (!skin || skin === "ganamos_plus")) {
            await checkContinue(page, "/318", android);
            await checkContinue(page, "/prepare?t=p1.fixture", android);
            await checkContinue(page, "/prepare?t=p1.fixture&returning", android);
            if (!android) await checkContinue(page, "/prepare?t=p1.fixture&control", false, true);
            if (code === "ganamos_net") await checkExternalContinuation(browser, page, browserTransferPage, android);
            console.log(engine.name(), skin || code, "mobile Continue from agency, signup and reentry PASS");
          }
          if (android) {
            // Keep the dialog in the page; native intent launch is covered separately.
            await page.addInitScript(() => Object.defineProperty(navigator, 'userActivation', {
              value: { isActive: false }, configurable: true,
            }));
            for (const path of ["/318", "/prepare"]) {
              await page.setViewportSize({ width: 320, height: 720 });
              await page.goto(origin + path);
              await page.waitForFunction(() => window.gatewayBrowserTransfer?.kind === "android");
              await page.evaluate(async () => {
                await window.gatewayBrowserTransfer.prepare("fixture");
                window.gatewayBrowserTransfer.open({ onStay: () => document.body.dataset.stayed = "true" });
              });
              const dialog = page.getByRole("dialog");
              const badge = dialog.locator(".ig-badge img");
              await badge.waitFor();
              await badge.evaluate(img => img.decode());
              const appearance = await dialog.evaluate(el => {
                const style = getComputedStyle(el);
                const panel = el.querySelector(".ig-sheet");
                const sheet = panel.getBoundingClientRect();
                const {paddingTop,paddingBottom} = getComputedStyle(panel);
                return { paddingTop,paddingBottom, background: style.getPropertyValue("--ig-bg").trim(), accent: style.getPropertyValue("--ig-accent").trim(),
                  backdrop: getComputedStyle(el,"::backdrop").backgroundColor, top: sheet.top, bottom: sheet.bottom };
              });
              assert.equal(appearance.background, path === "/prepare" ? preparationBackground || background : background);
              assert.equal(appearance.accent, accent);
              assert.notEqual(appearance.backdrop, "rgba(0, 0, 0, 0)");
              const center = (appearance.top + appearance.bottom) / 2;
              assert.ok(Math.abs(center - 720 / 2) <= 2, "Android dialog centers in the viewport");
              assert.equal(appearance.paddingTop, "58px");
              assert.equal(appearance.paddingBottom, "24px");
              assert.ok(appearance.bottom <= 692);
              await dialog.getByRole("button", { name: "Abrir en el navegador", exact: true }).and(dialog.locator(".ig-btn1")).waitFor();
              const stay = dialog.getByRole("button", {name: "Continuar acá", exact: true}).and(dialog.locator(".ig-btn2"));
              await page.setViewportSize({ width: 320, height: 520 });
              const shortScreen = await dialog.locator(".ig-sheet").boundingBox();
              assert.ok(shortScreen && shortScreen.y > 34 && shortScreen.y + shortScreen.height <= 476);
              assert.ok(Math.abs(shortScreen.y + shortScreen.height / 2 - 520 / 2) <= 2);
              await stay.click();
              await dialog.waitFor({ state: "detached" });
              assert.equal(await page.locator("body").getAttribute("data-stayed"), "true");
              checks++;
            }
            console.log(engine.name(), skin || code, "Android branded handoff for agency and landing PASS");
            continue;
          }
          await page.goto(origin + "/318");
          await page.waitForFunction(() => window.gatewayBrowserTransfer);
          await page.evaluate(async () => {
            await window.gatewayBrowserTransfer.prepare("fixture");
            window.gatewayBrowserTransfer.open();
          });
          const dialog = page.getByRole("dialog");
          await dialog.locator(".ig-badge img").waitFor();
          const appearance = await dialog.evaluate(el => {
            const style = getComputedStyle(el);
            const sheet = el.querySelector(".ig-sheet").getBoundingClientRect();
            return { background: style.getPropertyValue("--ig-bg").trim(), accent: style.getPropertyValue("--ig-accent").trim(),
              top: sheet.top, end: sheet.bottom, left: sheet.left };
          });
          assert.equal(appearance.background, background);
          assert.equal(appearance.accent, accent);
          assert.ok(appearance.top >= 40 && appearance.top < 100 && appearance.end < 720 && appearance.left >= 10);
          await dialog.getByRole("button", { name: "Copiar enlace", exact: true }).waitFor();
          await dialog.getByRole("button", { name: /Continuar ac/ }).waitFor();
          await dialog.getByRole("button", { name: /Cerrar gu/ }).click();
          await dialog.waitFor({ state: "detached" });
          assert.equal(new URL(page.url()).pathname, "/318");

          await page.goto(origin + "/prepare");
          assert.equal(await page.locator("img.logo").evaluate(el => getComputedStyle(el).filter), "none");
          assert.match(await page.locator(".entry-logo-halo").evaluate(el => getComputedStyle(el, "::before").backgroundImage), /radial-gradient/);
          console.log(engine.name(), code, "branded Safari fallback and transparent transition PASS");
          checks++;
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
}
assert.equal(checks, brands.filter(([, code]) => !process.argv[2] || code === process.argv[2]).length * 6);
