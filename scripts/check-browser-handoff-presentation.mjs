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
  ["multi-skin-gateway", "multi_skin", "#1c082e", "#a726d9"],
];
const origin = "https://gateway.fixture.invalid";
const mobileUa = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) [FBAN/FBIOS;FBAV/550.0]";
const assetPaths = new Set(["/gateway-compat/gateway-browser-transfer.js", "/gateway-pwa-guide.js"]);
const browserPass = origin + "/browser-transfer#a." + "T".repeat(43);
let checks = 0;
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    for (const [repo, code, background, accent] of brands) {
      const root = product(repo);
      const { gatewayAgencyPage, gatewayPreparationTheme, renderPreparationPage } = await loadSource(root, [
        'export { gatewayAgencyPage } from "./src/lib/gateway-agency-page";',
        'export { gatewayPreparationTheme } from "./src/lib/gateway-entry-transition";',
        'export { renderPreparationPage } from "./src/lib/preparation-page";',
      ].join("\n"));
      const authPage = await gatewayAgencyPage(code, 318, undefined, undefined, undefined, true).text();
      const preparer = renderPreparationPage("p1.fixture", gatewayPreparationTheme(code), "", { browserTransfer: true });
      const context = await browser.newContext({
        viewport: { width: 375, height: 720 },
        userAgent: mobileUa, reducedMotion: "reduce", serviceWorkers: "block",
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
  } finally {
    await browser.close();
  }
}
assert.equal(checks, 8);
