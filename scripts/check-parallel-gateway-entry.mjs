// All provider HTML and HTTP are isolated fixtures. Uses real shared renderers/clients.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {withTestBrowser} from '../../internal-chat/tests/helpers/browser-session.mjs';
const workspace=fileURLToPath(new URL('../../',import.meta.url));
const require=createRequire(new URL('../frontend/package.json',import.meta.url));
const {build}=require('esbuild');
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const variants=[['landing-autologuin','Rey'],['ases-gateway','Ases'],['ganamos-gateway','Ganamos'],['multi-skin-gateway','MultiSkin','ganamos_plus'],['multi-skin-gateway','MultiSkin','bet30'],['multi-skin-gateway','MultiSkin','jugamos']];
const fixtureApps={Rey:'reydeases_gateway',Ases:'ases_del_norte_gateway',Ganamos:'ganamos_net_gateway',MultiSkin:'multi_skin_gateway'};
const fixtures=[];
const returning=process.argv.includes('--returning');
const clientAsset=process.argv.includes('--compat')?'gateway-compat/gateway-client.js':'gateway-client.js';
for(const[repo,kind,skin]of variants){
 const root=path.join(workspace,repo);
 const options=kind==='Rey'?`{gatewayClient:{appId:'reydeases_gateway',displayName:'Rey de Ases',chatEmbedUrl,initialChatOpen:true,initialChatAction:'wallet',streamingEntry:true}}`:
  `{appId:'${fixtureApps[kind]}',displayName:provider.displayName,chatEmbedUrl,initialChatOpen:true,initialChatAction:'wallet',${kind==='Ases'?'':'streamingEntry:true,'}${kind==='MultiSkin'?"skin:provider,accessToken:'fixture-token',user:{username:'fixture'}":'provider'}}`;
 const chatOptions=returning?options.replace("initialChatAction:'wallet',",""):options;
 const contents=`import{renderGatewayEntryShell}from'./src/lib/gateway-entry-shell';import{rewrite${kind}Html}from'./src/lib/html-rewriter';${kind==='Rey'?'':`import{${kind==='MultiSkin'?'getSkinConfig':'getProviderConfig'}}from'./src/lib/skin-registry';`}
 export function html(){const chatEmbedUrl='https://chat.test/embed?token=fixture';${kind==='Rey'?"const provider={homePath:'/casino/list/home',backgroundColor:'#141414',displayName:'Rey de Ases'};":`const provider=${kind==='MultiSkin'?`getSkinConfig('${skin}')`:'getProviderConfig()'};`}
 const result=rewrite${kind}Html(renderGatewayEntryShell(provider.homePath,provider.backgroundColor,provider.displayName,{topLevelSlots:${kind==='Ganamos'},startCasinoImmediately:${returning}}),${chatOptions});return typeof result==='string'?result:result.html;}`;
 const output=await build({absWorkingDir:root,tsconfig:path.join(root,'tsconfig.json'),stdin:{contents,resolveDir:root,loader:'ts'},bundle:true,write:false,format:'esm',platform:'node'});
 const {html}=await import('data:text/javascript;base64,'+Buffer.from(output.outputFiles[0].text).toString('base64'));
 fixtures.push({repo,skin,source:fixtureApps[kind].replaceAll('_','-'),html:html(),js:await readFile(path.join(root,'public',clientAsset),'utf8'),css:await readFile(path.join(root,'public/gateway-client.css'),'utf8')});
}
let scenarios=0;
for(const engine of [chromium,webkit])await withTestBrowser(engine,async browser=>{
 for(const fixture of fixtures){
  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  const casino=Promise.withResolvers(),chatResponse=Promise.withResolvers();
  if(!returning)chatResponse.resolve();
  let lobbyRequests=0,casinoDelivered=false;const errors=[],external=[],batches=[],agencyTimings=[],browserArrivals=[],playerActions=[];
  try{
   const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
   await page.exposeFunction('recordFixtureChatEvent', event=>{
    if(event.type==='gateway.agency.timing')agencyTimings.push(event);
    if(event.type==='gateway.transfer.arrived')browserArrivals.push(event);
    if(event.type==='gateway.chat.action')playerActions.push(event.action);
   });
   const entrySource=engine.name()==='chromium'?undefined:'landing';
   await page.addInitScript(entrySource=>{
    // Intercepted browser navigations can report zero timing fields depending on
    // the engine. Exercise the reporting path with a stable child timing entry.
    if(window.top!==window&&/^\/(?:home|casino\/list\/home|jugadores\/home\.php)$/.test(location.pathname)){
     const original=performance.getEntriesByType.bind(performance);
     performance.getEntriesByType=(kind)=>kind==='navigation'?[{requestStart:10,responseStart:30,responseEnd:40}]:original(kind);
    }
    if(window.top===window&&location.pathname==='/entry'){
     const now=Date.now();
     sessionStorage.setItem("gateway:external-chat-arrival",JSON.stringify({path:"/entry",id:crypto.randomUUID(),until:now+120000}));
     sessionStorage.setItem("gateway:agency-entry-timing",JSON.stringify({
      entrySource,path:"/entry",until:now+120000,continueAt:now-490,arrivedAt:now-260,external:true,
      timing:{form_ms:124,submit_to_credentials_ms:1425,session_prepare_ms:220,transfer_redeem_ms:125}
     }));
    }
   },entrySource);
   await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin==='https://chat.test'){await chatResponse.promise;return route.fulfill({contentType:'text/html',body:`<!doctype html><input placeholder="Escribi un mensaje..."><script>window.addEventListener("message",e=>{if(e.origin==="https://gateway.test"&&e.source===parent&&e.data?.source===${JSON.stringify(fixture.source)})window.recordFixtureChatEvent(e.data)});parent.postMessage({source:'atrio-widget',type:'atrio.widget.ready',visibleEntry:true,presentation:{template:'atrio',primary:'#fff',primaryHover:'#eee',accent:'#ddd',background:'#111',surface:'#222',text:'#fff',buttonText:'#000',border:'#555'}},'https://gateway.test')</script>`});}
    if(url.origin!=='https://gateway.test'){external.push(url.href);return route.abort();}
    if(url.pathname==='/api/entry-funnel'){
     if(route.request().method()==='POST'){const batch=route.request().postDataJSON();if(!batch?.events)return route.fulfill({status:204});batches.push(batch);return route.fulfill({json:{accepted:true,event_ids:batch.events.map(event=>event.id)}});}
     return route.fulfill({json:{landing_id:'11111111-1111-4111-8111-111111111111',flow_id:'22222222-2222-4222-8222-222222222222',template:7,telemetry_origin:'https://landing.panelbotadmin.com',started_at:Date.now()}});
    }
    if(url.pathname==='/entry')return route.fulfill({contentType:'text/html',body:fixture.html});
    if(url.pathname==='/gateway-client.js')return route.fulfill({contentType:'text/javascript',body:fixture.js});
    if(url.pathname==='/gateway-client.css')return route.fulfill({contentType:'text/css',body:fixture.css});
    if(/^\/(?:home|casino\/list\/home|jugadores\/home.php)$/.test(url.pathname)){
     lobbyRequests++;await casino.promise;casinoDelivered=true;
     return route.fulfill({contentType:'text/html',body:'<!doctype html><h1>Casino fixture</h1><a href="/slots/test/history" '+(fixture.repo==='ganamos-gateway'?'':'target="_top"')+'>Juego</a><script src="/gateway-client.js"></script>'});
    }
    if(url.pathname==='/slots/test/history')return route.fulfill({contentType:'text/html',body:'<!doctype html><h1>Juego</h1>'});
    if(url.pathname==='/auth/signIn')return route.fulfill({contentType:'text/html',body:'<!doctype html><h1>Acceso</h1>'});
    if(url.pathname.startsWith('/api/'))return route.fulfill({json:{messages:[],active:false}});
    return route.fulfill({status:204});
   });
   await page.goto('https://gateway.test/entry',{waitUntil:'domcontentloaded'});
   const chat=page.frameLocator('#gateway-chat-shell iframe');
   if(returning){
    const panel=page.locator('#gateway-chat-shell');
    const title=panel.locator('[data-entry-title]');
    await title.waitFor({state:'visible',timeout:2500});
    assert.equal(await title.textContent(),'Abriendo tu chat\u2026');
    await page.locator('#gateway-casino').waitFor({state:'attached',timeout:2500});
    assert.equal(casinoDelivered,false,'the panel paints without the casino HTML');
    await page.locator('#gateway-chat-backdrop').click({position:{x:5,y:5}});
    assert.equal(await panel.getAttribute('data-open'),'false','the chat can be minimized before Atrio responds');
    casino.resolve();
    const lobby=page.frameLocator('#gateway-casino');
    await lobby.getByRole('heading',{name:'Casino fixture'}).waitFor({timeout:2500});
    await page.getByRole('button',{name:'Abrir chat de Atrio'}).click();
    chatResponse.resolve();
    await chat.locator('input').fill('Pude volver al chat');
    await page.locator('#gateway-entry-transition[hidden]').waitFor({state:'attached'});
    assert.equal(await panel.locator('iframe').count(),1);
    assert.equal(await lobby.locator('#gateway-chat-shell').count(),0);
    assert.equal(lobbyRequests,1);
    assert.deepEqual(playerActions,[],'re-entry must not launch an automatic wallet or attachment action');
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
    scenarios++;
    continue;
   }
   await chat.locator('input').fill('Chat usable antes del casino');
   await page.locator('#gateway-entry-transition[hidden]').waitFor({state:'attached'});
   assert.equal(lobbyRequests,0,'the usable composer alone does not start the casino while the wallet is pending');
   await chat.locator('input').evaluate(()=>parent.postMessage({
    source:'atrio-widget',type:'atrio.widget.usable',visibleEntry:true,
   },'https://gateway.test'));
   await page.waitForFunction(()=>!sessionStorage.getItem('gateway:agency-entry-timing'));
   const lobbyRequest=page.waitForRequest(request=>/^\/(?:home|casino\/list\/home|jugadores\/home.php)$/.test(new URL(request.url()).pathname));
   await chat.locator('input').evaluate(()=>parent.postMessage({
    source:'atrio-widget',type:'atrio.widget.entry-ready',walletReady:true,walletRequestCompleted:true,walletAvailable:true,
   },'https://gateway.test'));
   await chat.locator('input').evaluate(()=>parent.postMessage({
    source:'atrio-widget',type:'atrio.widget.entry-diagnostic',name:'wallet_copy_ready',duration_ms:90,
   },'https://gateway.test'));
   await lobbyRequest;
   for(let attempts=0;attempts<40&&agencyTimings.length<2;attempts++)await page.waitForTimeout(50);
   assert.deepEqual(agencyTimings.map(event=>event.phase),['chat_usable','wallet_copy_ready'],engine.name()+' '+fixture.repo+' reports timing under '+fixture.source);
   assert.equal(agencyTimings[0].journeyId,agencyTimings[1].journeyId);
   assert.deepEqual(agencyTimings.map(event=>event.entrySource),Array(2).fill(entrySource??'agency'));
   assert.deepEqual(browserArrivals.map(event=>event.source),[fixture.source],'browser arrival must use the same brand as both timing phases');
   assert.equal(agencyTimings[0].durations.continue_to_gateway_ms,230);
   assert.equal(agencyTimings[1].durations.submit_to_credentials_ms,1425);
   assert.ok(agencyTimings[0].durations.browser_to_chat_ms>=260);
   assert.ok(agencyTimings[1].durations.chat_to_cbu_ms>=0);
   assert.ok(agencyTimings[1].durations.browser_to_cbu_ms>=agencyTimings[0].durations.browser_to_chat_ms);
   assert.equal(casinoDelivered,false,'casino response is still held while chat can be used');
   casino.resolve();await page.frameLocator('#gateway-casino').locator('h1').waitFor();
   const casinoPhases=['casino_ttfb','casino_download','casino_navigation'];
   for(let attempts=0;attempts<80;attempts++){
    await page.evaluate(()=>window.__entryFunnel?.flush());
    if(casinoPhases.every(phase=>batches.flatMap(batch=>batch.events).some(event=>event.phase===phase)))break;
    await page.waitForTimeout(50);
   }
   for(const phase of casinoPhases)assert.ok(batches.flatMap(batch=>batch.events).some(e=>e.phase===phase),'actual parent client emits '+phase+' in '+engine.name()+' '+fixture.repo+' '+JSON.stringify({events:[...new Set(batches.flatMap(b=>b.events).map(e=>e.phase||e.name))],errors}));
   assert.equal(await page.frameLocator('#gateway-casino').locator('#gateway-chat-shell').count(),0,'no second chat mounts in casino document');
   assert.equal(lobbyRequests,1);
   await page.locator('#gateway-chat-backdrop').click({position:{x:5,y:5}});
   const launcher=page.getByRole('button',{name:'Abrir chat de Atrio'});
   await launcher.waitFor({state:'visible'});
   await page.frameLocator('#gateway-casino').getByRole('link',{name:'Juego'}).click();
   await page.waitForURL('**/slots/test/history');
   await page.goBack({waitUntil:'load'});
   // Back should restore the lobby before the shell's 12-second network fallback.
   await page.frameLocator('#gateway-casino').getByRole('heading',{name:'Casino fixture'}).waitFor({timeout:6500});
   await launcher.click({timeout:10000});
   await chat.locator('input').fill('El mismo chat al volver al Inicio');
   assert.ok(lobbyRequests<=2,'Back may restore a cached lobby or request it once');
   if(fixture.repo==='ganamos-gateway'){
    await page.locator('#gateway-chat-backdrop').click({position:{x:5,y:5}});
    assert.equal(await page.evaluate(()=>history.state?.gatewayChatMinimized),true);
    await page.reload();
    await chat.locator('input').fill('Una recarga explícita conserva el ingreso para cargar');
    await page.locator('#gateway-chat-backdrop').click({position:{x:5,y:5}});
   }
   await page.frameLocator('#gateway-casino').locator('h1').evaluate(()=>location.assign('/auth/signIn'));
   await page.getByRole('heading',{name:'Acceso'}).waitFor();
   assert.equal(new URL(page.url()).pathname,'/auth/signIn');assert.equal(await page.locator('#gateway-chat-shell').count(),0);
   assert.deepEqual(errors,[]);assert.deepEqual(external,[]);scenarios++;
  }finally{casino.resolve();chatResponse.resolve();await context.close();}
 }
});
console.log(`Parallel entry (${returning?'returning player':'with wallet'}): ${scenarios} Chromium/WebKit scenarios passed for four gateways and three Multi Skin brands.`);
