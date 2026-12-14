import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { build } from "esbuild";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../", import.meta.url));

test("the pilot editor scopes Purchase options to the selected landing pixel", async t => {
  const bundle = await build({
    absWorkingDir: root, bundle: true, write: false, tsconfig: "tsconfig.json",
    define: { "process.env.NODE_ENV": '"production"' },
    stdin: { resolveDir: root, loader: "tsx", contents: `
      import { useState } from "react";
      import { createRoot } from "react-dom/client";
      import { LandingPixelSwitches } from "./components/landing/LandingPixelSwitches";
      import { landingPixelOption } from "./lib/landing/landingPixelOptions";
      import { DEFAULT_CONFIG } from "./lib/landing/mocks";
      import { buildLandingConfig } from "./lib/landing/buildLandingConfig";
      import { withCurrentTemplateSnapshot } from "./lib/landing/templateVariants";
      const enabled = location.pathname !== "/other";
      const pixels = [
        landingPixelOption({ pixel_id: "12345001", comment: "Principal", meta_currency: "ARS",
          repeat_purchase_capi_calendar_timezone: "America/Argentina/Buenos_Aires" }),
        landingPixelOption({ pixel_id: "12345002", comment: "Alternativo", meta_currency: "PYG" }),
      ];
      function Fixture() {
        const [pixel, setPixel] = useState(() => pixels.find(item => item.pixel_id === sessionStorage.getItem("pixel")) ?? pixels[0]);
        const [config, setConfig] = useState(() => JSON.parse(sessionStorage.getItem("editor-config") ?? "null")
          ?? { ...DEFAULT_CONFIG, template: "template11" });
        const published = buildLandingConfig({
          id: "fixture", name: "purchase-test", comment: "", postUrl: "", landingTag: "test", pixelId: pixel.pixel_id, config,
        });
        return <>
          <button type="button" onClick={() => {
            sessionStorage.setItem("editor-config", JSON.stringify(withCurrentTemplateSnapshot(config)));
            sessionStorage.setItem("pixel", pixel.pixel_id);
          }}>Guardar configuración</button>
          <button type="button" onClick={() => setPixel(pixels[0])}>Píxel Principal</button>
          <button type="button" onClick={() => setPixel(pixels[1])}>Píxel Alternativo</button>
          <button type="button" onClick={() => setPixel(landingPixelOption({
            pixel_id: "12345001", meta_currency: "PYG", purchase_capi_min_amount_enabled: true, purchase_capi_min_amount: 2200,
          }))}>Cambiar moneda del píxel principal</button>
          <LandingPixelSwitches config={config} selectedPixel={pixel} onChange={() => {}}
            onMatrixChange={enabled ? metaMatrix => setConfig({ ...config, metaMatrix }) : undefined} />
          <output data-testid="saved">{JSON.stringify(published.tracking.metaMatrix ?? {})}</output>
        </>;
      }
      createRoot(document.querySelector("main")).render(<Fixture />);
    `},
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => route.request().isNavigationRequest()
    ? route.fulfill({ contentType: "text/html", body: "<!doctype html><main></main>" })
    : route.abort());
  const mount = async path => {
    await page.goto("https://fixture.invalid" + path);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
  };
  await mount("/pilot");
  const advanced = page.getByRole("button", { name: "Configuración avanzada de Purchase" });
  const dialog = page.getByRole("dialog");
  const saved = async () => JSON.parse(await page.getByTestId("saved").textContent());
  await advanced.click();
  assert.equal(await dialog.getByText("Píxel 12345001 · Principal").isVisible(), true);
  const customize = dialog.getByRole("switch", { name: "Personalizar Purchase para esta landing" });
  await customize.click();
  assert.equal(await dialog.getByRole("switch", { name: "First Purchase" }).isDisabled(), true);
  await dialog.getByRole("switch", { name: "Filtrar Purchase por monto mínimo" }).click();
  await dialog.getByRole("textbox", { name: "Monto mínimo ARS" }).fill("mal");
  await dialog.getByRole("button", { name: "Aplicar a la landing" }).click();
  assert.match(await dialog.getByRole("alert").textContent(), /monto válido/);
  await dialog.getByRole("textbox", { name: "Monto mínimo ARS" }).fill("1500,50");
  await dialog.getByRole("button", { name: "Aplicar a la landing" }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal((await saved()).purchaseOptions.purchase_capi_min_amount, 1500.5);
  assert.equal((await saved()).purchaseOptions.repeat_purchase_capi_calendar_timezone, "America/Argentina/Buenos_Aires");

  await page.getByRole("button", { name: "Píxel Alternativo" }).click();
  assert.equal((await saved()).purchaseOptions, undefined);
  await advanced.click();
  assert.equal(await dialog.getByText("Píxel 12345002 · Alternativo").isVisible(), true);
  assert.equal(await customize.isChecked(), false);
  await dialog.getByRole("button", { name: "Aplicar a la landing" }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal((await saved()).purchaseOptions, undefined);

  await page.getByRole("button", { name: "Guardar configuración" }).click();
  await mount("/pilot");
  assert.equal((await saved()).purchaseOptions, undefined);
  await page.getByRole("button", { name: "Píxel Principal", exact: true }).click();
  assert.equal((await saved()).purchaseOptions?.purchase_capi_min_amount, 1500.5);

  await page.getByRole("button", { name: "Cambiar moneda del píxel principal" }).click();
  await advanced.click();
  assert.equal(await customize.isChecked(), true);
  assert.equal(await dialog.getByText(/El píxel cambió de moneda/).isVisible(), true);
  assert.equal(await dialog.getByRole("textbox", { name: "Monto mínimo PYG" }).inputValue(), "2200");
  assert.equal(await dialog.getByRole("switch", { name: "First Purchase" }).isDisabled(), true);
  await dialog.getByRole("button", { name: "Aplicar a la landing" }).click();
  await dialog.waitFor({ state: "hidden" });
  const updated = (await saved()).purchaseOptions;
  assert.equal(updated.currency, "PYG");
  assert.equal(updated.purchase_capi_min_amount, 2200);
  assert.equal(updated.repeat_purchase_capi_calendar_timezone, "America/Argentina/Buenos_Aires");

  await advanced.click();
  await customize.click();
  await dialog.getByRole("button", { name: "Aplicar a la landing" }).click();
  assert.equal((await saved()).purchaseOptions, undefined);
  await mount("/other");
  assert.equal(await advanced.count(), 0);
  assert.deepEqual(errors, []);
});
