/* eslint-disable @typescript-eslint/no-explicit-any -- Isolated browser fixtures model external services without production access. */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { build } from "esbuild";
import { chromium, webkit, type Page } from "playwright";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { handleManagerDestinations, type DestinationBackend } from "../lib/atrio/managerDestinations.server";
import type { LandingGerenciaAssignment } from "../lib/gerencias/gerenciasDb";
import { templateChannel } from "../lib/landing/channels";
import { DEFAULT_CONFIG } from "../lib/landing/mocks";

async function expand(page: Page, title: string) {
  const button=page.getByRole("button",{name:title,exact:true});
  await button.waitFor();
  if(await button.getAttribute("aria-expanded")==="false")await button.click();
}

async function checkEditorScroll(page: Page, width: number) {
  const editor = page.getByRole("region", { name: "Edición de la landing" });
  const preview = page.getByRole("complementary", { name: "Vista previa y gerencias asignadas" });
  if (width < 1280) {
    for (const pane of [editor, preview]) {
      assert.equal(await pane.evaluate(element => getComputedStyle(element).overflowY), "visible");
      assert.equal(await pane.getAttribute("tabindex"), null);
    }
    return;
  }

  // Make both panes overflow even with the preview content stubbed out.
  for (const pane of [editor, preview]) {
    assert.equal(await pane.getAttribute("tabindex"), "0");
    await pane.evaluate(element => {
      const content = document.createElement("div");
      content.style.height = "150vh";
      element.append(content);
      element.scrollTop = 0;
    });
  }
  await editor.hover({ position: { x: 20, y: 320 } });
  await page.mouse.wheel(0, 240);
  await page.waitForFunction(() => document.querySelector('[aria-label="Edición de la landing"]')!.scrollTop > 0);
  assert.equal(await preview.evaluate(element => element.scrollTop), 0);
  const editorOffset = await editor.evaluate(element => element.scrollTop);
  await preview.hover({ position: { x: 20, y: 320 } });
  await page.mouse.wheel(0, 240);
  await page.waitForFunction(() => document.querySelector('[aria-label="Vista previa y gerencias asignadas"]')!.scrollTop > 0);
  assert.equal(await editor.evaluate(element => element.scrollTop), editorOffset);
  assert.equal(await page.evaluate(() => document.scrollingElement!.scrollHeight), 900, "the panel fits below the header without page scrolling");
}

// Render the actual client/admin editor pages. Only authentication, storage and
// external services are synthetic; destination requests use the real HTTP handler.
async function main() {
  const root = process.cwd();
  const outputDirectory=path.join("test-results/template8",process.env.EDITOR_TEST_BROWSER||"chromium");
  await mkdir(outputDirectory,{recursive:true});
  const require = createRequire(path.join(root, "package.json"));
  const id = (n: number) => `b0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const whatsappAgency = { id: 42, nombre: "Gerencia de WhatsApp", gerencia_id: null, workspace_currency: "ARS", source_type: "manual", user_id: id(2) };
  const clients = ["gera", "diana"].map((slug, i) => ({ id:id(i+10), atrio_id:id(i+20), user_id:id(2), workspace_currency:"ARS", slug, usage_count:0 }));
  const connections = [
    [1035, "rey_de_ases", 0], [1040, "ases_del_norte", 0],
    [1041, "ganamos_net", 0], [1042, "ganamos_net", 0], [1044, "ganamos_net", 1],
  ].map(([manager, provider, advisor], i) => ({ connection_id:id(i+100), advisor_id:clients[Number(advisor)].atrio_id, advisor_slug:clients[Number(advisor)].slug, advisor_name:null,
    manager_id:manager, agency_id:manager, agency_name:`Gerencia ${manager}`, target_provider:provider, manager_type:"mkt", active:true, verified_at:null, usage_count:0, chats_started:0, messages_received:0 }));
  const advisors = clients.map(client => ({id:client.atrio_id,slug:client.slug,name:client.slug,connections:connections.filter(connection=>connection.advisor_id===client.atrio_id)}));
  let landing: any, pools: Record<string, any> = {}, operations: any[] = [], actorMode = "dashboard", allowAtrio=true, allowTemplate10=false, template10Unavailable=false, verifyPreview=false;
  const reset = () => {
    landing = {id:id(1),userId:id(2),workspaceCurrency:"ARS",landingType:"internal",publishTarget:"constructor",externalDomain:"",name:"Nueva-landing-fixture",pixelId:"123456",landingTag:"EDITOR8",comment:"Isolated editor E2E",
      gerenciaSelectionMode:"weighted_random",gerenciaFairCriterion:"usage_count",atrioSelectionMode:"weighted_random",atrioFairCriterion:"usage_count",phoneMode:"random",phoneKind:"mkt",phoneIntervalStartHour:null,phoneIntervalEndHour:null,postUrl:"",config:{...DEFAULT_CONFIG}};
    pools={};operations=[];verifyPreview=false;
  };
  const backend: DestinationBackend = {
    authenticate:async token=>token==="fixture-token",
    landing:async(_,value)=>value===landing.id?{id:landing.id,user_id:id(2),workspace_currency:"ARS",config:landing.config}:null,
    clients:async()=>clients,workspaceClients:async(_,owner,workspace)=>owner===id(2)&&workspace==="ARS"?clients:[],
    assign:async()=>{operations.push({action:"assign"});},
    call:async(action,input:any)=>{
      operations.push({action,...input});
      if(action==="directory")return {advisors};
      if(action==="configuration")return pools[input.target_provider]??{configuration:null};
      if(action==="configure") {
        for(const destination of input.destinations)assert.ok(connections.some(connection=>connection.connection_id===destination.connection_id&&connection.target_provider===input.target_provider));
        pools[input.target_provider]={...input};return pools[input.target_provider];
      }
      throw Error("Unexpected fixture action");
    },
  };
  let javascript="", css="";
  const server=createServer(async(req,res)=>{
    try {
      const url=new URL(req.url||"/",`http://${req.headers.host}`);
      const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));const body=Buffer.concat(chunks).toString();
      let response:Response;
      if(url.pathname==="/api/atrio/manager-destinations")response=await handleManagerDestinations(new Request(url,{method:req.method,headers:req.headers as HeadersInit,body}),backend);
      else if(url.pathname==="/fixture/landing"&&req.method==="POST") {const data=JSON.parse(body);assert.equal(data.id,landing.id);landing={...landing,...data.payload};operations.push({action:"save",config:landing.config});response=Response.json({ok:true});}
      else if(url.pathname==="/fixture/landing")response=Response.json(landing);
      else if(url.pathname.startsWith("/api/landing-names/") && url.searchParams.get("scope")==="nexobet")response=Response.json({taken:false});
      else if(url.pathname==="/fixture/publish") {operations.push({action:"publish"});response=Response.json({ok:true});}
      else if(url.pathname==="/editor.js")response=new Response(javascript,{headers:{"Content-Type":"text/javascript"}});
      else if(url.pathname==="/editor.css")response=new Response(css,{headers:{"Content-Type":"text/css"}});
      else if(["/brand/atrio/icon.svg","/whatsapp-icon.png"].includes(url.pathname))response=new Response(await readFile(path.join(root,"public",url.pathname)),{headers:{"Content-Type":url.pathname.endsWith("svg")?"image/svg+xml":"image/png"}});
      else if(url.pathname.startsWith("/dashboard/")||url.pathname.startsWith("/admin/"))response=new Response(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/editor.css"></head><body><div class="flex flex-col xl:h-dvh xl:min-h-0"><header class="panel-topbar flex min-h-16" style="height:86px;flex-shrink:0"></header><main id="root" class="panel-main-content min-h-0 flex-1 px-3 py-5 sm:px-6 sm:py-8 lg:px-10 xl:flex xl:flex-col xl:overflow-y-auto"></main></div><script>window.fixture=${JSON.stringify({id:id(1),owner:id(2),actor:actorMode==="admin"?id(3):id(2),clients,mode:actorMode,allowAtrio,allowTemplate10,template10Unavailable,showPreview:verifyPreview||landing.config.template==="template10"})}</script><script src="/editor.js"></script></body></html>`,{headers:{"Content-Type":"text/html"}});
      else throw Error(`Unexpected local request: ${url.pathname}`);
      res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
    }catch(error){res.writeHead(500);res.end(String(error));}
  });
  await new Promise<void>(done=>server.listen(0,"127.0.0.1",done));
  const origin=`http://127.0.0.1:${(server.address() as {port:number}).port}`;
  let browser;
  try {
    const mocks:Record<string,string>={
      navigation:`const router={push(value){window.fixtureDestination=value},replace(value){window.fixtureDestination=value}};export const useRouter=()=>router;export const useParams=()=>({id:window.fixture.id});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);`,
      link:`import React from 'react';export default function Link({href,prefetch,...props}){return <a href={href} {...props}/>}`,
      supabase:`const query=table=>{let single=false;const q=new Proxy({},{get(_,key){if(key==='then')return resolve=>{const values={profiles:{id:window.fixture.owner,nombre:'editor-test',role:window.fixture.mode==='admin'?'admin':'client'},landings:{user_id:window.fixture.owner},settings:{id:1,url_base:location.origin,show_client_landing_preview:false},client_template_permissions:{template7_enabled:true,template8_enabled:true}};resolve({data:single?(values[table]??null):[],error:null})};return()=>{if(key==='single'||key==='maybeSingle')single=true;return q}}});return q};export const supabase={from:query,auth:{getUser:async()=>({data:{user:{id:window.fixture.actor}},error:null}),getSession:async()=>({data:{session:{access_token:'fixture-token'}},error:null})}};`,
      settings:`export const getSettings=async()=>({id:1,url_base:location.origin,show_client_landing_preview:window.fixture.showPreview});`,
      landings:`export const UNIQUE_VIOLATION_CODE='23505';export const fetchLandingById=async()=>fetch('/fixture/landing').then(r=>r.json());export const fetchAtrioTemplatePermission=async()=>window.fixture.allowAtrio!==false;export const fetchTemplate10Permission=async(owner)=>{if(window.fixture.template10Unavailable)throw Error('Fixture permission read failed');return owner===window.fixture.owner&&window.fixture.allowTemplate10};export async function updateLanding(id,payload){const response=await fetch('/fixture/landing',{method:'POST',body:JSON.stringify({id,payload})});if(!response.ok)throw Error('Fixture save failed')}export const deleteLanding=async()=>{window.fixtureDeleted=true};`,
      gerencias:`
        export const fetchGerencias=async()=>[${JSON.stringify(whatsappAgency)}];
        export const fetchGerenciasForAdmin=fetchGerencias;
        export const fetchGerenciaWorkGroups=async()=>[];
        export const fetchLandingGerencias=async()=>[];
        export const setLandingGerencias=async(id,assignments)=>{window.fixture.whatsappSave={id,assignments}};
        export const assertLandingGerenciasWorkspaceCompatible=async()=>{};
      `,
      atrio:`export const fetchAtrioClients=async()=>window.fixture.clients;export const fetchLandingAtrioAssignments=async()=>[];export const setLandingAtrioAssignments=async()=>{};`,
      publish:`export async function publishLandingChanges(){const response=await fetch('/fixture/publish',{method:'POST'});if(!response.ok)throw Error('Fixture publish failed');return {revalidated:true}}`,
      dialogs:`export const useAppConfirm=()=>async(options)=>{window.fixtureConfirmOptions=options;return window.fixtureConfirm!==false};export const useAppPrompt=()=>async()=>null;`,
    };
    mocks.supabase += `
      const fixturePhones = [
        { gerencia_id: 42, kind: 'mkt', phone: '5491112345678', status: 'active', assignment_role: 'acquisition' },
        { gerencia_id: 42, kind: 'mkt', phone: '5491112345679', status: 'active', assignment_role: 'follow_up' },
        { gerencia_id: 42, kind: 'mkt', phone: '5491112345680', status: 'active', assignment_role: 'acquisition' },
        { gerencia_id: 42, kind: 'mkt', phone: '5491112345681', status: 'active', assignment_role: 'acquisition' },
      ];
      supabase.from = (table) => {
        if (table !== 'gerencia_phones') return query(table);
        let data = fixturePhones;
        const phones = {
          select: () => phones, order: () => phones, or: () => phones, abortSignal: () => phones,
          in: (field, values) => { data = data.filter(row => values.includes(row[field])); return phones; },
          eq: (field, value) => { data = data.filter(row => row[field] === value); return phones; },
          neq: (field, value) => { data = data.filter(row => row[field] !== value); return phones; },
          range: (first, last) => { data = data.slice(first, last + 1); return phones; },
          then: (resolve) => resolve({ data, error: null }),
        };
        return phones;
      };
    `;
    const bundle=await build({absWorkingDir:root,tsconfig:path.join(root,"tsconfig.json"),stdin:{resolveDir:root,loader:"tsx",contents:`import React from 'react';import{createRoot}from'react-dom/client';import Client from './app/(panel)/dashboard/landing/[id]/editar/page';import Admin from './app/(panel)/admin/landings/[id]/editar/page';import{CurrencyScopeProvider}from './components/currency/CurrencyScope';import{ActionFeedbackProvider}from './components/ui/ActionNotice';const Page=window.fixture.mode==='admin'?Admin:Client;createRoot(document.getElementById('root')).render(<ActionFeedbackProvider><CurrencyScopeProvider><Page/></CurrencyScopeProvider></ActionFeedbackProvider>);`},bundle:true,write:false,outfile:path.join(root,"test-results/template8/editor.js"),platform:"browser",format:"iife",jsx:"automatic",define:{"process.env":"{}","process.env.NODE_ENV":'"production"',"process.env.NEXT_PUBLIC_SUPABASE_URL":JSON.stringify(origin),"process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY":'"synthetic-public"'},plugins:[{name:"isolated-editor",setup(b){
      b.onResolve({filter:/^@\/lib\/settingsDb$/},()=>({path:"settings",namespace:"fixture"}));
      b.onResolve({filter:/^(next\/navigation|next\/link|@\/lib\/supabaseClient|@\/lib\/landing\/landingsDb|@\/lib\/gerencias\/gerenciasDb|@\/lib\/atrio\/atrioDb|@\/lib\/landing\/publishLanding|@\/components\/ui\/AppConfirmDialog)$/},args=>({path:({"next/navigation":"navigation","next/link":"link","@/lib/supabaseClient":"supabase","@/lib/landing/landingsDb":"landings","@/lib/gerencias/gerenciasDb":"gerencias","@/lib/atrio/atrioDb":"atrio","@/lib/landing/publishLanding":"publish","@/components/ui/AppConfirmDialog":"dialogs"} as Record<string,string>)[args.path],namespace:"fixture"}));
      b.onResolve({filter:/^@\/components\/landing\/(LandingPreview|Template6AnalyticsSection)$/},args=>({path:args.path.split("/").at(-1)!,namespace:"empty-component"}));
      b.onLoad({filter:/.*/,namespace:"fixture"},args=>({contents:mocks[args.path],loader:"tsx",resolveDir:root}));
      b.onLoad({filter:/.*/,namespace:"empty-component"},args=>({contents:`export const ${args.path}=()=>null;`,loader:"tsx",resolveDir:root}));
    }}]});
    javascript=bundle.outputFiles[0].text;
    const cssPath=path.join(root,"app/globals.css");css=(await require("postcss")([require("@tailwindcss/postcss")()]).process(await readFile(cssPath,"utf8"),{from:cssPath})).css+"\n"+(bundle.outputFiles.find(file=>file.path.endsWith(".css"))?.text??"");
    browser=await (process.env.EDITOR_TEST_BROWSER==="webkit"?webkit:chromium).launch({headless:true});
    const results=[];
    for (const outcome of ["selected", "empty", "failed"] as const) {
      reset(); actorMode="dashboard"; verifyPreview=true;
      landing.config={...DEFAULT_CONFIG,template:outcome==="selected"?"template9":"template8",ctaDestination:"atrio"};
      if (outcome === "selected") {
        pools.rey_de_ases={
          landing_id:landing.id,target_provider:"rey_de_ases",mode:"fixed",criterion:"usage_count",
          destinations:[{connection_id:connections[0].connection_id,weight:1}],
        };
      }
      const context=await browser.newContext({viewport:{width:1280,height:900}});
      const page=await context.newPage();
      const requestPath="**/api/atrio/manager-destinations";
      let releaseRequest!: () => void;
      const pendingResponse=new Promise<void>(resolve=>{releaseRequest=resolve;});
      await context.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
      await page.route(requestPath,async route=>{
        await pendingResponse;
        if (outcome === "failed") return route.fulfill({status:503,json:{error:"Falló la consulta de destinos de prueba."}});
        await route.fallback();
      });
      try {
        await Promise.all([
          page.waitForRequest(request=>request.url().endsWith("/api/atrio/manager-destinations") &&
            request.postDataJSON()?.action==="configurations"),
          page.goto(`${origin}/dashboard/landing/${id(1)}/editar`),
        ]);
        const summary=page.getByRole("region",{name:"Resumen de redirección"});
        const unconfirmed=summary.getByText("Destinos de Atrio por confirmar.",{exact:true});
        const empty=summary.getByText("Sin destinos de Atrio asignados.",{exact:true});
        const zero=summary.getByText("0",{exact:true});
        await unconfirmed.waitFor({timeout:6000});
        assert.equal(await empty.count(),0);
        assert.equal(await zero.count(),0);
        releaseRequest();
        if (outcome === "selected") {
          await summary.getByText("Gerencia 1035",{exact:true}).waitFor();
          assert.equal(await unconfirmed.count(),0);
        } else if (outcome === "empty") {
          await empty.waitFor();
          assert.equal(await zero.count(),1);
          assert.equal(await unconfirmed.count(),0);
        } else {
          await expand(page,"Redirección");
          await page.getByText("Falló la consulta de destinos de prueba.",{exact:true}).waitFor();
          assert.equal(await unconfirmed.isVisible(),true);
          assert.equal(await empty.count(),0);
          assert.equal(await zero.count(),0);
        }
        results.push({mode:`atrio-summary-${outcome}`,confirmedOnlyAfterSuccess:true});
      } finally {
        releaseRequest();
        await context.close();
      }
    }
    for(const mode of ["dashboard","admin"]) {
      reset();actorMode=mode;verifyPreview=true;
      const context=await browser.newContext({viewport:{width:1280,height:900}});const page=await context.newPage();const errors:string[]=[];
      page.on("pageerror",error=>errors.push(error.message));
      await context.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
      const url=origin+(mode==="admin"?`/admin/landings/${id(1)}/editar`:`/dashboard/landing/${id(1)}/editar`);
      await page.goto(url);
      try { await page.getByRole("button",{name:"Plantilla",exact:true}).waitFor({timeout:10000});
        assert.equal(await page.locator('section > button[aria-expanded="true"]').count(),0);
        await expand(page,"Plantilla"); }
      catch { throw Error(JSON.stringify({mode,errors,body:(await page.locator("body").innerText()).slice(0,1200),redirect:await page.evaluate(()=>(window as any).fixtureDestination)})); }
      await page.locator('input[value="Nueva-landing-fixture"]').fill("editor8test");
      await page.getByRole('group',{name:'Canal de atención'}).getByRole('button',{name:'Atrio',exact:true}).click();
      assert.equal(await page.locator('input[value="template1"]').count(),0);
      await page.locator('input[value="template8"]').check();
      const channel=page.getByRole("group",{name:"Canal de atención"});
      await channel.getByRole("button",{name:"WhatsApp",exact:true}).click();
      assert.equal(await page.locator('input[name="landing-template"]').count(),6);
      await channel.getByRole("button",{name:"Atrio",exact:true}).click();
      assert.equal(await page.locator('input[value="template8"]').isChecked(),true,"channel switch restores the chosen layout");
      assert.equal(await page.locator('input[name="landing-template"]').count(),3);
      assert.equal(await page.getByText("Canal de atención",{exact:true}).count(),0,"Tracking no longer duplicates channel selection");
      const channelBox=await page.getByRole("region",{name:"Canal de la landing"}).boundingBox();
      const templateBox=await page.getByRole("button",{name:"Plantilla",exact:true}).boundingBox();
      assert.ok(channelBox&&templateBox&&channelBox.y<templateBox.y,"channel card precedes templates");
      await expand(page,"Portada y tarjetas");
      const skinCard = page.getByRole("heading",{name:"Tarjeta 2",exact:true}).locator("..");
      await skinCard.getByRole("button",{name:"Página de Multi Skin de tarjeta 2",exact:true}).click();
      await page.getByRole("option").first().waitFor();
      assert.equal(await page.getByRole("option").count(),14);
      await page.getByRole("option",{name:"Bet30",exact:true}).click();
      assert.match(await skinCard.getByRole("button",{name:"Página de Multi Skin de tarjeta 2",exact:true}).innerText(),/Bet30/);
      await page.getByRole("button",{name:"Redirección",exact:true}).click();
      await page.getByText("gera",{exact:true}).click();await page.getByText("diana",{exact:true}).click();
      assert.equal(landing.config.template,"template1","Reading the editor must not persist its draft");
      assert.equal(await page.getByRole("group",{name:"Modo de reparto"}).count(),1);
      assert.equal(await page.getByText("Redirección por página",{exact:true}).count(),0);
      assert.equal(operations.filter(value=>value.action==="directory").length,3,"one directory read per Atrio mount, including channel switches");
      assert.equal(operations.filter(value=>value.action==="configure"||value.action==="assign"||value.action==="save").length,0);
      for(const manager of [1035,1040,1041,1044])await page.getByRole("checkbox",{name:`Seleccionar bot ${manager}`,exact:true}).check();
      const summary = page.getByRole("region", { name: "Resumen de redirección" });
      const atrioRow = summary.getByRole("listitem").filter({ hasText: "Gerencia 1044" });
      await atrioRow.waitFor();
      assert.match(await atrioRow.textContent() ?? "", /Atrio.*diana.*Ganamos · MKT.*Bot #1044/);
      assert.equal(await atrioRow.evaluate(element => getComputedStyle(element).whiteSpace), "nowrap");
      assert.equal(await summary.getByText("Gerencia 1042", { exact: true }).count(), 0);
      if(mode==="dashboard") {
        await page.getByRole("button",{name:"Equitativa",exact:true}).click();
        await page.getByRole("button",{name:"Chats iniciados",exact:true}).click();
      } else {
        await page.getByRole("spinbutton",{name:"Peso bot 1044",exact:true}).fill("3");
      }
      await page.getByRole("button",{name:"Guardar",exact:true}).first().click();
      await page.waitForFunction(()=>Boolean((window as any).fixtureDestination));
      assert.equal(landing.config.template,"template8");assert.equal(landing.config.ctaDestination,"atrio");
      assert.equal(landing.config.template8Cover.cards[0].targetProvider,"ganamos_net");
      assert.equal(landing.config.template8Cover.cards[0].text,"Ganamos");
      assert.equal(landing.config.template8Cover.cards[1].multiSkinCode,"bet30");
      assert.equal(pools.ganamos_net.mode,mode==="dashboard"?"fair":"weighted_random");assert.equal(pools.ganamos_net.criterion,mode==="dashboard"?"messages_received":"usage_count");assert.equal(pools.ganamos_net.destinations.length,2);
      assert.equal(pools.ganamos_net.destinations.find((value:any)=>value.connection_id===connections[4].connection_id).weight,mode==="dashboard"?1:3);
      assert.equal(pools.rey_de_ases.mode,"fixed");assert.equal(pools.ases_del_norte.mode,"fixed");assert.equal(pools.multi_skin,undefined);
      assert.ok(operations.findIndex(value=>value.action==="save")<operations.findIndex(value=>value.action==="configure"));
      assert.equal(operations.at(-1).action,"publish");
      await page.goto(url);
      await expand(page,"Portada y tarjetas");
      await page.getByRole("heading",{name:"Tarjeta 2",exact:true}).waitFor();
      assert.match(await page.getByRole("button",{name:"Página de Multi Skin de tarjeta 2",exact:true}).innerText(),/Bet30/);
      await page.getByRole("button",{name:"Redirección",exact:true}).click();
      await page.getByText("gera",{exact:true}).click();await page.getByText("diana",{exact:true}).click();
      for(const manager of [1035,1040,1041,1044])assert.equal(await page.getByRole("checkbox",{name:`Seleccionar bot ${manager}`,exact:true}).isChecked(),true);
      assert.equal(await page.getByRole("button",{name:mode==="dashboard"?"Equitativa":"Aleatoria",exact:true}).getAttribute("aria-pressed"),"true");
      if(mode==="dashboard")assert.equal(await page.getByRole("button",{name:"Chats iniciados",exact:true}).getAttribute("aria-pressed"),"true");
      else assert.equal(await page.getByRole("spinbutton",{name:"Peso bot 1044",exact:true}).inputValue(),"3");
      await page.screenshot({path:path.join(outputDirectory,`${mode}-unified-editor.png`),fullPage:true});
      assert.deepEqual(errors,[]);results.push({mode,firstSave:true,oneDirectoryRead:true,threeProviderPools:true,restoredSelection:true});
      await context.close();
    }
    reset();actorMode="dashboard";
    const context=await browser.newContext();const page=await context.newPage();
    await context.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    await page.goto(`${origin}/dashboard/landing/${id(1)}/editar`);
    await page.locator('input[value="Nueva-landing-fixture"]').fill("editor7test");
    await page.getByRole('group',{name:'Canal de atención'}).getByRole('button',{name:'Atrio',exact:true}).click();
    await expand(page,"Plantilla");
    await page.locator('input[value="template7"]').check();
    await page.getByRole("button",{name:"Redirección",exact:true}).click();await page.getByText("gera",{exact:true}).click();
    await page.getByRole("checkbox",{name:"Seleccionar bot 1035",exact:true}).check();
    assert.equal(landing.config.template,"template1");
    await page.getByRole("button",{name:"Guardar",exact:true}).first().click();await page.waitForFunction(()=>Boolean((window as any).fixtureDestination));
    assert.equal(landing.config.template,"template7");assert.equal(pools.rey_de_ases.mode,"fixed");assert.equal(Object.keys(pools).length,1);
    results.push({mode:"dashboard-template7",firstSave:true,oneDirectoryRead:true,threeProviderPools:false,restoredSelection:false});
    await context.close();
    for(const enabled of [true,false]){
      reset();allowAtrio=enabled;
      if(!enabled)landing.config={...DEFAULT_CONFIG,template:"template8",ctaDestination:"atrio"};
      const mobile=await browser.newContext({viewport:{width:390,height:850}}),page=await mobile.newPage();
      const errors:string[]=[];page.on("pageerror",error=>errors.push(error.message));
      await mobile.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
      await page.goto(`${origin}/dashboard/landing/${id(1)}/editar`);
      const channel=page.getByRole("region",{name:"Canal de la landing"});await channel.waitFor();
      await expand(page,"Plantilla");
      const atrio=channel.getByRole("button",{name:"Atrio",exact:true}),whatsapp=channel.getByRole("button",{name:"WhatsApp",exact:true});
      if(enabled){
        assert.equal(await page.locator('input[name="landing-template"]').count(),6);
        await atrio.click();assert.equal(await page.locator('input[name="landing-template"]').count(),3);
        await page.locator('input[value="template9"]').check();
        await whatsapp.click();await atrio.click();assert.equal(await page.locator('input[value="template9"]').isChecked(),true);
      }else{
        assert.equal(await atrio.isDisabled(),true);assert.equal(await page.locator('input[name="landing-template"]').count(),0);
        await page.getByRole("button",{name:"Guardar",exact:true}).first().click();
        await page.getByText("Atrio no está habilitado para esta cuenta.",{exact:true}).waitFor();
        assert.equal(operations.some(operation=>operation.action==="save"),false);
        await whatsapp.click();assert.equal(await page.locator('input[name="landing-template"]').count(),6);
      }
      assert.equal(await channel.locator('img').count(),2);
      assert.ok(await channel.locator('img').evaluateAll(images=>images.every(image=>(image as HTMLImageElement).naturalWidth>0)),"original channel logos load");
      await channel.screenshot({path:path.join(outputDirectory,`channel-${enabled?"enabled":"disabled"}-mobile.png`)});
      assert.deepEqual(errors,[]);results.push({mode:`mobile-atrio-${enabled?"enabled":"disabled"}`,channelPermission:true});
      await mobile.close();
    }
    allowAtrio=true;
    for(const mode of ["dashboard","admin"]){
      reset();
      actorMode=mode;
      allowTemplate10=true;
      template10Unavailable=true;
      landing.name="private-template-fixture";
      landing.config={...DEFAULT_CONFIG,template:"template10",ctaDestination:"whatsapp"};
      const privateTemplateContext=await browser.newContext({viewport:{width:390,height:850}});
      try{
        const page=await privateTemplateContext.newPage();
        await privateTemplateContext.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
        await page.goto(`${origin}/${mode==="admin"?"admin/landings":"dashboard/landing"}/${id(1)}/editar`);
        await expand(page,"Plantilla");
        const selected=page.getByRole("radio",{name:"Plantilla 10",exact:true});
        const denied="Plantilla 10 no está habilitada para este cliente. Elegí otra plantilla para guardar.";
        const save=page.getByRole("button",{name:"Guardar",exact:true});
        assert.equal(await selected.isChecked(),true);
        assert.equal(await selected.isDisabled(),true);
        await page.getByText("No se pudo verificar el permiso de Plantilla 10. Volvé a tocar Guardar para reintentar.",{exact:true}).waitFor();
        assert.equal(await page.getByText(denied,{exact:true}).count(),0);
        await expand(page,"Textos");
        const firstPhrase=page.getByLabel("Primera frase",{exact:true});
        const accentPhrase=page.getByLabel("Frase destacada",{exact:true});
        await accentPhrase.fill("");
        await firstPhrase.fill("Creá tu cuenta gratis");
        assert.equal(await firstPhrase.inputValue(),"Creá tu cuenta gratis");
        assert.equal(await accentPhrase.inputValue(),"");
        await firstPhrase.fill("Jugá en");
        await accentPhrase.fill("Bet30");
        await page.getByLabel("Información",{exact:true}).fill("Online todo el día");
        assert.equal(await page.getByLabel("Línea 3",{exact:true}).count(),0);
        const emailToggle=page.getByRole("switch",{name:"Activar captura de email"});
        assert.equal(await page.getByText("Captura opcional antes de WhatsApp",{exact:true}).count(),0);
        await emailToggle.click();
        assert.equal(await emailToggle.getAttribute("aria-checked"),"true");
        await expand(page,"Redirección");
        const modeCard=page.getByText("Selección de gerencias",{exact:true});
        assert.equal(await modeCard.evaluate(el=>{
          const card=el.parentElement!;
          const section=card.closest("section")!;
          return getComputedStyle(card).backgroundColor!==getComputedStyle(section).backgroundColor;
        }),true);
        await save.click();
        await page.getByText("No se pudo verificar el permiso de Plantilla 10. Intentá de nuevo.",{exact:true}).waitFor();
        assert.equal(operations.some(operation=>operation.action==="save"),false);
        await page.evaluate(()=>{(window as any).fixture.template10Unavailable=false;});
        await Promise.all([
          page.waitForResponse(response=>response.url().endsWith("/fixture/landing") && response.request().method()==="POST" && response.ok()),
          save.click(),
        ]);
        const saved=operations.find(operation=>operation.action==="save").config;
        assert.equal(saved.titleLine1,"Jugá en");
        assert.equal(saved.titleLine2,"Bet30");
        assert.equal(saved.subtitleLine1,"Online todo el día");
        assert.equal(saved.emailCaptureEnabled,true);
        assert.equal(await selected.isEnabled(),true);
        await page.evaluate(()=>{(window as any).fixture.allowTemplate10=false;});
        await save.click();
        await page.getByText(denied,{exact:true}).first().waitFor();
        assert.equal(operations.filter(operation=>operation.action==="save").length,1);
        results.push({mode:`${mode}-template10`,distinguishesReadFailure:true,saveRetriesPermission:true,revocationBlocksSave:true});
      }finally{
        template10Unavailable=false;
        allowTemplate10=false;
        await privateTemplateContext.close();
      }
    }
    for(const mode of ["dashboard","admin"])for(const width of [390,1280])for(const number of [1,2,3,4,5,6,7,8,9,10,0]){
      reset();actorMode=mode;
      const template=number||1;
      const templateOption=`template${template}`;
      allowTemplate10=template===10;
      landing.config={...DEFAULT_CONFIG,template:templateOption,ctaDestination:templateChannel(templateOption)};
      if(!number)landing.landingType="external";
      const context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage();
      const errors:string[]=[];page.on("pageerror",error=>errors.push(error.message));
      await context.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
      try{
        await page.goto(origin+(mode==="admin"?`/admin/landings/${id(1)}/editar`:`/dashboard/landing/${id(1)}/editar`));
        const actions=page.getByRole("group",{name:"Acciones de la landing"});await actions.waitFor();
        assert.equal(await page.locator('section > button[aria-expanded="true"]').count(),0,"all editor sections start collapsed");
        assert.equal(await page.locator('details[open]').count(),0);
        assert.equal(await page.getByRole("button",{name:"Guardar",exact:true}).count(),1);
        assert.equal(await page.getByRole("button",{name:"Eliminar landing",exact:true}).count(),1);
        assert.equal(await page.getByRole("button",{name:"Resetear",exact:true}).count(),0);
        assert.equal(await page.getByRole("button",{name:"Exportar JSON",exact:true}).count(),0);
        assert.equal(await actions.evaluate(el=>getComputedStyle(el).justifyContent),"flex-end");
        assert.equal(await actions.locator("button svg").count(),2);
        assert.equal(await actions.evaluate(el=>el===el.parentElement?.lastElementChild),true,"actions follow the editor");
        if(number)assert.equal(await actions.evaluate(el=>el.previousElementSibling?.tagName),"FORM");
        if([7,9,10].includes(template)){
          const channel=page.getByRole("region",{name:"Canal de la landing"});
          await channel.locator("#template7-target-provider").click();
          await page.getByRole("option",{name:"Multi Skin",exact:true}).click();
          const skin=channel.getByRole("button").filter({hasText:"Ganamos+"});
          await skin.click();
          const menu=page.getByRole("listbox").filter({has:page.getByRole("option",{name:"Bet30",exact:true})});
          assert.equal(await menu.evaluate(el=>el.parentElement===document.body),true,"the channel card cannot clip the skin menu");
          await menu.getByRole("option",{name:"Bet30",exact:true}).click({timeout:3000});
          assert.equal(await channel.getByRole("button").filter({hasText:"Bet30"}).count(),1);
        }
        if(template===10){
          await expand(page,"Redirección");
          await page.getByText("Todas las gerencias",{exact:true}).click();
          const agency=page.getByRole("row").filter({hasText:whatsappAgency.nombre});
          const assignment=agency.getByRole("checkbox").first();
          await assignment.check();
          const preview=page.getByRole("complementary",{name:"Vista previa y gerencias asignadas"});
          await preview.getByText("+54 9 11 1234-5678",{exact:true}).waitFor({timeout:8000}).catch(async error => {
            const summary = await preview.allTextContents();
            throw Error(JSON.stringify({ mode, width, summary, errors }), { cause: error });
          });
          assert.equal(await preview.getByText("+54 9 11 1234-5679",{exact:true}).count(),0);
          await preview.getByText("+1 más",{exact:true}).click();
          await preview.getByText("+54 9 11 1234-5681",{exact:true}).waitFor();
          await preview.getByText("+1 más",{exact:true}).click();
          await actions.getByRole("button",{name:"Guardar",exact:true}).click();
          const saved=await page.waitForFunction(()=>(window as any).fixture.whatsappSave);
          const expected: LandingGerenciaAssignment = {
            gerencia_id: whatsappAgency.id, weight: 1, phoneMode: "random", phoneKind: "mkt", intervalStartHour: null, intervalEndHour: null,
          };
          assert.deepEqual(await saved.jsonValue(),{id:id(1),assignments:[expected]});
          await checkEditorScroll(page, width);
        }
        if(template===5&&number){
          await expand(page,"Live");assert.equal(await page.getByRole("button",{name:"Live",exact:true}).getAttribute("aria-expanded"),"true");
          await page.getByRole("button",{name:"Live",exact:true}).click();
        }
        if(template===1&&number){
          await page.evaluate(()=>{(window as any).fixtureConfirm=false});
          await actions.getByRole("button",{name:"Eliminar landing",exact:true}).click();
          assert.equal(await page.evaluate(()=>Boolean((window as any).fixtureDeleted)),false);
          await page.evaluate(()=>{(window as any).fixtureConfirm=true});
          await actions.getByRole("button",{name:"Eliminar landing",exact:true}).click();
          await page.waitForFunction(()=>Boolean((window as any).fixtureDeleted));
          assert.equal(await page.evaluate(()=>(window as any).fixtureConfirmOptions.danger),true);
        }
        if(number===5){await page.screenshot({path:path.join(outputDirectory,`collapsed-${mode}-${width}.png`),fullPage:true});}
        assert.deepEqual(errors,[]);results.push({mode,template:number||"external",width,collapsed:true,footerActions:true});
      }finally{await context.close();}
    }
    await writeFile(path.join(outputDirectory,"editor-results.json"),JSON.stringify(results,null,2));console.log(JSON.stringify(results));
  }finally{await browser?.close();await new Promise<void>(done=>server.close(()=>done()));}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
