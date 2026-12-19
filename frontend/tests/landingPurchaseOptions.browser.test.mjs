import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { build } from "esbuild";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../", import.meta.url));

async function editor(t) {
  const bundle = await build({
    absWorkingDir: root, bundle: true, write: false, tsconfig: "tsconfig.json",
    define: {
      "process.env.NODE_ENV": '"production"',
      "process.env.NEXT_PUBLIC_TEMPLATE9_PLAYER_PASSWORD_ENABLED": 'undefined',
    },
    stdin: { resolveDir: root, loader: "tsx", contents: `
      import { useState } from "react";
      import { createRoot } from "react-dom/client";
      import { LandingPixelSwitches } from "./components/landing/LandingPixelSwitches";
      import { landingPixelOption } from "./lib/landing/landingPixelOptions";
      import { DEFAULT_CONFIG } from "./lib/landing/mocks";
      import { buildLandingConfig } from "./lib/landing/buildLandingConfig";
      import { withCurrentTemplateSnapshot } from "./lib/landing/templateVariants";
      const enabled = location.pathname !== "/other";
      const template = new URLSearchParams(location.search).get("template") || "template9";
      const configKey = "editor-config-" + template;
      const pixels = [
        landingPixelOption({ pixel_id: "12345001", comment: "Principal", meta_currency: "ARS",
          repeat_purchase_capi_calendar_timezone: "America/Argentina/Buenos_Aires" }),
        landingPixelOption({ pixel_id: "12345002", comment: "Alternativo", meta_currency: "PYG" }),
      ];
      function Fixture() {
        const [pixel, setPixel] = useState(() => pixels.find(item => item.pixel_id === sessionStorage.getItem("pixel")) ?? pixels[0]);
        const [config, setConfig] = useState(() => JSON.parse(sessionStorage.getItem(configKey) ?? "null")
          ?? { ...DEFAULT_CONFIG, template, ctaMetaEvent: "CompleteRegistration", sendViewContentPixel: false, sendContactPixel: true });
        const published = buildLandingConfig({
          id: "fixture", name: "purchase-test", comment: "", postUrl: "", landingTag: "test", pixelId: pixel.pixel_id, config,
        });
        return <>
          <button type="button" onClick={() => {
            sessionStorage.setItem(configKey, JSON.stringify(withCurrentTemplateSnapshot(config)));
            sessionStorage.setItem("pixel", pixel.pixel_id);
          }}>Guardar configuración</button>
          <button type="button" onClick={() => setPixel(pixels[0])}>Píxel Principal</button>
          <button type="button" onClick={() => setPixel(pixels[1])}>Píxel Alternativo</button>
          <button type="button" onClick={() => setPixel(landingPixelOption({
            pixel_id: "12345001", meta_currency: "PYG", purchase_capi_min_amount_enabled: true, purchase_capi_min_amount: 2200,
          }))}>Cambiar moneda del píxel principal</button>
          <LandingPixelSwitches config={config} selectedPixel={pixel} onChange={(flag, checked) => setConfig({ ...config, [flag]: checked })}
            onMatrixChange={enabled ? metaMatrix => setConfig({ ...config, metaMatrix }) : undefined} />
          <output data-testid="saved">{JSON.stringify(published.tracking.metaMatrix ?? {})}</output>
          <output data-testid="cta">{published.tracking.ctaMetaEvent}</output>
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
    await page.getByTestId("saved").waitFor({ state: "attached" });
  };
  const advanced = page.getByRole("button", { name: "Configuración avanzada de Purchase" });
  const dialog = page.getByRole("dialog");
  const saved = async () => JSON.parse(await page.getByTestId("saved").textContent());
  return { page, errors, mount, advanced, dialog, saved };
}

test("the pilot editor scopes Purchase options to the selected landing pixel", async t => {
  const { page, errors, mount, advanced, dialog, saved } = await editor(t);
  await mount("/pilot");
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
  for (const template of ["template1", "template2", "template3", "template4", "template5", "template6", "template10"]) {
    await mount("/pilot?template=" + template);
    assert.equal(await advanced.count(), 0, template);
    assert.equal(await page.getByRole("switch", { name: "Enviar Contact por Pixel al tocar el CTA" }).isVisible(), true);
  }
  assert.deepEqual(errors, []);
});

test("Atrio pilot customizes Purchase without changing the landing's Meta milestones", async t => {
  const { page, errors, mount, advanced, dialog, saved } = await editor(t);
  const view = page.getByRole("switch", { name: "Enviar ViewContent por Pixel" });
  const cta = page.getByRole("switch", { name: "Enviar evento del CTA por Pixel" });
  const customize = dialog.getByRole("switch", { name: "Personalizar Purchase para esta landing" });
  const repeat = dialog.getByRole("switch", { name: "Repeat Purchase", exact: true });
  for (const template of ["template7", "template8", "template9"]) {
    await t.test(template, async () => {
      const path = "/pilot?template=" + template;
      const saveAndReload = async () => {
        await dialog.getByRole("button", { name: "Aplicar a la landing" }).click();
        await page.getByRole("button", { name: "Guardar configuración" }).click();
        await mount(path);
        assert.equal(await view.isChecked(), true);
        assert.equal(await cta.isChecked(), false);
        assert.equal(await page.getByTestId("cta").textContent(), "CompleteRegistration");
        assert.equal(await page.getByRole("combobox").count(), 0);
        assert.equal(await page.getByText("Hito y evento").count(), 0);
        return saved();
      };
      await mount(path);
      assert.deepEqual(await saved(), {});
      assert.equal(await view.isChecked(), false);
      assert.equal(await cta.isChecked(), true);
      await view.click();
      await cta.click();
      await advanced.click();
      assert.equal(await customize.isChecked(), false);
      await customize.click();
      await repeat.click();
      const firstOnly = await saveAndReload();
      assert.deepEqual(Object.keys(firstOnly), ["purchaseOptions"]);
      assert.equal(firstOnly.purchaseOptions.include_purchase_type_capi, true);
      assert.equal(firstOnly.purchaseOptions.send_first_purchase_capi, true);
      assert.equal(firstOnly.purchaseOptions.send_repeat_purchase_capi, false);

      await advanced.click();
      assert.equal(await customize.isChecked(), true);
      assert.equal(await repeat.isChecked(), false);
      await repeat.click();
      await dialog.getByRole("switch", { name: "Limitar envío de Repeat Purchase" }).click();
      const all = await saveAndReload();
      assert.equal(all.purchaseOptions.send_first_purchase_capi, true);
      assert.equal(all.purchaseOptions.send_repeat_purchase_capi, true);
      assert.equal(all.purchaseOptions.repeat_purchase_capi_window_days, null);
      assert.equal(all.purchaseOptions.repeat_purchase_capi_calendar_timezone, null);

      await advanced.click();
      await customize.click();
      assert.deepEqual(await saveAndReload(), {});
      await mount("/other?template=" + template);
      assert.equal(await advanced.count(), 0);
      assert.equal(await view.isVisible(), true);
      assert.equal(await cta.isVisible(), true);
    });
  }
  assert.deepEqual(errors, []);
});
