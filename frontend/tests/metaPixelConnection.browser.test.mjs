import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { build } from "esbuild";
import tailwind from "@tailwindcss/postcss";
import postcss from "postcss";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../", import.meta.url));
const endpoint = "https://panel.test/api/meta/connection";
const configId = "a0bbe72b-93bf-4dfe-90a4-09fa082ad551";
const originalPixel = "12345001";

async function mountPanel(t, viewport, role = "client") {
  const cssPath = fileURLToPath(new URL("../app/globals.css", import.meta.url));
  const [bundle, css] = await Promise.all([
    build({
      absWorkingDir: root, outfile: "panel.js", write: false, bundle: true,
      tsconfig: "tsconfig.json", define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
      plugins: [{ name: "local-panel", setup(plugin) {
        plugin.onResolve({ filter: /\/supabaseClient$/ }, () => ({ namespace: "fixture", path: "database" }));
        plugin.onResolve({ filter: /\/CurrencyScope$/ }, () => ({ namespace: "fixture", path: "currency" }));
        plugin.onLoad({ filter: /^currency$/, namespace: "fixture" }, () => ({ contents: 'export const useCurrencyScope = () => ({ currencyScope: "ARS" });' }));
        plugin.onLoad({ filter: /^database$/, namespace: "fixture" }, () => ({ contents: "export const supabase = window.database;" }));
      } }],
      stdin: { resolveDir: root, loader: "tsx", contents: `
        import { createRoot } from "react-dom/client";
        import { ActionFeedbackProvider } from "./components/ui/ActionNotice";
        import { AppConfirmProvider } from "./components/ui/AppConfirmDialog";
        import IntegracionesMetaCapi from "./components/integraciones/IntegracionesMetaCapi";
        createRoot(document.querySelector("main")).render(<ActionFeedbackProvider><AppConfirmProvider><IntegracionesMetaCapi /></AppConfirmProvider></ActionFeedbackProvider>);
      ` },
    }),
    postcss([tailwind({ base: root })]).process(await readFile(cssPath, "utf8"), { from: cssPath }),
  ]);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport });
  const renderErrors = [];
  page.on("pageerror", error => renderErrors.push(error.message));
  t.after(() => assert.deepEqual(renderErrors, []));
  page.setDefaultTimeout(5000);
  await page.route("**/*", route => route.request().isNavigationRequest()
    ? route.fulfill({ contentType: "text/html", body: '<!doctype html><html lang="es"><main></main></html>' })
    : route.abort());
  await page.goto(`https://panel.test/${role === "admin" ? "admin" : "dashboard"}/integraciones?section=meta`);
  await page.evaluate(({ configId, originalPixel, role }) => {
    const rows = {
      profiles: [{ nombre: "fixture", role }],
      conversions_config: [],
      conversions_pixel_configs: [{ id: configId, pixel_id: originalPixel, meta_access_token: "previous-test-credential", meta_currency: "ARS" }],
    };
    const removal = window.pixelRemoval = { landings: [], readError: null, beforeDelete: null, queries: [], deletions: [] };
    window.database = {
      auth: {
        getUser: async () => ({ data: { user: { id: role } } }),
        getSession: async () => ({ data: { session: { access_token: "demo" } } }),
      },
      async rpc(name, args) {
        if (name !== "get_pixel_landing_usage") throw new Error("Unexpected RPC " + name);
        removal.queries.push(args);
        return { data: removal.landings, error: removal.readError };
      },
      from(table) {
        if (!Object.hasOwn(rows, table)) throw new Error("Unexpected table " + table);
        let deleting = false;
        const filters = {};
        const query = {
          select: () => query, order: () => query,
          eq(key, value) { filters[key] = value; return query; },
          delete() { deleting = true; return query; },
          maybeSingle: async () => ({ data: rows[table][0] ?? null }),
          then(resolve, reject) {
            if (!deleting) return Promise.resolve({ data: rows[table] }).then(resolve, reject);
            if (table !== "conversions_pixel_configs") throw new Error("Unexpected delete " + table);
            removal.deletions.push(filters);
            if (removal.beforeDelete) return Promise.resolve({ error: removal.beforeDelete }).then(resolve, reject);
            rows[table] = rows[table].filter(row => row.pixel_id !== filters.pixel_id);
            return Promise.resolve({ error: null }).then(resolve, reject);
          },
        };
        return query;
      },
    };
  }, { configId, originalPixel, role });
  await page.addStyleTag({ content: css.css });
  await page.addScriptTag({ content: bundle.outputFiles.find(file => file.path.endsWith(".js")).text });
  return page;
}

for (const role of ["client", "admin"]) {
  test(`pixel removal in ${role} integrations shows dependencies and handles concurrent assignment`, async t => {
    const page = await mountPanel(t, { width: 960, height: 800 }, role);
    const remove = page.getByRole("button", { name: "Eliminar píxel " + originalPixel });
    const blocked = page.getByRole("dialog", { name: "Este píxel está en uso" });
    const confirmation = page.getByRole("dialog", { name: "Eliminar píxel" });

    await page.evaluate(() => {
      window.pixelRemoval.landings = [{ id: "a", name: "Campaña Norte" }, { id: "b", name: "Campaña Sur" }];
    });
    await remove.click();
    await blocked.waitFor();
    assert.deepEqual(await blocked.getByRole("listitem").allTextContents(), ["Campaña Norte", "Campaña Sur"]);
    assert.ok(await blocked.getByText(/guardá los cambios/).isVisible());
    assert.equal(await blocked.getByRole("button", { name: /eliminar/i }).count(), 0);
    assert.deepEqual(await page.evaluate(() => window.pixelRemoval.queries), [{ p_user_id: role, p_pixel_id: originalPixel }]);
    await blocked.getByRole("button", { name: "Entendido" }).click();

    await page.evaluate(() => { window.pixelRemoval.landings = []; window.pixelRemoval.readError = { code: "offline" }; });
    await remove.click();
    await page.getByText(/No se pudo verificar qué landings/).first().waitFor();
    assert.equal(await confirmation.count(), 0);

    await page.evaluate(() => { window.pixelRemoval.readError = null; });
    await remove.click();
    await confirmation.getByRole("button", { name: "Cancelar" }).click();
    assert.deepEqual(await page.evaluate(() => window.pixelRemoval.deletions), []);
    await remove.click();
    await confirmation.waitFor();
    await page.evaluate(() => {
      window.pixelRemoval.beforeDelete = {
        code: "23503", message: "pixel_in_use_by_landing", details: JSON.stringify([{ id: "c", name: "Recién publicada" }]),
      };
    });
    await confirmation.getByRole("button", { name: "Eliminar píxel" }).click();
    await blocked.getByText("Recién publicada").waitFor();
    await blocked.getByRole("button", { name: "Entendido" }).click();
    for (const details of [null, "truncated"]) {
      await page.evaluate(() => { window.pixelRemoval.landings = []; });
      await remove.click();
      await confirmation.waitFor();
      await page.evaluate(details => {
        window.pixelRemoval.landings = [{ id: "c", name: "Recién publicada" }];
        window.pixelRemoval.beforeDelete.details = details;
      }, details);
      await confirmation.getByRole("button", { name: "Eliminar píxel" }).click();
      await blocked.getByText("Recién publicada").waitFor();
      await blocked.getByRole("button", { name: "Entendido" }).click();
    }
    await page.evaluate(() => { window.pixelRemoval.landings = []; });
    await remove.click();
    await confirmation.waitFor();
    await page.evaluate(() => { window.pixelRemoval.readError = { code: "offline" }; });
    await confirmation.getByRole("button", { name: "Eliminar píxel" }).click();
    await blocked.getByText(/consultar la lista actual/).waitFor();
    await blocked.getByRole("button", { name: "Entendido" }).click();
    await page.evaluate(() => { window.pixelRemoval.readError = null; });
    await page.evaluate(() => { window.pixelRemoval.beforeDelete = null; });
    await remove.click();
    await confirmation.getByRole("button", { name: "Eliminar píxel" }).click();
    await remove.waitFor({ state: "detached" });
    assert.deepEqual(await page.evaluate(() => window.pixelRemoval.deletions),
      Array(5).fill({ user_id: role, pixel_id: originalPixel }));
  });
}

// Keep each response under test control so overlap between a closed modal and its successor is deterministic.
async function startProbe(page, modal, trigger = () => modal.getByRole("button", { name: "Probar conexión" }).click()) {
  let capture;
  const next = new Promise(resolve => { capture = resolve; });
  await page.route(endpoint, capture, { times: 1 });
  await trigger();
  const route = await next;
  assert.equal(route.request().method(), "POST");
  assert.equal(route.request().headers().authorization, "Bearer demo");
  return route;
}

async function checkActionContrast(modal) {
  for (const label of ["Probar conexión", "Cancelar"]) {
    const ratios = await modal.getByRole("button", { name: label }).evaluate(button => {
      const ctx = document.createElement("canvas").getContext("2d");
      function paint(color) {
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
        const rgb = [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map(byte => {
          const value = byte / 255;
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
      }
      const ancestors = [];
      for (let node = button.parentElement; node; node = node.parentElement) ancestors.unshift(node);
      let surface = paint("white");
      for (const node of ancestors) surface = paint(getComputedStyle(node).backgroundColor);
      const style = getComputedStyle(button);
      const fill = paint(style.backgroundColor);
      const text = paint(style.color);
      const contrast = (x, y) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
      return { text: contrast(text, fill), surface: contrast(fill, surface) };
    });
    assert.ok(ratios.text >= 4.5, label + " text contrast " + ratios.text.toFixed(2));
    assert.ok(ratios.surface >= 1.5, label + " fill contrast " + ratios.surface.toFixed(2));
  }
}

async function checkPixelModals(t, viewport) {
  const page = await mountPanel(t, viewport);
  const openAdd = page.getByRole("button", { name: /añadir p[ií]xel/i });
  const openEdit = page.getByRole("button", { name: "Editar píxel " + originalPixel });
  const modal = page.getByRole("dialog");
  const cancel = modal.getByRole("button", { name: "Cancelar" });
  const toggleCode = modal.getByRole("button", { name: "Usar código de Meta (opcional)" });
  const code = modal.getByLabel("Código de Probar eventos de Meta", { exact: true });
  let probeCount = 0;
  page.on("request", request => { if (request.url() === endpoint) probeCount++; });
  await openAdd.click();
  const pixel = modal.getByLabel("ID del píxel", { exact: true });
  const name = modal.getByLabel("Identificación (opcional)", { exact: true });
  const token = modal.getByLabel("Access token", { exact: true });
  assert.equal(await pixel.inputValue(), "");
  assert.equal(await name.inputValue(), "");
  assert.equal(await token.inputValue(), "");
  assert.equal(await name.evaluate(element => element.tagName), "TEXTAREA");
  assert.equal(await token.getAttribute("type"), "password");
  assert.equal(await token.getAttribute("autocomplete"), "new-password");

  await pixel.fill("987651");
  await name.fill("Un borrador");
  await token.fill("new-test-credential");
  await checkActionContrast(modal);
  await toggleCode.click();
  await code.press("Enter");
  await modal.getByRole("alert").filter({ hasText: "Ingresá el código" }).waitFor();
  assert.equal(probeCount, 0);
  await code.fill(" TEST_OFFICIAL_ADD ");
  const hint = modal.getByText("En el Administrador de eventos", { exact: false });
  assert.ok(await hint.isVisible());
  assert.equal(await code.getAttribute("aria-describedby"), await hint.getAttribute("id"));
  const firstAdd = await startProbe(page, modal, () => code.press("Enter"));
  assert.ok(await code.isDisabled());
  await page.keyboard.press("Enter");
  assert.equal(probeCount, 1);
  assert.deepEqual(firstAdd.request().postDataJSON(), { pixelId: "987651", token: "new-test-credential", testEventCode: "TEST_OFFICIAL_ADD" });
  await firstAdd.fulfill({ json: { connected: true, message: "Prueba con código aceptada." } });
  await modal.getByRole("status").filter({ hasText: "Prueba con código aceptada." }).waitFor();
  await toggleCode.click();
  assert.equal(await code.count(), 0);
  assert.equal(await modal.getByText("Prueba con código aceptada.").count(), 0);
  const add = await startProbe(page, modal);
  assert.deepEqual(add.request().postDataJSON(), { pixelId: "987651", token: "new-test-credential" });
  await add.fulfill({ status: 422, json: { connected: false, message: "Meta requiere un código de prueba.", code: "meta_test_code_required" } });
  await modal.getByRole("alert").filter({ hasText: "Meta requiere un código de prueba." }).waitFor();
  assert.equal(await code.inputValue(), "");
  await modal.getByRole("button", { name: "Probar conexión" }).click();
  await modal.getByRole("alert").filter({ hasText: "Ingresá el código" }).waitFor();
  await code.fill("TEST24");
  const retry = await startProbe(page, modal);
  assert.deepEqual(retry.request().postDataJSON(), { pixelId: "987651", token: "new-test-credential", testEventCode: "TEST24" });

  await cancel.click();
  await openEdit.click();
  await checkActionContrast(modal);
  await toggleCode.click();
  assert.equal(await code.inputValue(), "");
  await code.fill("TEST_OFFICIAL_EDIT");
  const saved = await startProbe(page, modal);
  assert.deepEqual(saved.request().postDataJSON(), { pixelConfigId: configId, testEventCode: "TEST_OFFICIAL_EDIT" });
  await retry.fulfill({ json: { connected: true, message: "Resultado del borrador anterior" } });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await page.getByText("Resultado del borrador anterior").count(), 0);
  assert.equal(await modal.getByRole("button", { name: "Probando…" }).isDisabled(), true);
  await saved.fulfill({ json: { connected: true, message: "Meta aceptó la prueba." } });
  await modal.getByRole("status").filter({ hasText: "Meta aceptó la prueba." }).waitFor();
  await toggleCode.click();
  const automatic = await startProbe(page, modal);
  assert.deepEqual(automatic.request().postDataJSON(), { pixelConfigId: configId });
  await automatic.fulfill({ json: { connected: true, message: "Prueba automática aceptada." } });
  await modal.getByRole("status").filter({ hasText: "Prueba automática aceptada." }).waitFor();

  await modal.getByText("Conexión y credenciales", { exact: false }).first().click();
  await modal.getByRole("button", { name: "Editar datos" }).click();
  await modal.getByLabel("Pixel ID", { exact: true }).fill("987652");
  const changedId = await startProbe(page, modal);
  assert.deepEqual(changedId.request().postDataJSON(), { pixelConfigId: configId, pixelId: "987652" });
  await changedId.fulfill({ status: 403, json: { connected: false, message: "El token no tiene acceso a este píxel." } });
  await modal.getByRole("alert").filter({ hasText: "El token no tiene acceso a este píxel." }).waitFor();
  await modal.getByLabel("Access token", { exact: true }).fill("replacement-test-credential");
  const changedToken = await startProbe(page, modal);
  assert.deepEqual(changedToken.request().postDataJSON(), { pixelId: "987652", token: "replacement-test-credential" });
  await changedToken.fulfill({ json: { connected: true, message: "El token nuevo funcionó." } });
  await modal.getByRole("status").filter({ hasText: "El token nuevo funcionó." }).waitFor();
  await cancel.click();
  await openAdd.click();
  assert.equal(await pixel.inputValue(), "");
  assert.equal(await name.inputValue(), "");
  assert.equal(await token.inputValue(), "");
  assert.equal(await modal.getByText("El token nuevo funcionó.").count(), 0);
}

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  test(`add/edit Meta pixel at ${viewport.width}px: credentials, connection status and stale responses`,
    { timeout: 55000 }, t => checkPixelModals(t, viewport));
}
