// Run from frontend. Exercises the table cells and their real modal without a Meta or Supabase session.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";
import postcss from "postcss";
import tailwindcss from "@tailwindcss/postcss";
import { chromium, webkit } from "playwright";

const cssPath = path.resolve("app/globals.css");
const css = await postcss([tailwindcss()]).process(await readFile(cssPath, "utf8"), { from: cssPath });
const bundle = await build({
  stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
    import { createRoot } from "react-dom/client";
    import { ConversionCapiCell } from "./components/conversiones/ConversionCapiCell";
    import { getCapiColumn } from "./components/conversiones/conversionCapiColumns";
    import { conversionRowColor } from "./components/conversiones/conversionPageShared";
    const root = createRoot(document.getElementById("root"));
    const columns = ["view_content_payload_raw", "initiate_checkout_status_capi", "initiate_checkout_payload_raw"];
    window.paint = (rows) => root.render(<table><tbody>{rows.map(row =>
      <tr key={row.id} data-id={row.id} className={conversionRowColor(row)}>
        {columns.map(key => <ConversionCapiCell key={key} row={row} column={getCapiColumn(key)} />)}
      </tr>)}</tbody></table>);
  ` },
  bundle: true, write: false, jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' },
});
const visit = { event_name: "ViewContent", event_id: "v1", event_time: 100, source_milestone: "landing_view",
  delivery_status: "sent", http_status: 200, events_received: 1, response_payload: { events_received: 1 } };
const checkout = { ...visit, event_name: "InitiateCheckout", event_id: "ic2", event_time: 200,
  source_milestone: "username_requested", delivery_status: "failed", http_status: 400, events_received: null,
  response_payload: { error: { code: 100 } } };
const original = { id: "journey", internal_events_version: 1, capi_traces: [visit] };
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    for (const width of [390, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 880 } });
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>');
      await page.addStyleTag({ content: css.css });
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      await page.evaluate(row => window.paint([row]), original);
      const row = page.locator('tr[data-id="journey"]');
      await row.getByRole("button", { name: "Ver detalle CAPI de ViewContent" }).waitFor();
      const firstColor = await row.evaluate(el => getComputedStyle(el).backgroundColor);
      await page.evaluate(row => window.paint([row]), { ...original, capi_traces: [visit, checkout] });
      await row.getByRole("button", { name: "Ver detalle CAPI de InitiateCheckout" }).click();
      const dialog = page.getByRole("dialog", { name: "Detalle CAPI de InitiateCheckout" });
      await dialog.waitFor();
      assert.equal(await dialog.getByText("400", { exact: true }).count(), 1);
      assert.match(await dialog.textContent(), /"code": 100/);
      assert.equal(await page.locator("tbody tr").count(), 1);
      const nextColor = await row.evaluate(el => getComputedStyle(el).backgroundColor);
      assert.notEqual(firstColor, nextColor);
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.deepEqual(errors, []);
      await page.close();
      console.log(`${engine.name()} ${width}px: cambio de etapa, misma fila, recibo y cierre del detalle OK`);
    }
  } finally {
    await browser.close();
  }
}
