// Exercise the same synthetic handler harness as check-meta-receipts.mjs.
// Graph never leaves the VM. --postgres adds a local PostgreSQL + PostgREST race.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { command, delay } from './phase0/local-runtime.mjs';
import { localApi } from './phase0/local-api.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const source=readFileSync(new URL('./check-meta-receipts.mjs',import.meta.url),'utf8');
const boundary=source.indexOf('const cases = [');
assert.ok(boundary>0);
const setup=source.slice(0,boundary)
  .replace("let setup = fixtureSource.slice(0, boundary)", `let setup = fixtureSource.slice(0, boundary)
    .replace("current.sent.push({ url:", "current.sent.push({ refreshed: url.searchParams.get('access_token')==='refreshed-synthetic-token', url:")`)
  .replace("const root = fileURLToPath(new URL('../', import.meta.url));",`const root = ${JSON.stringify(root)};`)
  .replace('export const harness={api,', "export const harness={...load(path.join(root,'supabase/functions/conversions/atrio_purchase_delivery.ts')),api,")
  +'\nexport {h};';
const {h}=await import('data:text/javascript;base64,'+Buffer.from(setup).toString('base64'));
const now=h.now*1000;
const iso=minutes=>new Date(now+minutes*60_000).toISOString();
const failed={status:400,raw:'{"error":{"code":100}}'};
const uncertain={status:200,raw:'{"events_received":0}'};
const transient={status:503,raw:'{"error":{"is_transient":true}}'};
const accepted={status:200,raw:'{"events_received":1}'};
function fixture(response){
  const s=h.fixture('rey_de_ases'), row=s.tables.conversions[0];
  h.activate(s);
  s.response=response;
  Object.assign(row,{phone:'',purchase_event_id:'stable-purchase',purchase_event_time:h.now-120,
    purchase_atrio_id:row.atrio_id,purchase_atrio_players_id:'19000000-0000-4000-8000-000000000005',
    purchase_payload_raw:JSON.stringify({action:'PURCHASE',emitter_platform:'atrio',source_platform:'atrio'}),
    purchase_type:'first',valor:1000,estado:'purchase'});
  const send=()=>h.api.sendToMetaCAPI(s.db,h.config,[],row,row.id,'Purchase',row.purchase_event_id,
    row.purchase_event_time,{value:1000,currency:'ARS',purchase_type:'first'});
  const cron=async()=>{
    const response=await h.handlers['retry-failed-conversions'](new Request('https://fixture.invalid/retry',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({cron_secret:'synthetic-cron'}),
    }));
    assert.equal(response.status,200,await response.text());
  };
  return {s,row,send,cron};
}

{
  const {s,row,send,cron}=fixture(failed);
  await send();await cron();await send();
  assert.equal(s.sent.length,1);
  assert.equal(row.purchase_status_capi,'error');
  assert.equal(row.atrio_purchase_capi_claims,1);
  assert.equal(row.atrio_purchase_capi_due_at,null);
}
{
  for(const code of [190,102,10,200,299]){
    const {s,row,send,cron}=fixture({status:403,raw:JSON.stringify({error:{code}})});
    await send();await cron();await send();
    assert.equal(s.sent.length,1);
    assert.equal(row.atrio_purchase_capi_due_at,iso(15));
    row.atrio_purchase_capi_due_at=iso(-1);
    await Promise.all([cron(),cron()]);
    assert.equal(s.sent.length,2);
    assert.equal(row.atrio_purchase_capi_due_at,iso(45));
    s.tables.conversions_config=[{...h.config,meta_access_token:'refreshed-synthetic-token'}];
    s.response=accepted;
    row.atrio_purchase_capi_due_at=iso(-1);
    await Promise.all([cron(),cron()]);await cron();
    assert.equal(s.sent.length,3);
    assert.equal(row.atrio_purchase_capi_claims,3);
    assert.deepEqual(s.sent.map(e=>e.refreshed),[false,false,true]);
    assert.equal(row.atrio_purchase_capi_due_at,null);
    assert.equal(row.purchase_status_capi,'enviado');
    for(const entry of s.sent){
      assert.equal(entry.payload.data[0].event_id,row.purchase_event_id);
      assert.equal(entry.payload.data[0].event_time,row.purchase_event_time);
    }
  }
}
{
  const {s,row,send,cron}=fixture(uncertain);
  await send();
  assert.equal(s.sent.length,3);
  assert.equal(row.atrio_purchase_capi_due_at,iso(2));
  await cron();assert.equal(s.sent.length,3);
  s.response=transient;
  for(const [index,minutes] of [4,8,16,32,60,60,60,null].entries()){
    row.atrio_purchase_capi_due_at=iso(-1);
    await Promise.all([cron(),cron()]);
    assert.equal(row.atrio_purchase_capi_claims,index+2);
    assert.equal(s.sent.length,index+4);
    assert.equal(row.atrio_purchase_capi_due_at,minutes===null?null:iso(minutes));
  }
  s.response=accepted;
  await cron();
  assert.equal(s.sent.length,11); // 3 immediate tries, then 8 single attempts.
  for(const entry of s.sent){
    const [event]=entry.payload.data;
    assert.equal(event.action_source,'chat');
    assert.equal(event.event_id,row.purchase_event_id);
    assert.equal(event.event_time,row.purchase_event_time);
    assert.equal(event.user_data.ph,undefined);
  }
}
for(const final of [failed,accepted]){
  const {s,row,send,cron}=fixture(transient);
  await send();
  row.atrio_purchase_capi_due_at=iso(-1);
  const config=s.tables.conversions_config;
  s.tables.conversions_config=[];
  await cron();
  assert.equal(row.atrio_purchase_capi_claims,1);
  assert.equal(s.sent.length,3);
  s.tables.conversions_config=config;
  s.response=final;
  await cron();await cron();
  assert.equal(s.sent.length,4);
  assert.equal(row.atrio_purchase_capi_claims,2);
  assert.equal(row.atrio_purchase_capi_due_at,null);
  assert.equal(row.purchase_status_capi,final===failed?'error':'enviado');
}
{
  const {s,row,cron}=fixture(accepted);
  row.purchase_event_time=h.now-7*86400;
  await cron();
  assert.equal(s.sent.length,0);
  assert.equal(row.purchase_status_capi,'skipped_old_event_time');
}
{
  const {s,row,send,cron}=fixture(failed);
  row.purchase_payload_raw=JSON.stringify({action:'PURCHASE',bot_phone:'00000002'});
  await send();await cron();
  assert.equal(row.atrio_purchase_capi_claims,undefined);
  assert.equal(s.sent.length,2,'legacy WhatsApp replay remains separate even with a stored Atrio contact');
}
console.log('PASS Atrio Purchase bursts, deadlines, concurrent retries, cap, terminal errors, expiry, phone-free identity and WhatsApp isolation');

if(process.argv.includes('--postgres')){
  assert.ok(!process.env.DOCKER_HOST&&!process.env.DOCKER_CONTEXT);
  const docker=(...args)=>command('docker',args).trim();
  assert.match(docker('context','inspect','--format','{{.Endpoints.docker.Host}}'),/^(npipe|unix):\/\//);
  docker('image','inspect','--format','{{.Id}}','public.ecr.aws/supabase/postgrest:v14.1');
  const name='atrio-purchase-'+randomUUID().slice(0,8),password=randomUUID();
  let started=false,api;
  docker('network','create','--internal',name);
  try{
    docker('run','--detach','--rm','--pull=never','--name',name,'--network',name,
      '--env','POSTGRES_PASSWORD='+password,'--env','POSTGRES_DB=phase0','postgres:17-alpine');
    started=true;
    for(let i=0;;i++){
      try{docker('exec',name,'pg_isready','-h','127.0.0.1','-U','postgres');break;}
      catch(e){if(i>=60)throw e;await delay(300);}
    }
    const sql=input=>command('docker',['exec','-i',name,'psql','-XqAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','phase0'],{input}).trim();
    const {row}=fixture(accepted);
    sql(`create role anon; create role service_role;
      create table public.conversions(
        id uuid primary key, user_id uuid not null, estado text not null, purchase_event_id text not null,
        purchase_event_time bigint not null, purchase_status_capi text not null
      );
      grant usage on schema public to service_role;
      grant select, update on public.conversions to service_role;
      insert into public.conversions values ('${row.id}','${row.user_id}','purchase','stable-purchase',${row.purchase_event_time},'error');
      ${readFileSync(root+'supabase/migrations/20261224201000_atrio_purchase_meta_recovery.sql','utf8')}
      ${readFileSync(root+'supabase/migrations/20261225010000_repeat_purchase_anchor_recovery.sql','utf8')}`);
    api=await localApi({name,password},'service_role',row.user_id);
    const {createClient}=createRequire(root+'frontend/package.json')('@supabase/supabase-js');
    const db=createClient(api.url,api.jwt,{auth:{persistSession:false,autoRefreshToken:false},
      global:{fetch:(input,options)=>{
        const url=new URL(input);
        assert.equal(url.origin,api.url);
        // This disposable PostgREST has no Supabase gateway prefix.
        url.pathname=url.pathname.replace(/^\/rest\/v1\//,'/');
        return fetch(url,options);
      }},
    });
    const race=async snapshot=>{
      const winners=(await Promise.all(Array.from({length:5},()=>h.claimAtrioPurchase(
        db,snapshot,row.id,row.purchase_event_id,row.purchase_event_time,false)))).filter(Boolean);
      assert.equal(winners.length,1);
      return winners[0];
    };
    const visible=async()=>{
      const result=await db.from('conversions').select('id').or(h.duePurchaseFilter());
      assert.equal(result.error,null);return result.data.length;
    };
    assert.equal(await visible(),1);
    sql("update public.conversions set repeat_anchor_due_at=now()+interval '1 hour'");
    assert.equal(await visible(),0);
    assert.equal(await h.claimAtrioPurchase(db,row,row.id,row.purchase_event_id,row.purchase_event_time,false),null);
    sql("update public.conversions set repeat_anchor_due_at=now()-interval '1 minute'");
    assert.equal(await visible(),1);
    const due=await db.from('conversions').select('repeat_anchor_due_at').single();
    const lost=await race({...row,...due.data});
    assert.equal(sql("select repeat_anchor_due_at is null from public.conversions"),"t");
    assert.equal(await visible(),0);
    sql("update public.conversions set atrio_purchase_capi_due_at=now()-interval '1 day'");
    assert.equal(await visible(),1);
    const winner=await race({...row,atrio_purchase_capi_claims:1});
    await assert.rejects(lost.finish({purchase_status_capi:'enviado'},false),/acknowledgement/);
    await winner.finish({purchase_status_capi:'error'},false);
    assert.equal(await visible(),0);
    assert.equal(sql('select atrio_purchase_capi_claims,atrio_purchase_capi_due_at is null,purchase_status_capi from public.conversions'),'2|t|error');
    sql(`insert into public.conversions(id,user_id,estado,purchase_event_id,purchase_event_time,purchase_status_capi,repeat_anchor_due_at)
       select gen_random_uuid(),'${row.user_id}','purchase','next-'||n,${row.purchase_event_time}+n,'error',
         case when n <= 120 then now()+interval '1 hour' end from generate_series(1,121) n`);
    const queue=await db.from('conversions').select('purchase_event_id').or(h.duePurchaseFilter())
      .order('purchase_event_time').limit(100);
    assert.deepEqual(queue.data,[{purchase_event_id:'next-121'}],'deferred lookups must not hide the next actionable row');
    console.log('PASS PostgreSQL 17 + PostgREST: one winner out of five, dead worker recovery, stale acknowledgement rejected');
  } finally {
    try{api?.close();}finally{
      if(started)docker('rm','--force','--volumes',name);
      docker('network','rm',name);
    }
  }
}
