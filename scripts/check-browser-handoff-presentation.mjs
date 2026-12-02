// Real styles and dialog markup with a fixture pass. Native UI is tested separately.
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
let checks = 0;
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    for (const [repo, code, background, accent, skin, preparationBackground] of brands) {
      const root = product(repo);
      const { gatewayAgencyPage, gatewayPreparationTheme, renderPreparationPage, skinPreparationTheme, skinPresentation } = await loadSource(root, [
        'export { gatewayAgencyPage } from "./src/lib/gateway-agency-page";',
        'export { gatewayPreparationTheme } from "./src/lib/gateway-entry-transition";',
        'export { renderPreparationPage } from "./src/lib/preparation-page";',
        ...(skin ? ['export { skinPreparationTheme, skinPresentation } from "./src/lib/skin-presentation";'] : []),
      ].join("\n"));
      const authPage = await gatewayAgencyPage(code, 318, undefined, skin, skin ? skinPresentation(skin) : undefined, true).text();
      const preparer = renderPreparationPage("p1.fixture", skin ? skinPreparationTheme(skin) : gatewayPreparationTheme(code), "", { browserTransfer: true });
      for (const android of [false, true]) {
        const context = await browser.newContext({
          viewport: { width: android ? 320 : 375, height: 720 },
          userAgent: android ? androidUa : mobileUa, reducedMotion: "reduce", serviceWorkers: "block",
        });
        try {
          await context.route("**/*", async route => {
            const { pathname } = new URL(route.request().url());
            if (pathname === "/318") return route.fulfill({ contentType: "text/html", body: authPage });
            if (pathname === "/prepare") return route.fulfill({ contentType: "text/html", body: preparer });
            if (pathname === "/api/session/browser-transfer") return route.fulfill({ json: { url: browserPass, expiresAt: Date.now() + 30000 } });
            if (assetPaths.has(pathname)) return route.fulfill({ contentType: "text/javascript", body: await readFile(product(repo, "public", pathname.slice(1))) });
            if (pathname.endsWith(".png") || pathname.endsWith(".webp") || pathname.endsWith(".avif")) {
              const image = await readFile(product(repo, "public", pathname.slice(1))).catch(() => null);
              if (image) return route.fulfill({ body: image });
            }
            return route.fulfill({ json: { active: false } });
          });
          const page = await context.newPage();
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
assert.equal(checks, 30);
