// Actual integration screen + data helpers; browser-only DB fixtures, no production IO.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url)),frontend=path.join(root,'frontend');
const require=createRequire(path.join(frontend,'package.json'));
const {build}=require('esbuild'),postcss=require('postcss'),tailwind=require('@tailwindcss/postcss');
const browsers=require(process.env.PLAYWRIGHT_MODULE_PATH||path.join(process.env.APPDATA,'npm/node_modules/playwright'));
const artifacts=path.join(root,'.vercel/validation-pixel-tabs-20261026');await mkdir(artifacts,{recursive:true});
const uid='19000000-0000-4000-8000-000000000001';
const pixel={id:'19000000-0000-4000-8000-000000000002',user_id:uid,pixel_id:'19000001',meta_access_token:'synthetic',comment:'Campaña de prueba',meta_currency:'ARS',meta_api_version:'v25.0',send_contact_capi:true,send_lead_capi:true,send_complete_registration_capi:false,meta_ads_only_capi:true,send_purchase_capi:true,include_purchase_type_capi:true,send_first_purchase_capi:true,send_repeat_purchase_capi:true,repeat_purchase_capi_window_days:null,purchase_capi_min_amount_enabled:false,purchase_capi_min_amount:0,send_geo_capi:true,geo_use_ipapi:true,geo_fill_only_when_missing:true,is_default:true};
const fixture=`
window.fixture={config:{...${JSON.stringify(pixel)},capi_workspace_settings:{}},pixel:${JSON.stringify(pixel)},writes:[],purchaseHistory:[],fail:false,hold:false};
const f=window.fixture;
export const supabase={auth:{getUser:async()=>({data:{user:{id:'${uid}'}}})},
rpc:async(name,args)=>{f.writes.push({rpc:name,args});if(name!=='set_workspace_capi_enabled')throw Error('Unexpected RPC');if(f.hold)await new Promise(r=>f.release=r);if(f.fail)return{error:{message:'synthetic failure'}};f.config.capi_workspace_settings[args.p_currency]=args.p_enabled;return{data:f.config.capi_workspace_settings,error:null};},
from(table){
 if(table==='meta_purchase_delivery_history'){
  const history={select:()=>history,eq:(key,value)=>{if(key!=='user_id'||value!=='${uid}')throw Error('Wrong history owner');return history;},order:(key,options)=>{if(key!=='created_at'||options.ascending!==false)throw Error('Wrong history order');return history;},limit:async count=>{
   if(count!==50)throw Error('Wrong history limit');
   if(f.holdHistory)await new Promise(r=>f.releaseHistory=r);
   return f.failHistory?{data:null,error:{message:'fixture'}}:{data:structuredClone(f.purchaseHistory),error:null};
  }};
  return history;
 }
 let body=null;const q={
  select(){return q},eq(){return q},order(){return q},maybeSingle(){return q},upsert(value){body=value;return q},
  then(resolve){
   if(body){
    f.writes.push({table,body});
    if(table==='conversions_config')Object.assign(f.config,body);
    else if(table==='conversions_pixel_configs'){
     if(f.pixelError)return Promise.resolve({data:null,error:f.pixelError}).then(resolve);
     Object.assign(f.pixel,body);
    }else throw Error('Unexpected write');
   }
   const data=table==='profiles'?{nombre:'synthetic-client',role:'client'}:table==='conversions_config'?f.config:table==='conversions_pixel_configs'?[f.pixel]:[];
   return Promise.resolve({data:structuredClone(data),error:null}).then(resolve);
  }
 };return q;
}};`;
const permissions={show_kommo:false,show_chatrace:false,show_atrio:true,show_whatsapp_api:true,show_followups:true};
const ui=await build({absWorkingDir:frontend,stdin:{contents:`import React,{useState}from'react';import{createRoot}from'react-dom/client';import Integration from'./components/integraciones/IntegracionesMetaCapi';import{AppConfirmProvider}from'./components/ui/AppConfirmDialog';import{ClientModulePermissionsContext}from'./components/clients/ClientModulePermissions';import{CurrencyFixture}from'@/components/currency/CurrencyScope';function App(){const[open,setOpen]=useState(true);return <CurrencyFixture><button onClick={()=>setOpen(v=>!v)}>Montar pantalla</button>{open&&<AppConfirmProvider><ClientModulePermissionsContext.Provider value={${JSON.stringify(permissions)}}><Integration/></ClientModulePermissionsContext.Provider></AppConfirmProvider>}</CurrencyFixture>}createRoot(document.getElementById('root')).render(<App/>);`,resolveDir:frontend,loader:'tsx'},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"','process.env.NEXT_PUBLIC_SUPABASE_URL':'"https://fixture.test"'},plugins:[{name:'fixture-io',setup(b){
 b.onResolve({filter:/^@\/lib\/supabaseClient$/},()=>({path:'db',namespace:'fixture'}));
 b.onResolve({filter:/^@\/components\/currency\/CurrencyScope$/},()=>({path:'scope',namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},({path:p})=>({contents:p==='db'?fixture:`import React,{useContext,useState,createContext}from'react';const C=createContext(null);export const useCurrencyScope=()=>useContext(C);export function CurrencyFixture({children}){const[currencyScope,setCurrencyScope]=useState('ARS');return <C.Provider value={{currencyScope,setCurrencyScope}}><select aria-label="Workspace" value={currencyScope} onChange={e=>setCurrencyScope(e.target.value)}><option>ARS</option><option>PYG</option></select>{children}</C.Provider>}`,loader:p==='db'?'js':'tsx',resolveDir:frontend}));
}}],outfile:path.join(artifacts,'fixture.js'),banner:{js:'globalThis.process = { env: {} };'}});
const source=await readFile(path.join(frontend,'app/globals.css'),'utf8');
const js=ui.outputFiles.find(file=>file.path.endsWith('.js')).text;
const moduleCss=ui.outputFiles.find(file=>file.path.endsWith('.css'))?.text??'';
const css=(await postcss([tailwind({base:frontend})]).process(source,{from:path.join(frontend,'app/globals.css')})).css+moduleCss;
const checks=[];
for(const [engine,type]of[['Chromium',browsers.chromium],['WebKit',browsers.webkit]]){
 const browser=await type.launch({headless:true});
 try{for(const viewport of[{width:320,height:568},{width:390,height:844},{width:844,height:390},{width:1366,height:768}]){
  const page=await browser.newPage({viewport});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const useFallbackTimeZones = engine === 'WebKit' && viewport.width === 390;
  if (useFallbackTimeZones) await page.addInitScript(() => { Reflect.deleteProperty(Intl, 'supportedValuesOf'); });
  await page.route('**/*',r=>{
   const url=new URL(r.request().url());
   if(url.hostname!=='fixture.test')return r.abort();
   if(url.pathname==='/fixture.js')return r.fulfill({contentType:'text/javascript',body:js});
   return r.fulfill({contentType:'text/html',body:`<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body><main class="mx-auto max-w-6xl space-y-4 p-4"><div id="root"></div></main><script src="/fixture.js"></script></body></html>`});
  });
  await page.goto('https://fixture.test/settings?section=meta');
  const sw=page.getByRole('switch',{name:'Enviar eventos por CAPI',exact:true}),scope=page.getByRole('combobox',{name:'Workspace'});
  await sw.waitFor({timeout:5000}).catch(async error=>{
   throw new Error(`No se cargó la pantalla de Meta CAPI. ${errors.join(' ')} ${(await page.locator('body').innerText()).slice(0,500)}`,{cause:error});
  });
  assert.equal(await sw.getAttribute('aria-checked'),'true');
  await scope.selectOption('PYG');await sw.click();await page.getByRole('status').filter({hasText:'CAPI desactivado en PYG'}).waitFor();
  await scope.selectOption('ARS');assert.equal(await sw.getAttribute('aria-checked'),'true');
  await scope.selectOption('PYG');assert.equal(await sw.getAttribute('aria-checked'),'false');
  await page.evaluate(()=>window.fixture.fail=true);await sw.click();await page.getByRole('alert').waitFor();assert.equal(await sw.getAttribute('aria-checked'),'false');
  await page.evaluate(()=>{window.fixture.fail=false;window.fixture.hold=true});await sw.click();await page.waitForFunction(()=>!!window.fixture.release);assert.equal(await sw.isDisabled(),true);
  // Switch workspace while the PYG save is pending; its result must not change ARS.
  await scope.selectOption('ARS');await page.evaluate(()=>{window.fixture.hold=false;window.fixture.release()});
  assert.equal(await sw.getAttribute('aria-checked'),'true');await scope.selectOption('PYG');await page.getByRole('status').filter({hasText:'CAPI activo en PYG'}).waitFor();
  await sw.click();await page.getByRole('status').filter({hasText:'CAPI desactivado en PYG'}).waitFor();
  await page.getByRole('button',{name:'Montar pantalla'}).click();await page.getByRole('button',{name:'Montar pantalla'}).click();await sw.waitFor();assert.equal(await sw.getAttribute('aria-checked'),'false');
  const historyTitle=page.getByText('Historial de envíos de compras',{exact:true});
  const history=page.locator('details').filter({has:historyTitle});
  const lastPixel=page.getByRole('button',{name:'Editar píxel 19000001'});
  assert.ok((await history.boundingBox()).y>(await lastPixel.boundingBox()).y);
  await historyTitle.click();
  await history.getByText('Todavía no hay envíos registrados.',{exact:true}).waitFor();
  await page.evaluate(()=>{window.fixture.holdHistory=true;window.fixture.failHistory=true;});
  const refreshHistory=history.getByRole('button',{name:'Actualizar',exact:true});
  await refreshHistory.click();
  await history.getByRole('status').filter({hasText:'Consultando envíos'}).waitFor();
  assert.ok(await refreshHistory.isDisabled());
  await page.evaluate(()=>{window.fixture.holdHistory=false;window.fixture.releaseHistory();});
  await history.getByRole('alert').filter({hasText:'No se pudo cargar el historial'}).waitFor();
  await page.evaluate(()=>{window.fixture.failHistory=false;});
  await page.evaluate(()=>window.fixture.purchaseHistory.push({
   id:1,landing_label:'Promoción de verano',operation_reference:null,event_id:'purchase-6a3d761e',amount:12500.75,currency:'ARS',
   purchase_type:'repeat',status:'failed',meta_response:{error_code:100,trace_id:'meta-8bc432a0'},created_at:'2026-11-25T13:00:00Z',
  },{
   id:2,landing_label:'Clientes nuevos',operation_reference:'OP-10428',event_id:'purchase-f06d5dfe',amount:35000,currency:'ARS',
   purchase_type:'first',status:'sent',meta_response:{events_received:1},created_at:'2026-11-25T12:00:00Z',
  }));
  await refreshHistory.click();
  await history.getByRole('table',{name:'Envíos de compras a Meta'}).waitFor();
  const purchaseRow=history.getByRole('row').filter({hasText:'purchase-6a3d761e'});
  await purchaseRow.getByRole('cell',{name:/—.*Evento.*purchase-6a3d761e/}).waitFor();
  await purchaseRow.getByRole('cell',{name:/12\.500,75 ARS.*Recompra/}).waitFor();
  await purchaseRow.getByRole('cell',{name:/Fallido.*Error 100.*meta-8bc432a0/}).waitFor();
  await history.getByRole('row').filter({hasText:'purchase-f06d5dfe'}).getByText('Aceptado',{exact:true}).waitFor();
  assert.ok(await history.evaluate(el=>el.scrollWidth<=el.clientWidth));
  if(engine==='Chromium'&&[390,1366].includes(viewport.width))await history.screenshot({path:path.join(artifacts,`historial-${viewport.width}.png`),animations:'disabled'});
  await page.evaluate(()=>{window.fixture.purchaseHistory[0].event_id='a'.repeat(128);window.fixture.purchaseHistory[0].meta_response.trace_id='b'.repeat(100);});
  await refreshHistory.click();
  await history.getByText('a'.repeat(128),{exact:true}).waitFor();
  assert.ok(await history.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await historyTitle.click();
  await page.getByRole('button',{name:'AÑADIR PIXEL',exact:true}).click();
  const pixelIdBox=await page.getByLabel('ID del píxel',{exact:true}).boundingBox();
  const currencyBox=await page.getByRole('button',{name:'Moneda CAPI',exact:true}).boundingBox();
  assert.ok(pixelIdBox&&currencyBox&&Math.abs(pixelIdBox.y-currencyBox.y)<1&&currencyBox.x>pixelIdBox.x);
  await page.getByRole('button',{name:'Cancelar',exact:true}).click();
  const edit=page.getByRole('button',{name:'Editar píxel 19000001'});await edit.click();const modal=page.locator('.integration-edit-modal');await modal.waitFor();
  const ms=name=>modal.getByRole('switch',{name,exact:true});
  const tab=name=>modal.getByRole('tab',{name,exact:true});
  const whatsapp=modal.getByRole('region',{name:'WhatsApp',exact:true});
  const atrio=modal.getByRole('region',{name:'Atrio',exact:true});
  const whatsappSwitch=name=>whatsapp.getByRole('switch',{name,exact:true});
  const atrioSwitch=name=>atrio.getByRole('switch',{name,exact:true});
  const milestone=name=>whatsapp.getByRole('button',{name:`Hito para ${name}`,exact:true});
  const savePixel=modal.getByRole('button',{name:'Guardar',exact:true});
  assert.equal(await modal.getByRole('tab').count(),4);assert.equal(await tab('General').getAttribute('aria-selected'),'true');
  await tab('General').focus();await page.keyboard.press('End');assert.equal(await tab('Ubicación').getAttribute('aria-selected'),'true');
  await page.keyboard.press('ArrowRight');assert.equal(await tab('General').getAttribute('aria-selected'),'true');
  await page.keyboard.press('ArrowLeft');assert.equal(await tab('Ubicación').getAttribute('aria-selected'),'true');
  await page.keyboard.press('Home');assert.equal(await tab('General').getAttribute('aria-selected'),'true');
  await modal.getByLabel('Nombre para reconocerlo').fill('Campaña editada');await tab('Eventos').click();
  // Cancelling must not persist either pixel fields or workspace settings.
  await ms('Contact').click();await modal.getByRole('button',{name:'Cancelar',exact:true}).click();await edit.click();assert.equal(await tab('General').getAttribute('aria-selected'),'true');assert.equal(await modal.getByLabel('Nombre para reconocerlo').inputValue(),'Campaña de prueba');
  await modal.getByLabel('Nombre para reconocerlo').fill('Campaña editada');await tab('Eventos').click();assert.equal(await ms('Contact').getAttribute('aria-checked'),'true');
  await whatsappSwitch('Purchase').click();assert.equal(await atrioSwitch('Purchase').getAttribute('aria-checked'),'false');
  await tab('Purchase').click();await modal.getByText('Activá Purchase en Eventos para configurar el envío de compras.').waitFor();assert.equal(await ms('Clasificar Purchase (first/repeat)').count(),0);
  await modal.getByRole('button',{name:'Ir a Eventos'}).click();await atrioSwitch('Purchase').click();assert.equal(await whatsappSwitch('Purchase').getAttribute('aria-checked'),'true');await tab('Purchase').click();
  await ms('Clasificar Purchase (first/repeat)').click();assert.equal(await ms('First Purchase').count(),0);await ms('Clasificar Purchase (first/repeat)').click();
  await ms('First Purchase').click();await ms('Repeat Purchase').click();await tab('General').click();assert.equal(await modal.getByRole('button',{name:'Guardar',exact:true}).isDisabled(),true);await modal.getByRole('status').filter({hasText:'para poder guardar'}).waitFor();await tab('Purchase').click();await ms('Repeat Purchase').click();
  const deadline = modal.getByRole('button',{name:'Plazo desde la primera carga',exact:true});
  await ms('Limitar envío de Repeat Purchase').click();await deadline.click();await modal.getByRole('option',{name:'14 días',exact:true}).click();
  await ms('Filtrar Purchase por monto mínimo').click();await modal.getByLabel('Monto mínimo ARS',{exact:true}).fill('1500');
  await tab('Ubicación').click();await ms('Enviar geo').click();assert.equal(await ms('Geo por IP').count(),0);await ms('Enviar geo').click();
  const box=await modal.boundingBox();assert.ok(box.x>=0&&box.y>=0&&box.width<=viewport.width&&box.height<=viewport.height);
  assert.equal(await modal.evaluate(e=>e.scrollWidth<=e.clientWidth),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  const saveBox=await modal.getByRole('button',{name:'Guardar',exact:true}).boundingBox();assert.ok(saveBox.y>=0&&saveBox.y+saveBox.height<=viewport.height);
  for(const name of ['General','Eventos','Purchase','Ubicación']){
   await tab(name).click();assert.equal(await modal.getByRole('tabpanel').getAttribute('aria-labelledby'),await tab(name).getAttribute('id'));
   await page.waitForFunction(()=>getComputedStyle(document.querySelector('[role="tab"][aria-selected="true"]')).borderBottomColor!==getComputedStyle(document.querySelector('[role="tab"][aria-selected="false"]')).borderBottomColor);
   const rightEdges=await modal.getByRole('switch').evaluateAll(nodes=>nodes.map(e=>e.getBoundingClientRect().right));assert.ok(rightEdges.every(x=>Math.abs(x-rightEdges[0])<1));
   assert.equal(await modal.getByRole('tablist').evaluate(e=>e.scrollWidth<=e.clientWidth),true);
   if(engine==='Chromium'&&[390,1366].includes(viewport.width))await page.screenshot({path:path.join(artifacts,`pixel-${name}-${viewport.width}.png`),animations:'disabled'});
  }
  await modal.getByRole('button',{name:'Guardar',exact:true}).click();await modal.waitFor({state:'hidden'});
  const saved=await page.evaluate(()=>window.fixture);assert.equal(saved.pixel.comment,'Campaña editada');assert.equal(saved.pixel.send_first_purchase_capi,false);assert.equal(saved.pixel.repeat_purchase_capi_window_days,14);assert.equal(saved.pixel.purchase_capi_min_amount,1500);assert.deepEqual(saved.config.capi_workspace_settings,{PYG:false});
  assert.equal(saved.pixel.whatsapp_milestone_meta_events,null);
  assert.ok(saved.writes.filter(w=>w.table==='conversions_config').every(w=>!Object.hasOwn(w.body,'capi_workspace_settings')));
  assert.ok(saved.writes.filter(w=>w.rpc).every(w=>w.args.p_user_id===uid&&w.args.p_currency==='PYG'));
  await edit.click();assert.equal(await tab('General').getAttribute('aria-selected'),'true');await tab('Purchase').click();assert.equal(await ms('First Purchase').getAttribute('aria-checked'),'false');
  await deadline.click();
  await modal.getByRole('option',{name:'Primera carga y recargas del mismo día',exact:true}).click();
  const timezone = modal.getByRole('button',{name:'Zona horaria de la cuenta de anuncios',exact:true});
  const selectedTimeZone = () => timezone.locator('span').first().innerText();
  const timezoneOptions = page.getByRole('listbox');
  const chooseZone = async name => {
    await timezone.click();
    await timezoneOptions.getByRole('option',{name,exact:true}).click();
  };
  assert.equal(await selectedTimeZone(),'Buenos Aires (Argentina)');
  await timezone.press('ArrowDown');
  const defaultOption = timezoneOptions.getByRole('option',{name:'Buenos Aires (Argentina)',exact:true});
  await defaultOption.waitFor();
  assert.equal(await defaultOption.getAttribute('aria-selected'),'true');
  assert.equal(await timezoneOptions.evaluate(menu => {
    const rect=menu.getBoundingClientRect();
    return rect.width>0 && rect.top>=0 && rect.bottom<=window.innerHeight && menu.scrollHeight>menu.clientHeight;
  }),true);
  await defaultOption.press('Escape');
  await timezoneOptions.waitFor({state:'hidden'});
  assert.equal(await ms('First Purchase').getAttribute('aria-checked'),'true');
  await savePixel.click();await modal.waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>window.fixture.pixel.repeat_purchase_capi_calendar_timezone),'America/Argentina/Buenos_Aires');
  await edit.click();await tab('Purchase').click();
  assert.equal(await selectedTimeZone(),'Buenos Aires (Argentina)');
  if (useFallbackTimeZones) {
    assert.equal(await page.evaluate(() => typeof Intl.supportedValuesOf), 'undefined');
    for (const zone of ['America/Mexico City', 'America/Lima']) {
      await chooseZone(zone);
      assert.equal(await selectedTimeZone(), zone);
    }
  }
  await chooseZone('America/Bogota');
  for (const [code,message] of [
    ['PT422','Zona horaria inválida. Elegí una zona horaria de la lista.'],
    ['PT409','El píxel usa el modo por día calendario. Recargá la página y volvé a editarlo.'],
  ]) {
    await page.evaluate(error=>{window.fixture.pixelError=error},{code,message});
    await savePixel.click();
    await page.getByRole('alert').filter({hasText:message}).waitFor();
    assert.equal(await selectedTimeZone(),'America/Bogota');
    assert.equal(await page.evaluate(()=>window.fixture.pixel.repeat_purchase_capi_calendar_timezone),'America/Argentina/Buenos_Aires');
  }
  await page.evaluate(()=>{window.fixture.pixelError=null});
  await ms('Clasificar Purchase (first/repeat)').click();
  assert.equal(await timezone.count(),0);
  await ms('Clasificar Purchase (first/repeat)').click();
  assert.equal(await selectedTimeZone(),'America/Bogota');
  await savePixel.click();await modal.waitFor({state:'hidden'});
  const calendar = await page.evaluate(()=>window.fixture.pixel);
  assert.equal(calendar.repeat_purchase_capi_window_days,null);
  assert.equal(calendar.repeat_purchase_capi_calendar_timezone,'America/Bogota');
  assert.equal(calendar.send_first_purchase_capi,true);
  await edit.click();
  await tab('Purchase').click();
  assert.equal(await selectedTimeZone(),'America/Bogota');
  await deadline.click();
  await modal.getByRole('option',{name:'Primera carga y recargas del mismo día',exact:true}).click();
  assert.equal(await selectedTimeZone(),'America/Bogota');
  await tab('Eventos').click();
  await milestone('Lead').getByText('Primer mensaje de la conversación',{exact:true}).waitFor();
  const legacyNote=whatsapp.getByText('Hasta que guardes una asignación de hitos para WhatsApp',{exact:false});
  await legacyNote.waitFor();
  assert.equal(await milestone('CompleteRegistration').count(),0);
  await whatsappSwitch('ViewContent').click();
  assert.equal(await atrioSwitch('ViewContent').getAttribute('aria-checked'),'false');
  await whatsappSwitch('CompleteRegistration').click();
  assert.equal(await savePixel.isDisabled(),true);
  await milestone('CompleteRegistration').click();
  const firstMessage=page.getByRole('option',{name:'Primer mensaje de la conversación',exact:true});
  assert.equal(await firstMessage.isDisabled(),true);
  await page.getByRole('option',{name:'Entrega de usuario',exact:true}).click();
  await whatsappSwitch('Lead').click();
  assert.equal(await milestone('Lead').count(),0);
  assert.equal(await atrioSwitch('Lead').getAttribute('aria-checked'),'true');
  await whatsappSwitch('InitiateCheckout').click();
  await milestone('InitiateCheckout').click();
  assert.equal(await firstMessage.isEnabled(),true);
  await firstMessage.click();
  assert.equal(await savePixel.isEnabled(),true);
  await savePixel.click();await modal.waitFor({state:'hidden'});
  const mapped=await page.evaluate(()=>window.fixture.pixel);
  assert.deepEqual(mapped.whatsapp_milestone_meta_events,{first_message:'InitiateCheckout',username_requested:'off',username_sent:'CompleteRegistration'});
  assert.equal(mapped.send_complete_registration_capi,false);
  assert.equal(mapped.send_whatsapp_view_content,true);
  assert.equal(mapped.send_atrio_view_content,false);
  await edit.click();await tab('Eventos').click();
  assert.equal(await whatsappSwitch('Lead').getAttribute('aria-checked'),'false');
  assert.equal(await legacyNote.count(),0);
  await milestone('InitiateCheckout').getByText('Primer mensaje de la conversación',{exact:true}).waitFor();
  await modal.getByRole('button',{name:'Cancelar',exact:true}).click();
  if(engine==='Chromium'&&viewport.width===1366)await page.screenshot({path:path.join(artifacts,'workspace-desktop.png')});
  assert.deepEqual(errors,[]);checks.push({engine,viewport,workspaceIsolation:true,persistAndFailure:true,pixelSave:true,responsive:true});await page.close();
 }}finally{await browser.close();}
}
await writeFile(path.join(artifacts,'report.json'),JSON.stringify({passed:checks.length,productionWrites:0,realMetaRequests:0,checks},null,2));console.log(JSON.stringify({passed:checks.length,engines:['Chromium','WebKit'],productionWrites:0}));
