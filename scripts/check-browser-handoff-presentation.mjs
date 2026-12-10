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
const template9Path = "/prepare?t=p1.fixture&t9=1";

async function checkTemplate9Success(page) {
  const title = page.getByRole("heading", { name: "¡Cuenta creada!", exact: true });
  await title.waitFor();
  assert.equal(await page.locator(".account-success-check").isVisible(), true);
  assert.equal(await page.locator(".chat-purpose").isVisible(), false);
  assert.equal(await page.locator("#browser-hint").isVisible(), false);
  assert.equal(await page.locator("#status").innerText(), "");
  assert.equal(await page.locator("#username").innerText(), account.username);
  assert.equal(await page.locator("#password").innerText(), account.password);
  assert.equal(await title.evaluate(node => getComputedStyle(node).fontSize), "24px");
  assert.equal(await page.locator("#continue").evaluate(node => getComputedStyle(node).textTransform), "uppercase");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
}

async function visitWithBrowserPass(page, path) {
  // Use the pass that the page prepares with its own wallet and timing options.
  await Promise.all([
    page.waitForResponse(response => response.url() === origin + "/api/session/browser-transfer"
      && response.request().method() === "POST"),
    page.goto(origin + path),
  ]);
  assert.equal(await page.evaluate(() => window.gatewayBrowserTransfer.prepare()), true);
}

async function checkContinue(page, path, android, control = false) {
  await visitWithBrowserPass(page, path);
  const button = page.locator(path === "/318" ? "#agency-continue" : "#continue");
  await button.waitFor();
  if (path === template9Path) await checkTemplate9Success(page);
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
  const marker = await page.evaluate(() => JSON.parse(sessionStorage.getItem("gateway:agency-entry-timing")));
  const url = new URL(page.url());
  assert.equal(marker?.entrySource, path === "/318" ? "agency" : "landing");
  assert.equal(marker.path, url.pathname + url.search);
  assert.equal(marker.external, false);
}

async function checkAndroidReturn(page, path, persisted = false) {
  let issued = 0;
  const transfer = "**/api/session/browser-transfer";
  const issue = route => route.fulfill({ json: {
    url: origin + "/browser-transfer#a." + (issued++ ? "R" : "T").repeat(43), expiresAt: Date.now() + 30000,
  } });
  await page.route(transfer, issue);
  try {
    await visitWithBrowserPass(page, path);
    const button = page.locator(path === "/318" ? "#agency-continue" : "#continue");
    const label = await button.innerText();
    await button.tap();
    await page.waitForFunction(() => window.fixtureExternalRequests.length === 1);
    const dialog = page.locator("dialog.gateway-browser-guide");
    await dialog.waitFor();
    assert.equal(await button.isDisabled(), true);
    const renewed = page.waitForResponse(response => response.url() === origin + "/api/session/browser-transfer");
    await page.evaluate(persisted => {
      if (persisted) {
        dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
        return;
      }
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      document.dispatchEvent(new Event("visibilitychange"));
      Object.defineProperty(document, "hidden", { configurable: true, value: false });
      document.dispatchEvent(new Event("visibilitychange"));
      delete document.hidden;
    }, persisted);
    await renewed;
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await button.isEnabled(), true);
    assert.equal(await button.innerText(), label);
    if (path === template9Path) await checkTemplate9Success(page);
    assert.equal(new URL(page.url()).pathname, new URL(path, origin).pathname);
    assert.equal(await page.evaluate(() => window.gatewayBrowserTransfer.prepare()), true);
    await button.tap();
    await dialog.getByRole("button", { name: "Continuar acá", exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.fixtureExternalRequests.length), 1);
    await dialog.getByRole("button", { name: "Volver a mi cuenta", exact: true }).tap();
    await page.waitForFunction(() => window.fixtureExternalRequests.length === 2);
    assert.match((await page.evaluate(() => window.fixtureExternalRequests))[1], /#a\.R{43}#Intent/);
    assert.equal(issued, 2);
  } finally {
    await page.unroute(transfer, issue);
  }
}

async function checkReceiptReturn(page, repo) {
  const conversationId = "32323232-3232-4323-8323-323232323232";
  await page.goto(origin + "/entry");
  const bridge = await readFile(product(repo, "public", "gateway-compat", "gateway-share-client.js"), "utf8");
  // Load the shipped compatibility module without exercising the share-target worker.
  await page.addScriptTag({ type: "module", content: `
    import {createReceiptBridge} from ${JSON.stringify("data:text/javascript," + encodeURIComponent(bridge))};
    const options={ chatOrigin:"https://chat.fixture.invalid", frame:{contentWindow:{postMessage(){window.receiptReturn.messages++}}},
      openChat(){window.receiptReturn.opens++}, canReceiveShares:()=>false };
    const conversationId=${JSON.stringify(conversationId)};
    const identity={type:"atrio.widget.ready",conversationId};
    window.receiptReturn={opens:0,messages:0};
    const receipt=createReceiptBridge(options);
    await receipt.receive(identity);
    await receipt.receive({type:"atrio.widget.receipt-intent",conversationId,pending:true});
    window.receiptReturn.before=window.receiptReturn.opens;
    await createReceiptBridge(options).receive(identity);
    window.receiptReturn.done=true;
  ` });
  await page.waitForFunction(() => window.receiptReturn?.done);
  assert.deepEqual(await page.evaluate(() => window.receiptReturn), { opens: 1, messages: 0, before: 0, done: true });
}

async function checkExternalContinuation(browser, page, browserTransferPage, android) {
  await visitWithBrowserPass(page, "/prepare?t=p1.fixture");
  const next = page.locator("#continue");
  await next.waitFor();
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
      const { gatewayAgencyPage, gatewayPreparationTheme, renderPreparationPage, skinPreparationTheme, skinPresentation, browserTransferPage, template9EntryThemes } = await loadSource(root, [
        'export { gatewayAgencyPage } from "./src/lib/gateway-agency-page";',
        'export { gatewayPreparationTheme } from "./src/lib/gateway-entry-transition";',
        'export { renderPreparationPage } from "./src/lib/preparation-page";',
        'export { template9EntryThemes } from "./src/lib/template9-entry-themes";',
        'export { browserTransferPage } from "./src/lib/browser-transfer-page";',
        ...(skin ? ['export { skinPreparationTheme, skinPresentation } from "./src/lib/skin-presentation";'] : []),
      ].join("\n"));
      const authPage = await gatewayAgencyPage(code, 318, undefined, skin, skin ? skinPresentation(skin) : undefined, true).text();
      const theme = skin ? skinPreparationTheme(skin) : gatewayPreparationTheme(code);
      const preparer = renderPreparationPage("p1.fixture", theme, "", { browserTransfer: true });
      const externalPreparer = renderPreparationPage("p1.fixture", theme);
      const template9Preparer = renderPreparationPage("p1.fixture", theme, "", { browserTransfer: true, template9: template9EntryThemes[skin ?? code] });
      const template9External = renderPreparationPage("p1.fixture", theme, "", { template9: template9EntryThemes[skin ?? code] });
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
              const external = scenario.has("external");
              const standard = external ? externalPreparer : preparer;
              const branded = external ? template9External : template9Preparer;
              return route.fulfill({ contentType: "text/html", body: scenario.has("t9") ? branded : standard });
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
                entry_wait: scenario.has("t9") ? { ...entryWait, template9Created: true } : entryWait,
                returning_account: returning, account_created: !returning,
                entry_experiment: { safari_tap: !control },
              } });
            }
            if (pathname === "/start") return route.fulfill({ json: {
              ...account, entry_wait: scenario.has("t9") ? { ...entryWait, template9Created: true } : entryWait,
            } });
            if (pathname === "/api/session/recover") {
              assert.equal(route.request().postDataJSON().entry_confirmation, proof);
              return route.fulfill({ json: session });
            }
            if (pathname === "/entry") return route.fulfill({ contentType: "text/html", body: "<title>Casino de prueba</title>" });
            if (pathname === "/api/session/browser-transfer") {
              assert.equal(route.request().postDataJSON().entry_confirmation, proof);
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
            await checkContinue(page, template9Path, android);
            await checkContinue(page, "/prepare?t=p1.fixture&returning", android);
            if (android) {
              await checkAndroidReturn(page, template9Path, true);
              await checkAndroidReturn(page, "/318");
              await checkReceiptReturn(page, repo);
            }
            if (!android) await checkContinue(page, "/prepare?t=p1.fixture&control", false, true);
            if (code === "ganamos_net") await checkExternalContinuation(browser, page, browserTransferPage, android);
            await page.goto(origin + template9Path + "&external");
            await checkTemplate9Success(page);
            await page.locator("#continue").tap();
            await page.waitForURL(url => url.pathname === "/entry");
            console.log(engine.name(), skin || code, "mobile Continue from agency, signup and reentry PASS");
          }
          if (android) {
            // Keep the dialog in the page; native intent launch is covered separately.
            await page.addInitScript(() => Object.defineProperty(navigator, 'userActivation', {
              value: { isActive: false }, configurable: true,
            }));
            for (const path of ["/318", "/prepare"]) {
              await page.setViewportSize({ width: 320, height: 720 });
              await visitWithBrowserPass(page, path);
              assert.equal(await page.evaluate(() => window.gatewayBrowserTransfer.open({
                onStay: () => document.body.dataset.stayed = "true",
              })), true);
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
          await visitWithBrowserPass(page, "/318");
          assert.equal(await page.evaluate(() => window.gatewayBrowserTransfer.open()), true);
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
