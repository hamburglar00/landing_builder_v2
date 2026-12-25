// Desde frontend. Solo fixtures en memoria, sin sesiones ni escrituras remotas.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const geo = await readFile("public/argentina-provinces.json","utf8");
const nexo = process.argv.includes("--nexo");
const root = path.resolve(nexo ? "../../NexoBet" : ".");
const components = nexo ? "./src/vendor/builder-workspace/components" : "./components";
const bundle = await build({
  absWorkingDir: root, bundle: true, write: false, outfile:"fixture.js", platform: "browser", format: "iife", jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
  stdin: { resolveDir: root, loader: "tsx", contents: `
    import React from "react";
    import { createRoot } from "react-dom/client";
    import StatsPanel from "${components}/conversiones/StatsPanel";
    const day = new Date(2026, 6, 13, 13);
    const time = day.getTime()/1000;
    const rows = ["A", "B"].map((id, index) => ({
      id, landing_id: id, landing_name: "Landing " + id, external_id: id, user_id: "tenant", atrio_id: "advisor", created_at: day.toISOString(), phone: "",
      utm_campaign: "Campaña " + id, source_platform: "landing", promo_code: "code"+id, contact_event_id: "contact"+id, contact_event_time: time,
      contact_payload_raw: JSON.stringify({ cta_destination: "atrio" }), purchase_event_id: "purchase"+id, purchase_event_time: time+3,
      purchase_type: "first", valor: (index+1)*1000, registration_event_id: id, registration_event_time: time+1
    }));
    let expenses = [{ id:"first", revision:1, landing_id:"B", day:"2026-07-13", campaign:"Campaña B", amount:100, currency:"ARS",
      exchange_rate:1, advertiser:"Leo",notes:"" },
      { id:"prior", revision:1, landing_id:"B", day:"2026-07-12", campaign:"Campaña B", amount:85, currency:"ARS",
        exchange_rate:1, advertiser:"Leo",notes:"" }];
    const source = { scope:"tenant", async load(){ return { landings:[{id:"A",name:"Landing A"},{id:"B",name:"Landing B"}], rows:expenses } },
      async change(_, change){
        if(change.action==="update") expenses = expenses.map(row => row.id === change.id ? {...change.input,id:change.id,revision:row.revision+1} : row);
        if(change.action==="delete") expenses = expenses.filter(row => row.id !== change.id);
        if(change.action==="insert") expenses = [{...change.input,id:"new",revision:1},...expenses];
      }
    };
    createRoot(document.getElementById("app")).render(<StatsPanel spendSource={source} spendFilters={{ campaigns:[],unsupported:false }}
      conversions={rows} allConversions={rows} funnelContacts={[]} journeyStarts={[]} premiumThreshold={1}
      currency="ARS" showAssistant={false} sourcePlatformFilter="landing" channel="atrio" canViewAtrio
      dateRange={{start:new Date(2026,6,13),end:new Date(2026,6,13,23,59)}} />);
  ` }, plugins: [{ name:"isolated", setup(b) {
    b.onResolve({ filter:/^@\/lib\/(supabaseClient|nexobet\/builder-workspace-client)$/ },args=>({path:args.path,namespace:"fixture"}));
    b.onLoad({filter:/.*/,namespace:"fixture"},()=>({loader:"js",contents:"export const supabase={}"}));
  }}],
});
const css=(await require("postcss")([require("@tailwindcss/postcss")()]).process(await readFile("app/globals.css","utf8"),{from:path.resolve("app/globals.css")})).css;
const app = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style><body><div id="app" class="nx-builder-adapter"></div><script src="/app.js"></script>';
const browser = await chromium.launch({headless:true});
try {
  for (const width of [1280,390]) {
    const page = await browser.newPage({viewport:{width,height:850}});
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on("pageerror",error=>{ console.error(error.stack); errors.push(error.message); });
    await page.route("**/*",route=>{
      const url=new URL(route.request().url());
      assert.equal(url.origin,"https://test.invalid");
      return route.fulfill(url.pathname.endsWith(".js")?{contentType:"application/javascript",body:bundle.outputFiles.find(file=>file.path.endsWith(".js")).text}
        :url.pathname.endsWith(".json")?{contentType:"application/json",body:geo}:{contentType:"text/html",body:app});
    });
    await page.goto("https://test.invalid/");
    await page.waitForFunction(()=>!!document.querySelector("summary"),null,{ timeout: 5000 }).catch(async error=>{
      console.error((await page.locator("body").innerText()).slice(0,1000));throw error;
    });
    const btn = name => page.getByRole("button",{name,exact:true});
    const expand = () => page.getByText(/Registrar y revisar inversión/).click();
    const table = name => page.locator("tr").filter({has:page.getByText(name,{exact:true})}).first();
    const value = label => page.getByText(label).locator("strong").innerText();
    const firstCost = () => value(/^Costo por jugador con primera carga/);
    assert.equal(await value(/^Período anterior · 12\/07\/2026/), "ARS 85");
    assert.equal(await firstCost(), "ARS 50");
    await expand();
    assert.deepEqual(await table("Leo").locator("td").allInnerTexts(), ["Leo", "ARS 100", "ARS 85"]);
    await page.getByText(/días sin inversión/).waitFor();
    await page.locator("#spend-currency").click();
    await page.getByRole("option",{name:"USD"}).click();
    await page.getByLabel("Importe gastado (USD)").fill("0,5");
    await page.getByLabel(/Cotización del día/).fill("1000");
    await page.getByLabel("Campaña (opcional)").fill("Campaña A");
    await page.getByLabel("Publicista (opcional)").fill("Ada");
    await btn("Registrar inversión").click();
    await page.getByText("Inversión guardada.").waitFor();
    assert.match(await table("Campaña A").innerText(),/2\.00x/);
    assert.match(await table("Landing B").innerText(),/20\.00x/);
    await expand();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1));
    await btn("Editar").first().click();
    await page.getByLabel("Importe gastado (USD)").fill("0,25");
    await btn("Guardar cambios").click();
    await page.getByText("Inversión guardada.").waitFor();
    assert.match(await table("Landing A").innerText(),/4\.00x/);
    await expand();
    await btn("Eliminar").first().click();
    await btn("Sí, eliminar").click();
    await page.getByText("Inversión eliminada.").waitFor();
    assert.ok(!(await table("Campaña A").innerText()).includes("x"));
    await expand();
    await btn("Eliminar").first().click();
    await btn("Sí, eliminar").click();
    await page.getByText(/Registrar y revisar inversión · 0 filas/).waitFor();
    assert.equal(await firstCost(), "—");
    await expand();
    await page.getByLabel("Importe gastado (ARS)").fill("0");
    await btn("Registrar inversión").click();
    await page.getByText(/Registrar y revisar inversión · 1 fila/).waitFor();
    assert.equal(await firstCost(), "—");
    await page.getByText(/Faltan días por registrar/).waitFor();
    await expand();
    await page.locator("#spend-landing").click();
    await page.getByRole("option",{name:"Landing B",exact:true}).click();
    await page.getByLabel("Importe gastado (ARS)").fill("0");
    await btn("Registrar inversión").click();
    await page.getByText(/Registrar y revisar inversión · 2 filas/).waitFor();
    assert.equal(await firstCost(), "ARS 0");
    assert.equal(await value(/^Costo por recuperado/), "—");
    await expand();
    assert.equal(await page.getByText(/días sin inversión/).count(), 0);
    assert.deepEqual(errors, []);
    await page.close();
    console.log(nexo ? "NexoBet" : "Builder", width, "ok");
  }
} finally { await browser.close(); }
