// La pantalla de ingreso por gerencia ante un dispositivo que ya creó su cuenta:
// «¡Hola de nuevo!», «Continuar a mi cuenta» y el enlace «Ingresar con otra cuenta».
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { loadSource } from "./gateway-browser-fixtures.mjs";
import { loadProductPaths } from "./product-worktrees.mjs";

const require = createRequire(new URL("../frontend/package.json", import.meta.url));
let playwright;
try { playwright = require(path.join(process.env.APPDATA, "npm/node_modules/playwright")); }
catch { playwright = require("playwright"); }
const productPath = loadProductPaths();
const output = fileURLToPath(new URL("../.local/gateway-agency-known-device", import.meta.url));
await mkdir(output, { recursive: true });
const providers = { rey_de_ases: "landing-autologuin", ases_del_norte: "ases-gateway", ganamos_net: "ganamos-gateway", multi_skin: "multi-skin-gateway" };
const origin = "https://gateway.example";
const session = { username: "cliente", entry_confirmation: "ge1.fixture", recovery_token: "encrypted-fixture", redirect_url: "/home?gateway_chat=open" };
const pages = new Map();
for (const [provider, repo] of Object.entries(providers)) {
  const { gatewayAgencyPage } = await loadSource(productPath(repo), "export {gatewayAgencyPage} from './src/lib/gateway-agency-page';");
  pages.set(provider, {
    first: await gatewayAgencyPage(provider, 17, undefined, undefined, undefined, false, undefined, origin).text(),
    returning: await gatewayAgencyPage(provider, 17, undefined, undefined, undefined, false, undefined, origin, true).text(),
  });
}
let checks = 0;
for (const [engineName, engine] of [["Chromium", playwright.chromium], ["WebKit", playwright.webkit]]) {
  const browser = await engine.launch({ headless: true });
  try {
    for (const [provider, repo] of Object.entries(providers)) for (const viewport of [{ width: 390, height: 844 }, { width: 1365, height: 768 }]) {
      const label = `${engineName} ${provider} ${viewport.width}x${viewport.height}`;
      const context = await browser.newContext({ viewport });
      const page = await context.newPage(), calls = [], errors = [];
      let visit = "returning", known = true, refuse = false;
      page.on("pageerror", error => errors.push(error.message));
      await context.route("**/*", async route => {
        const url = new URL(route.request().url());
        assert.equal(url.origin, origin);
        if (url.pathname === "/17") return route.fulfill({ contentType: "text/html", body: pages.get(provider)[visit] });
        if (/\.(webp|png|svg)$/.test(url.pathname)) {
          return route.fulfill({ contentType: url.pathname.endsWith("webp") ? "image/webp" : "image/png",
            body: await readFile(path.join(productPath(repo), "public", url.pathname)) });
        }
        if (url.pathname === "/api/agency-entry/17") {
          const input = route.request().postDataJSON(); calls.push(input);
          if (input.action === "resume") return route.fulfill({ json: { active: false, ...(known && input.returning_device === true ? { known_username: "cliente" } : {}) } });
          if (input.action === "continue") return refuse
            ? route.fulfill({ status: 409, json: { error: "No encontramos una cuenta en este dispositivo. Ingresá con tu usuario y contraseña." } })
            : route.fulfill({ json: session });
          return route.fulfill({ status: 401, json: { error: "Revisá tus datos." } });
        }
        if (url.pathname === "/api/session/recover") return route.fulfill({ json: { active: true, entry_confirmed: true } });
        if (url.pathname === "/manifest.webmanifest") return route.fulfill({ json: { name: "Fixture", icons: [] } });
        if (route.request().resourceType() === "image" && url.pathname.endsWith(".ico")) return route.fulfill({ status: 204 });
        if (/^\/(?:gateway-assets\/[a-f0-9]{16}\/|gateway-compat\/)?gateway-client\.(js|css)$/.test(url.pathname)) {
          return route.fulfill({ contentType: url.pathname.endsWith(".js") ? "application/javascript" : "text/css", body: "" });
        }
        assert.ok(["/home", "/entry"].includes(url.pathname), "Unexpected agency fixture request: " + url.pathname);
        return route.fulfill({ contentType: "text/html", body: "<main>Casino y chat</main>" });
      });

      // 1. Dispositivo reconocido: se ofrece su cuenta, sin abrir sesión todavía.
      await page.goto(origin + "/17");
      await page.locator("#agency-returning-title").waitFor({ state: "visible" });
      assert.deepEqual(calls, [{ action: "resume", recovery_token: null, returning_device: true, agency_id: 17 }], label);
      assert.equal((await page.locator("#agency-account-title").innerText()).trim(), "¡Hola de nuevo, cliente!", label);
      const proceed = page.getByRole("button", { name: "Continuar a mi cuenta", exact: true });
      const other = page.getByRole("button", { name: "Ingresar con otra cuenta", exact: true });
      assert.equal(await proceed.isEnabled(), true, label); assert.equal(await other.isVisible(), true, label);
      for (const hidden of ["#agency-access", "#agency-credentials", "#agency-account-login", "#agency-created-title"])
        assert.equal(await page.locator(hidden).isVisible(), false, `${label}: ${hidden}`);
      const link = await other.evaluate(node => { const style = getComputedStyle(node), box = node.getBoundingClientRect();
        return { underline: style.textDecorationLine, background: style.backgroundColor, height: box.height }; });
      assert.equal(link.underline, "underline", label); assert.equal(link.background, "rgba(0, 0, 0, 0)", label);
      assert.ok(link.height >= 44, `${label}: el enlace conserva 44 px de zona táctil`);
      const boxes = await page.evaluate(() => ["#agency-continue", "#agency-other-account"].map(selector => document.querySelector(selector).getBoundingClientRect().toJSON()));
      assert.ok(boxes[1].top >= boxes[0].bottom, `${label}: el enlace queda debajo del botón`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${label}: sin desborde horizontal`);
      if (viewport.width === 390 || provider === "ganamos_net")
        await page.screenshot({ path: path.join(output, `${engineName.toLowerCase()}-${provider}-${viewport.width}-known.png`) });
      await page.waitForTimeout(150);
      assert.equal(calls.length, 1, `${label}: reconocer el dispositivo no abre la sesión`);
      checks++;

      // 2. «Ingresar con otra cuenta» abre el login de siempre, vacío.
      await other.click();
      await page.locator("#username").waitFor({ state: "visible" });
      assert.equal(await page.locator("#agency-account").isVisible(), false, label);
      assert.equal(await page.locator("#username").inputValue(), "", label);
      assert.equal(await page.locator("#title").innerText(), "Ingresá a tu cuenta", label);
      assert.equal(await page.evaluate(() => document.activeElement?.id), "username", label);
      assert.equal(await page.locator("#name").isVisible(), false, label);
      assert.equal(calls.length, 1, label);
      checks++;

      // 3. Si no se puede continuar, se explica y se ofrece el ingreso con usuario.
      refuse = true;
      await page.reload(); await proceed.waitFor({ state: "visible" });
      await proceed.click();
      await page.locator("#agency-account-login").waitFor({ state: "visible" });
      assert.match(await page.locator("#agency-feedback").innerText(), /No encontramos una cuenta en este dispositivo/, label);
      assert.equal(await other.isVisible(), false, label);
      assert.equal(await proceed.isEnabled(), true, label);
      assert.deepEqual(calls.at(-1), { action: "continue", agency_id: 17 }, label);
      await page.locator("#agency-account-login").click();
      assert.equal(await page.locator("#username").inputValue(), "cliente", label);
      checks++;

      // 4. «Continuar a mi cuenta» abre la sesión de esa cuenta y entra.
      refuse = false;
      await page.reload(); await proceed.waitFor({ state: "visible" });
      const before = calls.length;
      await proceed.click();
      await page.waitForURL(origin + "/home?gateway_chat=open");
      assert.deepEqual(calls.slice(before), [{ action: "continue", agency_id: 17 }], label);
      checks++;

      // 5. Primera visita o dispositivo sin cuenta: el formulario actual, sin cambios.
      visit = "first";
      await page.goto(origin + "/17");
      await page.locator("#username").waitFor({ state: "visible" });
      assert.equal(calls.at(-1).action, "resume", label); assert.equal("returning_device" in calls.at(-1), false, label);
      visit = "returning"; known = false;
      await page.goto(origin + "/17");
      await page.locator("#username").waitFor({ state: "visible" });
      assert.equal(await page.locator("#agency-account").isVisible(), false, label);
      assert.equal(await other.isVisible(), false, label);
      checks++;

      assert.deepEqual(errors, [], label);
      await context.close();
    }
  } finally { await browser.close(); }
}
console.log(JSON.stringify({ gatewayAgencyKnownDevice: "passed", checks, screenshots: output }));
