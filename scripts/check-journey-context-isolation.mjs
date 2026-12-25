// Execute the real handlers. Database and HTTP are simulated; no real events.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const source=readFileSync(new URL('./check-meta-receipts.mjs',import.meta.url),'utf8');
const boundary=source.indexOf('const cases = [');assert.ok(boundary>0);
let setup=source.slice(0,boundary)
 .replace("export const harness={api,", "export const harness={setAge(seconds){Clock.now=()=>1000*(now+seconds)},api,")
 .replace("const root = fileURLToPath(new URL('../', import.meta.url));",`const root = ${JSON.stringify(root)};`)
 .replace('exports.fixtureApi={sendToMetaCAPI,','exports.fixtureApi={handleLead,sendToMetaCAPI,');
setup+='\nexport {h};';
const {h}=await import('data:text/javascript;base64,'+Buffer.from(setup).toString('base64'));
const aCode='CAMPA-0123456789ab',bCode='CAMPB-abcdef123456';
function fixture(){
 const s=h.fixture('rey_de_ases');h.activate(s);
 s.tables.gerencias.push({id:1,user_id:h.owner,gerencia_id:147,workspace_currency:'ARS',source_type:'pbadmin'});
 const a=s.tables.conversions[0];
 Object.assign(a,{atrio_id:'',promo_code:aCode,estado:'lead',lead_event_id:'lead-A',lead_event_time:h.now-500,
  lead_agency_id:'147',assigned_gerencia_id:1,lead_gerencia_id:1,telefono_asignado:'00000002',lead_bot_phone:'00000002',
  fbc:`fb.1.${(h.now-1200)*1000}.CampaignA`,fbp:`fb.1.${(h.now-1200)*1000}.11111111`,
  meta_origin_evidence:{version:1,from_meta_ads:true,method:'fbc'},client_ip:'192.0.2.10',agent_user:'Browser A',
  form_email:'a@example.invalid'});
 return {s,a};
}
const landing=s=>({...s.landing,id:'',name:''});
const input=(action,promo,id)=>({action,promo_code:promo,phone:'00000001',agency_id:147,manager_id:635,
 bot_phone:'00000002',action_event_id:id,event_time:h.now-100,dateTime:new Date((h.now-100)*1000).toISOString()});
let checks=0;
// T9 supports signup without a phone. The root must be the exact first
// purchase for this account, including when CAPI delivery is retried.
{
  const advisor='19000000-0000-4000-8000-000000000004';
  const player='19000000-0000-4000-8000-000000000005';
  const client='19000000-0000-4000-8000-000000000006';
  const other='19000000-0000-4000-8000-000000000007';
  const {s,a}=fixture();
  const cfg={...h.config,repeat_purchase_capi_window_days:7,meta_ads_only_capi:false};
  const pixels=[{...cfg,is_default:true}];
  s.tables.conversions_config=[cfg];
  s.tables.conversions_pixel_configs=pixels;
  const payment=id=>({
    ...input('PURCHASE',bCode,'event-'+id),phone:'',agency_id:'',bot_phone:'',manager_id:'',
    amount:1000,transaction_id:'payment-'+id,source_platform:'atrio',emitter_platform:'atrio',
    atrio_id:advisor,players_id:player,atrio_client_id:client,player_username:'ana',
    full_name:'Otra Persona',event_time:h.now-250+id,
  });
  const run=async(id,override={})=>{
    const ctx={};
    const res=await h.api.handlePurchase(s.db,{...payment(id),...override},landing(s),cfg,pixels,ctx);
    await h.api.completePurchaseEventClaim(s.db,ctx,ctx.inboxStatus??(res.ok?'processed':'error'));
    return res.status;
  };
  assert.equal(await run(10),400,'without a durable job there is no implicit retry');
  assert.equal(s.sent.length,0);
  checks++;
  Object.assign(a,{
    source_platform:'landing',phone:'',assigned_gerencia_id:null,lead_gerencia_id:null,lead_agency_id:'',
    atrio_id:advisor,atrio_players_id:player,atrio_client_id:client,promo_code:bCode,
    fn:'',form_fn:'Ana',ln:'',fbp:a.fbp+'.YXBw_Q',
  });
  assert.equal(await run(1),200);
  assert.equal(a.purchase_type,'first');
  assert.equal(JSON.parse(a.purchase_payload_raw).full_name,'Otra Persona');
  assert.equal(a.fn,'');assert.equal(a.ln,'');
  assert.equal(a.form_fn,'Ana');
  assert.equal(await run(1),200);
  assert.equal(s.sent.length,1,'same event cannot be emitted twice');
  checks++;
  for(const [i,override] of [{atrio_id:other},{players_id:other},{atrio_client_id:other},{player_username:'another'}].entries()){
    assert.equal(await run(i+20,override),400);
    assert.equal(s.sent.length,1,'a real identity conflict must not be retried');
    checks++;
  }
  assert.equal(await run(2),200);
  const repeat=s.tables.conversions.at(-1);
  assert.equal(repeat.purchase_type,'repeat');
  assert.equal(repeat.purchase_journey_start_id,a.id);
  assert.equal(repeat.purchase_status_capi,'enviado');
  assert.equal(repeat.atrio_purchase_capi_claims,1);
  assert.equal(repeat.atrio_purchase_capi_due_at,null);
  assert.equal(s.sent.length,2);
  const event=s.sent.at(-1).payload.data[0];
  assert.equal(event.action_source,'chat');
  assert.equal(event.user_data.fn,s.sent[0].payload.data[0].user_data.fn);
  assert.ok(event.user_data.fn);
  assert.ok(!event.user_data.ln&&!event.user_data.ph);
  assert.equal(event.user_data.fbp,a.fbp);
  assert.equal(event.user_data.fbc,a.fbc);
  checks++;
  const retry=async()=>{
    repeat.purchase_status_capi='error';
    // Recreate an eligible past deadline. A terminal receipt alone cannot
    // be reopened by changing the display status.
    repeat.atrio_purchase_capi_due_at=new Date((h.now-1)*1000).toISOString();
    const res=await h.handlers['retry-failed-conversions'](new Request('https://fixture.invalid/retry',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({cron_secret:'synthetic-cron'}),
    }));
    assert.equal(res.status,200,await res.text());
    return repeat.purchase_status_capi;
  };
  Object.assign(repeat,{fn:'Otra',ln:'Persona'}); // Legacy rows copied the receipt holder.
  assert.equal(await retry(),'enviado');
  const replay=s.sent.at(-1).payload.data[0];
  assert.equal(replay.event_id,event.event_id);
  assert.equal(replay.event_time,event.event_time);
  assert.deepEqual(replay.user_data,event.user_data);
  checks++;
  repeat.created_at=new Date((h.now-60)*1000).toISOString();
  for(const invalid of [
    {atrio_id:other},{purchase_atrio_players_id:other},{atrio_client_id:other},
    {registration_atrio_players_id:other},{user_id:other},{landing_id:other},{currency:'USD'},
    {purchase_type:'repeat'},{purchase_event_time:null},{promo_code:aCode},{purchase_player_username:'another'},
  ]){
    const original=structuredClone(a);
    Object.assign(a,invalid);
    assert.equal(await retry(),'error',JSON.stringify(invalid));
    assert.equal(s.sent.length,3);
    for(const key of Object.keys(invalid))a[key]=original[key];
    checks++;
  }
  const firstAt=a.purchase_event_time;
  a.purchase_event_time=null;
  repeat.created_at=new Date((h.now-7300)*1000).toISOString();
  h.setAge(7300);
  const claims=repeat.atrio_purchase_capi_claims;
  assert.equal(await retry(),'error');
  assert.equal(repeat.repeat_anchor_due_at,new Date((h.now+7300+1800)*1000).toISOString());
  assert.equal(repeat.atrio_purchase_capi_claims,claims);
  assert.equal(s.sent.length,3);
  a.purchase_event_time=firstAt;
  assert.equal(await retry(),'error','the first date is not looked up again before the next deadline');
  h.setAge(7300+1800);
  assert.equal(await retry(),'enviado','an old Repeat with a valid date remains eligible');
  assert.equal(repeat.repeat_anchor_due_at,null);
  assert.equal(s.sent.length,4);
  assert.equal(s.sent.at(-1).payload.data[0].event_id,event.event_id);
  assert.equal(s.sent.at(-1).payload.data[0].event_time,event.event_time);
  h.setAge(0);
  checks++;
}
for(const onlyAds of [true,false]){
 const {s,a}=fixture();const before=structuredClone(a),ctx={};
 const res=await h.api.handleLead(s.db,input('LEAD',bCode,'new-B'),landing(s),{...h.config,send_lead_capi:true,meta_ads_only_capi:onlyAds},[{...h.config,pixel_id:'19000002'}],ctx);
 assert.equal(res.status,200);const b=s.tables.conversions.find(x=>x.promo_code===bCode);assert.ok(b);
 for(const field of ['fbc','fbp','pixel_id','meta_pixel_id','client_ip','agent_user','form_email']) assert.ok(!b[field],`unmatched B cannot borrow ${field}`);
 assert.notEqual(b.external_id,a.external_id);assert.equal(b.from_meta_ads,false);
 assert.ok(!b.pixel_attribution_conversion_id);assert.equal(b.estado,'lead');assert.ok(b.lead_event_id);
 assert.deepEqual(a,before,'A stays intact');assert.equal(s.sent.length,0,'unattributed B cannot invent a configured pixel');
 const cfg={...h.config,send_lead_capi:true,meta_ads_only_capi:onlyAds},pixels=[{...h.config,pixel_id:'19000002'}];
 const duplicate=await h.api.handleLead(s.db,input('LEAD',bCode,'new-B'),landing(s),cfg,pixels,{});
 assert.equal(duplicate.status,200);assert.equal(s.tables.conversions.filter(x=>x.promo_code===bCode).length,1);
 const purchase=await h.api.handlePurchase(s.db,{...input('PURCHASE',bCode,'purchase-B'),amount:1000,transaction_id:'purchase-B'},landing(s),cfg,pixels,{});
 assert.equal(purchase.status,200);assert.equal(b.estado,'purchase');assert.equal(b.promo_code,bCode);
 for(const field of ['fbc','fbp','client_ip','agent_user','form_email'])assert.ok(!b[field],`B purchase cannot borrow ${field} from A`);
 assert.deepEqual(a,before,'Later B purchase leaves A intact');checks++;
}
for(const destination of ['whatsapp','atrio']){
 const {s,a}=fixture();
 if(destination==='atrio')a.atrio_id='19000000-0000-4000-8000-000000000004';
 Object.assign(a,{estado:'purchase',purchase_event_id:'first-A',purchase_gerencia_id:1,purchase_event_time:h.now-550,lead_event_time:h.now-570});
 const b={...structuredClone(a),id:'19000000-0000-4000-8000-000000000099',promo_code:bCode,
  contact_event_id:'contact-B',contact_event_time:h.now-400,lead_event_id:'lead-B',lead_event_time:h.now-150,
  purchase_event_id:'first-B',purchase_event_time:h.now-100,created_at:new Date((h.now-400)*1000).toISOString(),
  fbc:`fb.1.${(h.now-1000)*1000}.CampaignB`,fbp:`fb.1.${(h.now-1000)*1000}.22222222`,
  client_ip:'192.0.2.20',agent_user:'Browser B',external_id:'identity-B',form_email:'b@example.invalid'};
 s.tables.conversions.push(b);const original=structuredClone(s.tables.conversions),ctx={};
 const p={...input('PURCHASE',aCode,'late-A-'+destination),amount:1000,transaction_id:'payment-A-'+destination,
  event_time:h.now-250,dateTime:new Date((h.now-250)*1000).toISOString(),
  ...(destination==='atrio'?{source_platform:'atrio',atrio_id:a.atrio_id}:{})};
 const res=await h.api.handlePurchase(s.db,p,landing(s),h.config,[],ctx);assert.equal(res.status,200);
 const repeat=s.tables.conversions.find(x=>!original.some(y=>y.id===x.id));assert.ok(repeat);assert.equal(repeat.promo_code,aCode);
 for(const field of ['fbc','fbp','client_ip','agent_user','external_id','form_email','landing_id','event_source_url'])assert.equal(repeat[field],a[field],`${destination}: ${field} belongs to A`);
 assert.equal(repeat.purchase_type,'repeat');assert.equal(repeat.purchase_event_time,h.now-250);
 assert.equal(s.sent.length,1);assert.equal(s.sent[0].payload.data[0].user_data.fbc,a.fbc);
 assert.deepEqual(s.tables.conversions.slice(0,2),original,'Both source journeys stay intact');checks++;
}
// One phone can own separate casino accounts at two agencies of the same operator.
for (const { playerUsername, singlePixel } of [
  { playerUsername: 'ana_casino', singlePixel: false },
  { playerUsername: '00000001', singlePixel: false },
  { playerUsername: 'ana_casino', singlePixel: true },
]) {
  const { s, a } = fixture();
  s.tables.conversion_journey_starts = [];
  const directoryBot = (agencyId, managerId) => ({
    owner_id: 55, platform: 5, channel: 'whatsapp', agency_id: agencyId, manager_id: managerId,
  });
  s.tables.gerencias[0].pbadmin_bots = [directoryBot(147, 635)];
  s.tables.gerencias.push({
    id: 2, user_id: h.owner, gerencia_id: 148, workspace_currency: 'ARS', source_type: 'pbadmin',
    pbadmin_bots: [directoryBot(148, 636)],
  });
  const first = {
    ...input('PURCHASE', aCode, 'purchase-A'),
    player_username: playerUsername, event_time: h.now - 300,
  };
  Object.assign(a, {
    estado: 'purchase', purchase_event_id: first.action_event_id, purchase_event_time: first.event_time,
    purchase_type: 'first', purchase_status_capi: 'enviado', purchase_gerencia_id: 1,
    purchase_agency_id: '147', purchase_player_username: playerUsername, test_event_code: '',
    purchase_payload_raw: JSON.stringify(first),
  });
  const before = structuredClone(a);
  const next = {
    ...input('PURCHASE', '', 'purchase-B'), player_username: playerUsername,
    agency_id: 148, manager_id: 636, amount: 1000, transaction_id: 'payment-B',
  };
  const ctx = {};
  const config = { ...h.config, meta_ads_only_capi: true };
  const pixels = singlePixel ? [config] : [config, { ...config, pixel_id: '19000002' }];
  const response = await h.api.handlePurchase(s.db, next, landing(s), config, pixels, ctx);
  assert.equal(response.status, 200);
  const b = s.tables.conversions.find(row => row.id === ctx.conversionId);
  assert.ok(b?.purchase_event_id, 'The receiving agency keeps its purchase');
  assert.equal(b.purchase_gerencia_id, 2);
  assert.notEqual(b.id, a.id);
  assert.deepEqual(s.tables.conversions.find(row => row.id === a.id), before);
  assert.equal(b.purchase_type, 'first', 'The first payment at B is first at B');
  for (const key of ['promo_code', 'fbc', 'fbp']) {
    assert.ok(!b[key], `Agency B must not inherit ${key} from agency A`);
  }
  if (!singlePixel) {
    assert.ok(!b.pixel_id && !b.meta_pixel_id, 'Multiple configured destinations require evidence for B');
  }
  assert.notEqual(b.from_meta_ads, true);
  assert.notEqual(b.pixel_attribution_conversion_id, a.id);
  assert.notEqual(b.purchase_attribution_conversion_id, a.id);
  assert.equal(s.sent.length, 0, 'No advertising evidence for the receiving account');
  checks++;
}
// Exercise both receiver formats with shared phones, new campaigns and older accounts.
async function pay(s, player, id, { simple = false, promo = "", phone = "00000001", agency = 147, config = h.config, time = h.now - 100 } = {}) {
  const ctx = {};
  const payload = { ...input("PURCHASE", promo, id), event_time: time, dateTime: new Date(time * 1000).toISOString(), agency_id: agency, phone, player_username: player, amount: 1000, transaction_id: id };
  const handler = simple ? h.api.handleSimplePurchase : h.api.handlePurchase;
  const res = await handler(s.db, payload, landing(s), config, [config], ctx);
  assert.equal(res.status, 200, await res.text());
  const row = s.tables.conversions.find(row => row.id === ctx.conversionId);
  assert.ok(row?.purchase_event_id);
  return row;
}
for (const simple of [false, true]) {
  const { s, a } = fixture();
  Object.assign(a, { estado: "purchase", purchase_gerencia_id: 1, purchase_player_username: "ana", purchase_type: "first",
    purchase_event_id: "old-A", purchase_event_time: h.now - 400, test_event_code: "" });
  const original = structuredClone(a);
  const distinct = await pay(s, "otra_ana", "other-account", { simple });
  assert.equal(distinct.purchase_type, "first");
  for (const field of ["fbc", "fbp", "promo_code"]) assert.ok(!distinct[field], "Other account cannot supply " + field);
  const again = await pay(s, "otra_ana", "same-account", { simple, phone: "00000003" });
  assert.equal(again.purchase_type, "repeat", "Account and agency survive a changed phone");
  const receiver = await pay(s, "00000001", "placeholder", { simple });
  assert.equal(receiver.purchase_type, "repeat", "A placeholder uses phone history inside its own agency");
  s.tables.gerencias.push({ id: 2, user_id: h.owner, gerencia_id: 148, workspace_currency: "ARS", source_type: "pbadmin" });
  const otherAgency = await pay(s, "00000001", "other-agency", { simple, agency: 148 });
  assert.equal(otherAgency.purchase_type, "first");
  assert.deepEqual(s.tables.conversions.find(row => row.id === a.id), original);
  checks += 4;
}
{
  const { s, a } = fixture();
  Object.assign(a, { estado: "purchase", purchase_gerencia_id: 1, purchase_player_username: "ana", purchase_event_id: "old-A",
    purchase_type: "first", purchase_event_time: h.now - 420, test_event_code: "" });
  s.tables.conversions.push({
    ...a, id: "19000000-0000-4000-8000-000000000080", promo_code: "OLD-123456789012",
    purchase_gerencia_id: 2, purchase_event_time: h.now - 60 * 86400, created_at: new Date((h.now - 60 * 86400) * 1000).toISOString(),
  });
  const original = structuredClone(a);
  const campaign = { ...a, id: "19000000-0000-4000-8000-000000000098", estado: "lead", promo_code: bCode, lead_event_id: "lead-B",
    purchase_event_id: "", purchase_event_time: null, purchase_type: null, purchase_player_username: "", purchase_gerencia_id: null,
    contact_event_time: h.now - 360, fbc: `fb.1.${(h.now-360)*1000}.CampaignB`,
    created_at: new Date((h.now - 360)*1000).toISOString() };
  s.tables.conversions.push(campaign);
  const attributed = await pay(s, "ana", "promo-B", { promo: bCode });
  assert.equal(attributed.id, campaign.id);
  assert.equal(attributed.purchase_starts_legacy_journey, true);
  assert.equal(attributed.purchase_journey_start_id, campaign.id);
  assert.equal(attributed.purchase_type, "first", "The new campaign owns its own first even for an established casino account");
  assert.equal(attributed.fbc, campaign.fbc);
  assert.equal(s.sent.length, 1);
  assert.equal(s.sent[0].payload.data[0].custom_data.purchase_type, "first");
  assert.equal(s.sent[0].payload.data[0].user_data.fbc, campaign.fbc);
  const conflicting = await pay(s, "otra_ana", "wrong-owner-promo", { promo: aCode });
  assert.equal(conflicting.purchase_type, "first");
  assert.ok(!conflicting.fbc && !conflicting.promo_code, "Known account cannot inherit another account's used promo");
  assert.deepEqual(s.tables.conversions.find(row => row.id === a.id), original);
  checks += 2;
}
for (const promo of [aCode, ""]) {
  const { s, a } = fixture();
  const prior = { ...a, id: "19000000-0000-4000-8000-000000000088", estado: "purchase",
    purchase_event_id: "older-payment", purchase_type: "first", purchase_gerencia_id: 1, promo_code: bCode,
    purchase_event_time: h.now - 700, created_at: new Date((h.now - 780) * 1000).toISOString() };
  s.tables.conversions.push(prior);
  const payment = await pay(s, "00000001", "legacy-new-promo", { promo });
  assert.equal(payment.id, a.id);
  assert.equal(payment.purchase_type, "first", "An identifiable new campaign preserves the legacy journey rule");
  assert.equal(payment.purchase_starts_legacy_journey, true);
  checks++;
}
{
  const { s, a } = fixture();
  a.promo_code = "";
  const payment = await pay(s, "00000001", "legacy-ordinary-lead");
  assert.equal(payment.id, a.id);
  assert.equal(payment.purchase_type, "first");
  assert.equal(payment.purchase_starts_legacy_journey, false, "An ordinary lead cannot bypass serialized purchase history");
  checks++;
}
for (const scenario of ["open-lead", "created-first", "created-repeat", "simple"]) {
  const { s, a } = fixture();
  const priorPurchase = scenario === "created-repeat" || scenario === "simple";
  Object.assign(a, { lead_player_username: "name-from-lead", registration_player_username: "name-from-registration" });
  if (priorPurchase) Object.assign(a, {
    estado: "purchase", purchase_type: "first", purchase_event_id: "older-payment", purchase_event_time: h.now - 300,
    purchase_gerencia_id: 1, purchase_player_username: "name-on-older-payment", purchase_status_capi: "enviado",
  });
  if (scenario === "created-first") a.estado = "contact";
  const original = structuredClone(a);
  const result = await pay(s, undefined, "unnamed-payment", { simple: scenario === "simple", promo: scenario === "open-lead" ? aCode : "" });
  assert.equal(result.purchase_type, priorPurchase ? "repeat" : "first");
  assert.equal(result.purchase_player_username, "", scenario + ": the payment did not identify a casino account");
  assert.equal(JSON.parse(result.purchase_payload_raw).player_username, undefined);
  assert.equal(result.purchase_attribution_conversion_id, a.id, "The source journey was found");
  if (scenario === "open-lead") {
    assert.equal(result.id, a.id);
    assert.equal(result.lead_player_username, original.lead_player_username);
    assert.equal(result.registration_player_username, original.registration_player_username);
    assert.equal(result.purchase_starts_legacy_journey, true);
  } else {
    assert.notEqual(result.id, a.id);
    assert.deepEqual(s.tables.conversions.find(row => row.id === a.id), original);
  }
  if (priorPurchase) {
    assert.equal(result.purchase_status_capi, "enviado", "Phone history anchors the first attempt even when the registration name differs");
    result.purchase_status_capi = "error";
    assert.equal((await retry(s)).custom_data.purchase_type, "repeat", "The retry uses the same phone scope");
  }
  checks++;
}
for (const simple of [false, true]) {
  const {s, a} = fixture();
  const previous = await pay(s, undefined, "phone-first", {promo: aCode, time: h.now-200});
  const result = await pay(s, "known-later", "identified-after-phone", {simple});
  assert.equal(result.purchase_type, "repeat");
  assert.equal(result.purchase_journey_start_id, previous.id);
  assert.equal(result.purchase_status_capi, "enviado");
  assert.equal(s.sent.at(-1).payload.data[0].custom_data.purchase_type, "repeat");
  assert.equal(a.purchase_player_username, "");
  result.purchase_status_capi = "error";
  assert.equal((await retry(s)).custom_data.purchase_type, "repeat");
  checks++;
}
{
  const {s, a} = fixture();
  await pay(s, "ana", "paid-at-A", {promo:aCode, time:h.now-440});
  const b = { ...structuredClone(a), id: "19000000-0000-4000-8000-000000000077", estado: "contact", promo_code:bCode,
    contact_event_id: "cta-B", contact_event_time:h.now-320, purchase_type:null, purchase_event_id:"", purchase_event_time:null,
    purchase_journey_start_id:null, purchase_player_username:"", purchase_gerencia_id:null, lead_event_id:"", lead_event_time:null,
    created_at:new Date((h.now-320)*1000).toISOString(), fbc:`fb.1.${(h.now-320)*1000}.CampaignB` };
  s.tables.conversions.push(b);
  const concurrent = await Promise.all(["paid-at-B", "second-at-B"].map(id=>pay(s, "ana", id, {promo:bCode,time:h.now-200})));
  assert.deepEqual(concurrent.map(row=>row.purchase_type).sort(),["first","repeat"]);
  for (const row of concurrent) assert.equal(row.purchase_journey_start_id,b.id);
  const againA = await pay(s, "ana", "back-to-A", {promo:aCode,time:h.now-250});
  assert.equal(againA.purchase_type,"repeat");
  assert.equal(againA.purchase_journey_start_id,a.id);
  assert.equal(againA.fbc,a.fbc);
  againA.created_at = new Date((h.now + 1)*1000).toISOString();
  const current = await pay(s, "ana", "no-code-follows-B", {time:h.now-90});
  assert.equal(current.purchase_journey_start_id,b.id,"An older payment delivered late cannot displace the more recent B journey");
  assert.equal(current.fbc,b.fbc);
  checks += 3;
}
// A historical root can have its agency only in its acquisition evidence.
{
  const {s, a} = fixture();
  s.tables.conversions_pixel_configs.push({...h.config,is_default:true});
  Object.assign(a, {estado:"purchase", purchase_type:"repeat", purchase_event_id:"legacy-original-payment", purchase_event_time:h.now-300,
    purchase_player_username:"ana", purchase_gerencia_id:null, lead_gerencia_id:9, purchase_status_capi:"enviado"});
  const derived = { ...a, id:"19000000-0000-4000-8000-000000000089", contact_event_id:"", lead_event_id:"", registration_event_id:"",
    created_at:new Date((h.now - 60 * 86400)*1000).toISOString(), purchase_event_time:h.now-60*86400 };
  s.tables.conversions.unshift(derived);
  const repeat = await pay(s,"ana","old-root-reused",{promo:aCode});
  assert.equal(repeat.purchase_type,"repeat");
  assert.equal(repeat.purchase_journey_start_id,a.id,"Original CTA is the root even if it was historically called repeat");
  assert.equal(repeat.purchase_status_capi,"enviado");
  repeat.purchase_status_capi="error";
  assert.equal((await retry(s)).custom_data.purchase_type,"repeat");
  const sends=s.sent.length;
  a.assigned_gerencia_id=8;
  repeat.purchase_status_capi="error";
  const res=await h.handlers["retry-failed-conversions"](new Request("https://database.example.invalid/retry",{
    method:"POST",body:JSON.stringify({cron_secret:"synthetic-cron"}),headers:{"Content-Type":"application/json"},
  }));
  assert.equal(res.status,200);
  assert.equal(s.sent.length,sends,"A root owned by a different agency cannot validate the repeat window");
  checks+=2;
}
{
  const {s, a} = fixture();
  await pay(s,undefined,"old-phone",{promo:aCode,time:h.now-300});
  await pay(s,"linked-login","account-on-old-phone",{time:h.now-200});
  for(const promo of ["",aCode]){
    const third=await pay(s,"linked-login","changed-phone-"+(promo||"implicit"),{phone:"00000003",promo});
    assert.equal(third.purchase_type,"repeat");
    assert.equal(third.purchase_journey_start_id,a.id);
    assert.equal(third.purchase_status_capi,"enviado","A confirmed same-account payment links the old phone to the campaign");
    third.purchase_status_capi="error";
    assert.equal((await retry(s)).custom_data.purchase_type,"repeat");
  }
  checks+=2;
}
{
  const {s, a}=fixture();
  const id="19000000-0000-4000-8000-000000000090";
  await pay(s,"ana","pre-cloud-payment",{promo:aCode,time:h.now-310});
  s.tables.whatsapp_cloud_api_configs.push({id:"config-B",user_id:h.owner,workspace_currency:"ARS",phone_number_id:"business-B"});
  s.tables.whatsapp_cloud_api_contacts=[{id:"contact-B",user_id:h.owner,wa_id:a.phone,profile_name:"Ana",first_message_at:new Date((h.now-260)*1000).toISOString()}];
  s.tables.whatsapp_cloud_api_assignments.push({id,user_id:h.owner,promo_code:bCode,config_id:"config-B",contact_id:"contact-B",
    assigned_phone:"00000002", assigned_gerencia_id:1, created_at:new Date((h.now-250)*1000).toISOString()});
  const early=await pay(s,"ana","before-assignment",{promo:bCode,time:h.now-275});
  assert.notEqual(early.purchase_journey_start_id,id,"A future assignment cannot justify an earlier payment");
  assert.equal(early.promo_code,aCode);
  const payments=await Promise.all(["first-cloud","second-cloud"].map(op=>pay(s,"ana",op,{promo:bCode})));
  assert.deepEqual(payments.map(row=>row.purchase_type).sort(),["first","repeat"]);
  assert.equal(new Set(payments.map(row=>row.id)).size,2);
  assert.equal(s.tables.whatsapp_cloud_api_assignments[0].conversion_id,id);
  assert.equal(s.tables.conversions.find(row=>row.id===id).purchase_type,"first");
  for(const row of payments) {
    assert.equal(row.promo_code,bCode);
    assert.equal(row.purchase_journey_start_id,id);
  }
  checks++;
}
{
  const {s,a}=fixture();
  await pay(s,"ana","deleted-root",{promo:aCode,time:h.now-340});
  const intermediate=await pay(s,"ana","surviving-repeat",{promo:aCode,time:h.now-200});
  s.tables.conversions=s.tables.conversions.filter(row=>row.id!==a.id);
  intermediate.purchase_journey_start_id=null;
  const next=await pay(s,"ana","after-purge",{time:h.now-80});
  assert.equal(next.purchase_type,"repeat");
  assert.equal(next.purchase_journey_start_id,null,"A copy of a campaign code does not recreate a deleted root");
  checks++;
}
{
  const {s,a}=fixture();
  await pay(s,"ana","previous-campaign",{promo:aCode,time:h.now-400});
  const contact={...a,id:"19000000-0000-4000-8000-000000000070",promo_code:bCode,estado:"contact",source_platform:"whatsapp_cloud_api",
    contact_event_id:"wa-new-cta",contact_event_time:h.now-250,lead_event_id:"",purchase_event_id:"",purchase_event_time:null,purchase_journey_start_id:null,
    purchase_gerencia_id:null,purchase_type:null,created_at:new Date((h.now-250)*1000).toISOString()};
  s.tables.conversions.push(contact);
  const paid=await pay(s,"ana","no-code-cloud-contact",{time:h.now-100});
  assert.equal(paid.id,contact.id);
  assert.equal(paid.purchase_type,"first");
  assert.equal(paid.purchase_journey_start_id,contact.id,"A verified new receiver Contact starts its own journey without an intervening Lead");
  checks++;
}
for(const simple of [true,false]){
  const {s,a}=fixture();
  a.currency="USD";
  const local=await pay(s,"ana","other-workspace",{simple});
  assert.equal(local.currency,"ARS");
  assert.equal(local.purchase_type,"first");
  assert.notEqual(local.id,a.id);
  assert.ok(!local.purchase_journey_start_id && !local.fbc,"A receiver's lookup cannot use a Lead from another currency");
  checks++;
}
// WhatsApp can also receive the repeat before the first payment is visible.
// Simulate the gap at dispatch, then recover using the original event identity.
for (const expired of [false,true]) {
  const {s}=fixture();
  const first=await pay(s,"ana","wa-first",{promo:aCode,time:h.now-200});
  const repeat=await pay(s,"ana","wa-repeat");
  assert.equal(repeat.purchase_type,"repeat");
  assert.equal(repeat.atrio_purchase_capi_claims,undefined);
  s.tables.conversions.splice(s.tables.conversions.indexOf(first),1);
  s.sent.length=0;
  repeat.purchase_status_capi="";
  const pixels=[{...h.config,is_default:true}];
  s.tables.conversions_pixel_configs=pixels;
  h.setAge(8*3600);
  const initial=()=>h.api.sendToMetaCAPI(s.db,h.config,pixels,repeat,repeat.id,"Purchase",repeat.purchase_event_id,
    repeat.purchase_event_time,{value:1000,currency:"ARS",purchase_type:"repeat"});
  await initial();
  assert.equal(repeat.purchase_status_capi,"error");
  assert.equal(repeat.repeat_anchor_due_at,new Date((h.now+10*3600)*1000).toISOString());
  const scheduled=()=>s.tables.conversion_logs.filter(log=>log.conversion_id===repeat.id && log.detail?.includes('"retry_at"'));
  assert.equal(scheduled().length,1);
  h.setAge(8*3600+60);
  await initial();
  assert.equal(scheduled().length,1,"a rejected initial update must not log a second schedule");
  const cron=async()=>{
    const res=await h.handlers["retry-failed-conversions"](new Request("https://fixture.invalid/cron",{
      method:"POST",body:JSON.stringify({cron_secret:"synthetic-cron"}),headers:{"Content-Type":"application/json"},
    }));
    assert.equal(res.status,200,await res.text());
  };
  s.tables.conversions.push(first);
  await cron();
  assert.equal(s.sent.length,0,"restoring the first payment cannot bypass the next check");
  s.tables.conversions.splice(s.tables.conversions.indexOf(first),1);
  h.setAge(10*3600);
  await Promise.all([cron(),cron()]);
  const nextCheck=new Date((h.now+12*3600)*1000).toISOString();
  const updates=s.updates.filter(u=>u.value.repeat_anchor_due_at===nextCheck);
  assert.equal(updates.length,2,"both cron workers prepared the same stale row");
  assert.equal(updates.filter(u=>u.ids.includes(repeat.id)).length,1);
  assert.equal(scheduled().length,2,"only the winner may log a new schedule");
  assert.equal(repeat.repeat_anchor_due_at,nextCheck);
  assert.equal(JSON.parse(scheduled().at(-1).detail).retry_at,nextCheck);
  assert.equal(s.sent.length,0);
  s.tables.conversions.push(first);
  h.setAge(expired ? 7*86400 : 12*3600);
  if(expired)s.tables.conversions_config=[];
  await cron();
  await cron();
  assert.equal(repeat.purchase_status_capi,expired?"skipped_repeat_missing_first_time":"enviado");
  if(expired){
    assert.match(repeat.observaciones,/VENCIÓ EL PLAZO DE ENVÍO/);
    assert.doesNotMatch(repeat.observaciones,/SIN FECHA VERIFICABLE/);
  }
  assert.equal(repeat.repeat_anchor_due_at,null);
  assert.equal(repeat.atrio_purchase_capi_claims,undefined);
  assert.equal(s.sent.length,expired?0:1);
  if(!expired){
    const event=s.sent[0].payload.data[0];
    assert.equal(event.event_time,h.now-100);
    assert.equal(event.event_id,repeat.purchase_event_id);
  }
  h.setAge(0);
  checks++;
}
async function retry(s) {
  const before = s.sent.length;
  const res = await h.handlers["retry-failed-conversions"](new Request("https://database.example.invalid/retry", {
    method: "POST", body: JSON.stringify({ cron_secret: "synthetic-cron" }), headers: { "Content-Type": "application/json" },
  }));
  assert.equal(res.status, 200, await res.text());
  assert.equal(s.sent.length, before + 1, JSON.stringify(s.diagnostics));
  return s.sent.at(-1).payload.data[0];
}
{
  const { s, a } = fixture();
  const old = { ...a, estado: "purchase", purchase_player_username: "ana", purchase_type: "first", purchase_status_capi: "enviado",
    purchase_event_id: "old-A", purchase_gerencia_id: 2, purchase_event_time: h.now - 60 * 86400,
    id: "19000000-0000-4000-8000-000000000081", promo_code: "OLD-123456789012",
    created_at: new Date((h.now - 60 * 86400) * 1000).toISOString() };
  s.tables.conversions.push(old);
  const first = await pay(s, "ana", "my-first", { promo: aCode });
  assert.equal(first.purchase_type, "first");
  first.purchase_type = null;
  first.purchase_status_capi = "error";
  assert.equal((await retry(s)).custom_data.purchase_type, "first", "Retry cannot count a different agency's purchase");
  first.purchase_type = "first";
  const repeated = await pay(s, "ana", "my-second", { promo: aCode });
  assert.equal(repeated.purchase_type, "repeat");
  assert.equal(repeated.purchase_status_capi, "enviado", "The other agency's expired window cannot block initial delivery");
  repeated.purchase_status_capi = "error";
  assert.equal((await retry(s)).custom_data.purchase_type, "repeat", "Retry window uses the same tenant/currency/agency/account as ingestion");
  checks += 2;
}
{
  const { s } = fixture();
  const payments = await Promise.all(["race-1", "race-2", "race-3"].map(id => pay(s, "ana", id, { promo: aCode })));
  assert.equal(new Set(payments.map(row => row.id)).size, 3, "Concurrent payments targeting the same lead all survive");
  assert.deepEqual(payments.map(row => row.purchase_type).sort(), ["first", "repeat", "repeat"]);
  assert.equal(new Set(s.sent.map(receipt => receipt.payload.data[0].event_id)).size, 3);
  assert.equal(s.claims.size, 3);
  checks++;
}
// Legacy counting can use the phone even when the receiver cannot prove an agency.
// Attribution must independently verify the actual root, including through a derived row.
for (const simple of [false, true]) {
  for (const conflict of ["direct username", "root username", "root phone", "root agency", "compatible"]) {
    const {s, a} = fixture();
    Object.assign(a, {estado:"purchase", purchase_event_id:"historical-first", purchase_type:"first",
      purchase_player_username: conflict.includes("username") ? "other-login" : "",
      phone: conflict === "root phone" ? "00000003" : "00000001",
      purchase_gerencia_id: conflict === "root agency" ? 2 : 1, purchase_event_time:h.now-300,
      pixel_id:"19000002", meta_pixel_id:"19000002", purchase_status_capi:"enviado"});
    const saved=structuredClone(a);
    if (conflict !== "direct username") {
      s.tables.conversions.push({...a,id:"19000000-0000-4000-8000-000000000082",phone:"00000001",
        purchase_gerencia_id:1,purchase_player_username:"",purchase_journey_start_id:a.id,
        purchase_type:"repeat",contact_event_id:"",lead_event_id:"",registration_event_id:"",
        purchase_event_time:h.now-180,created_at:new Date((h.now-180)*1000).toISOString()});
    }
    const id="without-agency-"+conflict;
    const options={simple,agency:""};
    const purchased=await pay(s,"current-login",id,options);
    assert.equal(purchased.purchase_gerencia_id,null);
    assert.equal(purchased.purchase_type,"repeat","The old phone/workspace counter still counts the payment");
    if (conflict === "compatible") {
      assert.equal(purchased.purchase_journey_start_id,a.id,"An established matching phone keeps its compatible journey");
      assert.equal(purchased.fbc,a.fbc);
    } else {
      assert.equal(purchased.purchase_journey_start_id,null,conflict);
      assert.notEqual(purchased.meta_pixel_id,a.meta_pixel_id);
      assert.notEqual(purchased.pixel_attribution_conversion_id,a.id);
      assert.ok(!purchased.fbc && !purchased.fbp && !purchased.promo_code && !purchased.from_meta_ads,conflict);
      assert.equal(s.sent.length,0);
      purchased.purchase_status_capi="error";
      const retried=await h.handlers["retry-failed-conversions"](new Request("https://database.example.invalid/retry",{
        method:"POST",body:JSON.stringify({cron_secret:"synthetic-cron"}),headers:{"Content-Type":"application/json"},
      }));
      assert.equal(retried.status,200);
      assert.equal(s.sent.length,0,"A CAPI retry cannot resurrect the rejected advertising context");
      assert.equal(s.tables.conversions.filter(row=>row.purchase_event_id===purchased.purchase_event_id).length,1);
      assert.deepEqual(s.tables.conversions.find(row=>row.id===a.id),saved);
    }
    checks++;
  }
}
for (const [stored, suggested, expected] of [["repeat", "first", "repeat"], ["first", "repeat", "first"], [null, "repeat", "repeat"]]) {
  const { s, a } = fixture();
  const cfg = { ...h.config, repeat_purchase_capi_window_days: null };
  Object.assign(a, { estado: "purchase", purchase_type: stored, purchase_event_id: "scope", purchase_event_time: h.now - 100 });
  const ok = await h.api.sendToMetaCAPI(s.db, cfg, [], a, a.id, "Purchase", a.purchase_event_id,
    a.purchase_event_time, { value: 1000, currency: "ARS", purchase_type: suggested });
  assert.equal(ok, true);
  assert.equal(s.sent.length, 1);
  assert.equal(s.sent[0].payload.data[0].custom_data.purchase_type, expected, "The committed type takes precedence; old unclassified rows use the caller's suggestion");
  checks++;
}
console.log(`PASS ${checks} actual-handler journey context scenarios`);
