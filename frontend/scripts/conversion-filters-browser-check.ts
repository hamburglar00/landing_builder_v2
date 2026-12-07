import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import postcss from "postcss";
import tailwindcss from "@tailwindcss/postcss";

// Exercise the real modal, filter state and matching in an isolated browser fixture.
// No application session or database access is needed.
async function main() {
  const root = process.cwd();
  const bundle = await build({
    absWorkingDir: root,
    tsconfig: path.join(root, "tsconfig.json"),
    jsx: "automatic",
    stdin: {
      resolveDir: root,
      loader: "tsx",
      contents: `
        import { createRoot } from "react-dom/client";
        import { useState } from "react";
        import ConversionFiltersModal from "./components/conversiones/ConversionFiltersModal";
        import { useConversionStatsFilters } from "./components/conversiones/useConversionStatsFilters";
        import { conversionAttributionOptions, matchesConversionAttributionFilters } from "./components/conversiones/attributionFilters";
        import { GerenciasAssignmentSummary } from "./components/landing/GerenciasAssignmentSummary";
        import { selectedConversionEvent } from "./components/conversiones/conversionCapiColumns";
        const eventFields = [
          { estado: "contact", internal_events_version: 1, contact_event_id: "contact-1" },
          { estado: "lead" },
          { estado: "purchase", internal_events_version: 1, purchase_event_id: "purchase-1" },
          { estado: "purchase" },
          { estado: "lead", capi_traces: [{event_name:"InitiateCheckout", delivery_status:"sent", event_time:20}] },
        ];
        const rows = [
          { id: 1, from_meta_ads: true, facebook: "Cuenta A", campana: "Octubre", utm_campaign: "Anterior", conjunto: "Grupo 1", anuncio: "Video" },
          { id: 2, from_meta_ads: true, facebook: "Cuenta B", utm_campaign: "Octubre", conjunto: "Grupo 2", anuncio: "Video" },
          { id: 3, from_meta_ads: true, facebook: "Cuenta B", campana: "Octubre", conjunto: "Grupo 1", anuncio: "Imagen" },
          { id: 4, from_meta_ads: true, facebook: "Cuenta A", campana: "Otra", conjunto: "Grupo 1", anuncio: "Video" },
          { id: 5, from_meta_ads: false },
        ].map((row, index) => ({ ...row, ...eventFields[index] }));
        const attributionOptions = conversionAttributionOptions(rows);
        function Fixture() {
          const f = useConversionStatsFilters();
          const [manager, setManager] = useState("__all__");
          const [table, setTable] = useState(false);
          const [event, setEvent] = useState("__all__");
          const [draftEvent, setDraftEvent] = useState("__all__");
          return <>
            <GerenciasAssignmentSummary selectionMode="weighted_quota" gerencias={[
              {id: 101, gerencia_id: 82, nombre: "Conectada"},
              {id: 102, gerencia_id: 93, nombre: "Desconectada"},
            ]} assignments={[101, 102].map(gerencia_id => ({ gerencia_id, phoneKind: "mkt", phoneMode: "random",
              weight: 4, intervalStartHour: 8, intervalEndHour: 15 }))} />
            <button id="tab" onClick={() => setTable(value => !value)}>{table ? "Estadísticas" : "Tabla"}</button>
            <button id="open" onClick={() => { setDraftEvent(event); f.openStatsFilterModal(); }}>Aplicar filtros</button>
            <button id="clear" onClick={f.clearAllStatsFilters}>Limpiar filtros</button>
            <output id="results">{JSON.stringify({
              ids: rows.filter(row => (!table || event === "__all__" || selectedConversionEvent(row) === event) && (f.statsFromMetaAdsFilter === "__all__" || row.from_meta_ads === (f.statsFromMetaAdsFilter === "true")) && matchesConversionAttributionFilters(row, f.statsCampaignFilter, f.statsAdSetFilter, f.statsAdFilter, f.statsFacebookFilter)).map(row => row.id),
              count: f.statsFiltersCount, applied: f.hasStatsFiltersApplied,
            })}</output>
            {f.statsFilterModalOpen && <ConversionFiltersModal title="Filtros" currentMetaEvent={table ? {value: draftEvent, onChange: setDraftEvent} : undefined} manager={{
              value: manager, onChange: setManager,
              options: [{value:"76",label:"Pepito"}, {value:"98",label:"Ana"}],
            }} draft={{
              landing: f.draftLandingFilter, pixel: f.draftPixelFilter, gerencia: f.draftGerenciaFilter,
              phone: f.draftTelefonoFilter, fromMetaAds: f.draftFromMetaAdsFilter,
              sourcePlatform: f.draftSourcePlatformFilter, sex: f.draftSexoFilter,
              facebook: f.draftFacebookFilter,
              campaigns: f.draftCampaignFilter, adSets: f.draftAdSetFilter, ads: f.draftAdFilter,
            }} options={{
              landings: [], pixels: [], gerencias: [{value:"101",label:"Gerencia A"},{value:"102",label:"Gerencia B"}]
                .filter(option => manager === "__all__" || option.value === (manager === "76" ? "101" : "102")),
              phones: [], sourcePlatforms: [], sexes: [], ...attributionOptions,
            }} onChange={{
              landing: f.setDraftLandingFilter, pixel: f.setDraftPixelFilter, gerencia: f.setDraftGerenciaFilter,
              phone: f.setDraftTelefonoFilter, fromMetaAds: f.setDraftFromMetaAdsFilter,
              sourcePlatform: f.setDraftSourcePlatformFilter, sex: f.setDraftSexoFilter,
              facebook: f.setDraftFacebookFilter,
              campaigns: f.setDraftCampaignFilter, adSets: f.setDraftAdSetFilter, ads: f.setDraftAdFilter,
            }} onClose={() => f.setStatsFilterModalOpen(false)} onApply={() => { if (table) setEvent(draftEvent); f.applyStatsFilters(); }} />}
          </>;
        }
        createRoot(document.getElementById("root")).render(<Fixture />);
      `,
    },
    bundle: true, write: false, platform: "browser", format: "iife",
    plugins: [{ name: "redirection-connections", setup(build) {
      build.onResolve({ filter: /^@\/lib\/supabaseClient$/ }, () => ({ path: "phones", namespace: "fixture" }));
      build.onLoad({ filter: /^phones$/, namespace: "fixture" }, () => ({ contents: `
        export const supabase = { from(table) {
          if (table !== "gerencia_phones") throw new Error("Unexpected query");
          return this;
        }, select(column) {
          if (column !== "gerencia_id, kind") throw new Error("Unexpected column");
          return this;
        }, in(column, ids) {
          if (column !== "gerencia_id" || String(ids) !== "101,102") throw new Error("Unexpected scope");
          return this;
        }, eq(column, value) {
          if (column === "status" && value === "active") return this;
          if (column === "assignment_role" && value === "acquisition") return this;
          throw new Error("Only active acquisition numbers qualify");
        }, neq(column, value) {
          if (column !== "phone" || value !== "") throw new Error("Empty numbers must stay out");
          return this;
        }, or(condition) {
          if (condition !== "source_available.is.null,source_available.eq.true") throw new Error("Disconnected numbers must stay out");
          return this;
        }, order(column, options) {
          if (column !== "id" || !options.ascending) throw new Error("Pagination needs a stable order");
          return this;
        }, range(from, to) {
          if (to - from !== 499) throw new Error("Unexpected page size");
          return { async abortSignal() {
            return { data: from === 0
              ? Array.from({ length: 500 }, () => ({ gerencia_id: 102, kind: "carga" }))
              : [{ gerencia_id: 101, kind: "mkt" }] };
          }};
        }};
      ` }));
    } }],
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const cssPath = path.join(root, "app/globals.css");
  const css = await postcss([tailwindcss()]).process(await readFile(cssPath, "utf8"), { from: cssPath });
  const html = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css.css}</style><div id="root"></div><script>${bundle.outputFiles[0].text.replaceAll("</script", "<\\/script")}</script>`;
  const { chromium } = await import(pathToFileURL(path.resolve(root, "../scripts/phase0/browser-runtime.mjs")).href);
  const browser = await chromium();
  const errors: string[] = [];
  browser.on("Runtime.exceptionThrown", (event: { exceptionDetails: { text: string; exception?: { description?: string } } }) => {
    errors.push(event.exceptionDetails.exception?.description || event.exceptionDetails.text);
  });
  await browser.send("Runtime.enable");
  await browser.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  browser.on("Fetch.requestPaused", (event: { requestId: string; resourceType: string }) => {
    void browser.send("Fetch.fulfillRequest", {
      requestId: event.requestId, responseCode: 200,
      responseHeaders: [{ name: "Content-Type", value: "text/html" }],
      body: Buffer.from(event.resourceType === "Document" ? html : "").toString("base64"),
    });
  });
  const evaluate = async (expression: string) => {
    const response = await browser.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (response.exceptionDetails) {
      throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
    }
    return response.result.value;
  };
  const pause = () => new Promise((resolve) => setTimeout(resolve, 40));
  const click = async (selector: string) => {
    const point = await evaluate(`(() => {
      const element = document.querySelector(${JSON.stringify(selector)});
      if (!element) throw new Error("Missing element: " + ${JSON.stringify(selector)});
      element.scrollIntoView({ block: "center" });
      const rect = element.getBoundingClientRect();
      const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
      if (!element.contains(document.elementFromPoint(x, y))) throw new Error("Element is obscured: " + ${JSON.stringify(selector)});
      return { x, y };
    })()`);
    await browser.send("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", clickCount: 1 });
    await browser.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", clickCount: 1 });
    await pause();
  };
  const select = async (id: string, label: string) => {
    await click(`#${id}`);
    await evaluate(`(() => {
      const field = document.getElementById(${JSON.stringify(id)}).parentElement;
      const options = [...field.querySelectorAll("button[aria-pressed]")];
      const option = options.find(element => element.textContent.trim() === ${JSON.stringify(label)});
      if (!option) throw new Error("Missing option");
      option.id = "fixture-option";
    })()`);
    await click("#fixture-option");
    await click(`#${id}`);
  };
  const result = () => evaluate('JSON.parse(document.getElementById("results").textContent)');
  const selectSingle = async (id: string, label: string) => {
    await click("#" + id);
    await evaluate(`(() => {
      const option = [...document.querySelectorAll('[role="option"]')].find(element => element.textContent.trim() === ${JSON.stringify(label)});
      if (!option) throw new Error("Missing Meta origin option");
      option.id = "fixture-meta-origin";
    })()`);
    await click("#fixture-meta-origin");
  };
  const selectMetaOrigin = (label: string) => selectSingle("conversion-filter-meta-origin", label);
  const visibleAdFilters = () => evaluate(`['facebook','campaign','ad-set','ad'].filter(key => document.getElementById('conversion-filter-' + key))`);
  try {
    for (const [width, height] of [[1365, 900], [390, 844], [844, 390]]) {
      await browser.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 900 });
      await browser.send("Page.navigate", { url: `https://conversion-filters.test/${width}` });
      for (let attempt = 0; attempt < 100; attempt++) {
        if (await evaluate('!!document.getElementById("open")')) break;
        assert.deepEqual(errors, []);
        await pause();
      }
      assert.deepEqual(await result(), { ids: [1, 2, 3, 4, 5], count: 0, applied: false });
      for (let attempt = 0; attempt < 25 && !await evaluate("!!document.querySelector('[aria-label=\"Número publicitario conectado para el tipo asignado\"]')"); attempt++) await pause();
      const summary: { text: string; status: string }[] = await evaluate(`Array.from(document.querySelectorAll('section li')).map(row => ({
        text: row.textContent, status: row.querySelector('[role="img"]').getAttribute('aria-label'),
      }))`);
      assert.equal(summary.length, 2);
      assert.match(summary[0].text, /Conectada.*ID 82.*Aleatorio.*Mkt.*08:00-15:00.*Cuota 4/);
      assert.deepEqual(summary.map(row => row.status), ["Número publicitario conectado para el tipo asignado", "Sin números publicitarios conectados para el tipo asignado"]);
      await click("#open");
      assert.deepEqual(await visibleAdFilters(), []);
      await selectSingle("conversion-filter-manager", "Pepito");
      await click("#conversion-filter-gerencia");
      assert.equal(await evaluate(`[...document.querySelectorAll('button[aria-pressed]')].some(button => button.textContent === "Gerencia B")`), false);
      await click("#conversion-filter-gerencia");
      await selectSingle("conversion-filter-manager", "Todos los gerentes");
      await click("#conversion-filter-gerencia");
      assert.equal(await evaluate(`[...document.querySelectorAll('button[aria-pressed]')].some(button => button.textContent === "Gerencia B")`), true);
      await click("#conversion-filter-gerencia");
      await selectMetaOrigin("Si");
      assert.deepEqual(await visibleAdFilters(), ["facebook", "campaign", "ad-set", "ad"]);
      assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('label[for^="conversion-filter-"]')).map(label => label.htmlFor).slice(-5)`), ["conversion-filter-facebook", "conversion-filter-campaign", "conversion-filter-ad-set", "conversion-filter-ad", "conversion-filter-sex"]);
      await select("conversion-filter-facebook", "Cuenta A");
      await select("conversion-filter-campaign", "Octubre");
      await select("conversion-filter-ad-set", "Grupo 1");
      await select("conversion-filter-ad", "Video");
      assert.equal((await result()).count, 0, "Draft edits must wait for Guardar");
      await click("footer .ui-button-primary");
      assert.deepEqual(await result(), { ids: [1], count: 5, applied: true });
      await click("#open");
      assert.match(await evaluate('document.getElementById("conversion-filter-ad-set").textContent'), /Grupo 1/);
      assert.match(await evaluate('document.getElementById("conversion-filter-ad").textContent'), /Video/);
      await select("conversion-filter-ad", "Imagen");
      await selectMetaOrigin("No");
      assert.deepEqual(await visibleAdFilters(), []);
      await click("footer .ui-button-secondary");
      assert.deepEqual(await result(), { ids: [1], count: 5, applied: true }, "Closing discards draft edits, including hidden ad filters");
      await click("#open");
      assert.match(await evaluate('document.getElementById("conversion-filter-ad").textContent'), /Video/);
      assert.match(await evaluate('document.getElementById("conversion-filter-facebook").textContent'), /Cuenta A/);
      await selectMetaOrigin("No");
      await click("footer .ui-button-primary");
      assert.deepEqual(await result(), { ids: [5], count: 1, applied: true }, "No must remove every hidden ad filter");
      await click("#open");
      assert.deepEqual(await visibleAdFilters(), []);
      await selectMetaOrigin("Si");
      assert.match(await evaluate('document.getElementById("conversion-filter-facebook").textContent'), /Todos/);
      assert.match(await evaluate('document.getElementById("conversion-filter-campaign").textContent'), /Todas/);
      await select("conversion-filter-facebook", "Cuenta B");
      await click("footer .ui-button-primary");
      assert.deepEqual(await result(), { ids: [2, 3], count: 2, applied: true }, "Facebook independently filters conversion rows");
      await click("#open");
      await selectMetaOrigin("Todos");
      assert.deepEqual(await visibleAdFilters(), []);
      await click("footer .ui-button-primary");
      assert.deepEqual(await result(), { ids: [1, 2, 3, 4, 5], count: 0, applied: false }, "Todos must remove hidden ad filters");
      await click("#open");
      await selectMetaOrigin("Si");
      await select("conversion-filter-facebook", "Cuenta A");
      await click("footer .ui-button-primary");
      await click("#clear");
      assert.deepEqual(await result(), { ids: [1, 2, 3, 4, 5], count: 0, applied: false });
      await click("#open");
      assert.deepEqual(await visibleAdFilters(), []);
      await selectMetaOrigin("Si");
      await select("conversion-filter-campaign", "Anterior");
      await click("footer .ui-button-primary");
      assert.deepEqual(await result(), { ids: [1], count: 2, applied: true }, "Legacy campaign remains selectable alongside campana");
      await click("#clear");
      await click("#open");
      assert.equal(await evaluate('!!document.getElementById("conversion-filter-current-meta-event")'), false);
      await click("footer .ui-button-secondary");
      await click("#tab");
      await click("#open");
      await selectSingle("conversion-filter-current-meta-event", "Purchase");
      assert.deepEqual((await result()).ids, [1, 2, 3, 4, 5], "Changing the draft leaves the table intact");
      await click("footer .ui-button-primary");
      assert.deepEqual((await result()).ids, [3, 4]);
      await click("#tab");
      assert.deepEqual((await result()).ids, [1, 2, 3, 4, 5], "Current Meta event never limits statistics");
      await click("#tab");
      assert.deepEqual((await result()).ids, [3, 4], "Returning to Table restores its independent filter");
      await click("#open");
      await selectSingle("conversion-filter-current-meta-event", "Contact");
      await click("footer .ui-button-primary");
      assert.deepEqual((await result()).ids, [1], "Contact matches the stored event ID");
      await click("#open");
      await selectSingle("conversion-filter-current-meta-event", "InitiateCheckout");
      await click("footer .ui-button-primary");
      assert.deepEqual((await result()).ids, [5], "A supported CAPI trace determines the current event");
      console.log(`PASS ${width}x${height}: conditional ad filters, Facebook, order, draft, apply, reopen, cancel, No/Todos cleanup, clear, legacy campaign, current Meta event, redirection status`);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
