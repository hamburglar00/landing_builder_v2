import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { attachConversionCapiTraces } from "../lib/conversionCapiTrace";
import type { ConversionRow } from "../lib/conversionsDb";

const uuid = (n: number) => "d1321bea-3045-4d41-85bb-" + String(n).padStart(12, "0");
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const owner = uuid(100), other = uuid(101), admin = uuid(102), landing = uuid(103);
const first = uuid(1), later = uuid(2), repeat = uuid(3), foreign = uuid(4);
const visit = hash("one explicit visit"), account = uuid(5), lead = uuid(6);
let db: PGlite;
before(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create schema auth; create schema conversions_read;
    grant usage on schema conversions_read to authenticated;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.viewer',true),'')::uuid $$;
    create table public.profiles(id uuid primary key,role text);
    create table public.conversions(id uuid primary key, user_id uuid, landing_id uuid, purchase_type text,
      pixel_id text, meta_pixel_id text, promo_code text, created_at timestamptz, fbc text, conversation_started_event_id text);
    create table public.atrio_meta_journey_events(event_id text primary key,user_id uuid,landing_id uuid,
      pixel_id text,event_name text,event_time bigint,delivery_status text,http_status int,events_received int);
    create table public.conversion_inbox(id uuid primary key,conversion_id uuid,user_id uuid,action text,status text,
      mkt_username_requested_at timestamptz,mkt_username_sent_at timestamptz,action_event_id text);
    create table public.conversion_account_registrations(user_id uuid,landing_id uuid,promo_code text,provider_account_id uuid);
  `);
  const migration = new URL("../../supabase/migrations/20261204160520_conversion_capi_traces.sql", import.meta.url);
  await db.exec(await readFile(migration, "utf8"));
  await db.query("insert into profiles values ($1,'client'),($2,'client'),($3,'admin')",[owner,other,admin]);
  for (const [id, user, promo, kind] of [[first,owner,'PROMO-1','first'],[later,owner,'PROMO-2',null],
      [repeat,owner,'PROMO-1','repeat'],[foreign,other,'PROMO-1',null],[uuid(0),owner,'PROMO-0',null]]) {
    await db.query("insert into conversions values ($1,$2,$3,$4,'12345','',$5,'2026-11-27',$6,null,$7)",
      [id,user,landing,kind,promo,id===uuid(0)?'another-ad':'ad',visit]);
  }
  await db.query("insert into conversion_account_registrations values($1,$2,'PROMO-1',$3)",[owner,landing,account]);
  await db.query("insert into conversion_inbox values($1,$2,$3,'LEAD','processed','2026-11-27T01:00Z','2026-11-27T02:00Z','8863')",
    [lead,first,owner]);
  for (const [id, user, row, name, n] of [
    [visit,owner,null,'ViewContent',1],
    [hash(owner+':InitiateCheckout::'+account),owner,null,'InitiateCheckout',2],
    [hash('whatsapp-requested:'+owner+':'+lead),owner,null,'Lead',3],
    [hash('whatsapp-first_message:'+owner+':8863'),owner,null,'Lead',1],
    [hash('direct'),owner,first,'CompleteRegistration',3],
    [hash('unlinked visit'),owner,null,'ViewContent',5],
    [hash('incorrect owner'),other,first,'Lead',6],
    [hash('other'),other,foreign,'Lead',7],
  ]) {
    await db.query("insert into atrio_meta_journey_events(event_id,user_id,landing_id,pixel_id,event_name,event_time,delivery_status,conversion_id) values($1,$2,$3,'12345',$4,$5,'sent',$6)",
      [id,user,landing,name,n,row]);
  }
  await db.query("update atrio_meta_journey_events set source_milestone='username_sent', http_status=200, events_received=1, input_payload=$1::jsonb, request_payload=$2::jsonb,response_payload=$3::jsonb where conversion_id=$4",
    ['{"action":"PLAYER_USERNAME"}','{"data":[{"event_name":"CompleteRegistration"}]}','{"events_received":1}',first]);
  await db.query("update atrio_meta_journey_events set view_click_fingerprint=$1 where event_id=$2",
    [hash(owner+':'+landing+':ad'),visit]);
});
after(async () => db?.close());
type Evidence = {conversion_id:string; capi_traces: {event_name:string; source_milestone:string; input_payload:unknown; request_payload:unknown; response_payload:unknown}[]; mkt_username_requested_at:Date|null};
async function read(viewer: string, ids: string[]) {
  return db.transaction(async trx => {
    await trx.exec("set local role authenticated");
    await trx.query("select set_config('test.viewer',$1,true)",[viewer]);
    return (await trx.query<Evidence>("select * from public.read_conversion_capi_traces($1::uuid[])",[ids])).rows;
  });
}

test("recupera las cuatro rutas con identidad exacta, orden estable y JSON históricos desconocidos",async () => {
  const [row] = await read(owner,[first]);
  assert.deepEqual(row.capi_traces.map(t=>t.source_milestone),['landing_view','first_message','account_created','username_requested','username_sent']);
  assert.equal(row.capi_traces[1].input_payload,null);
  assert.equal(row.capi_traces[2].request_payload,null);
  assert.equal(row.capi_traces[2].response_payload,null);
  assert.deepEqual(row.capi_traces[4].input_payload,{action:'PLAYER_USERNAME'});
  assert.deepEqual(row.capi_traces[4].request_payload,{data:[{event_name:'CompleteRegistration'}]});
  assert.deepEqual(row.capi_traces[4].response_payload,{events_received:1});
  assert.equal(row.mkt_username_requested_at?.toISOString(),'2026-11-27T01:00:00.000Z');
});
test("no copia la visita entre CTA de la misma pestaña ni el alta a una recompra fuera de la página original",async()=>{
  const rows = await read(owner,[later,repeat,uuid(0)]);
  assert.equal(rows.length,3); assert.ok(rows.every(r=>r.capi_traces.length===0));
});
test("clientes, administradores, petición anónima y límite del lote",async()=>{
  assert.deepEqual((await read(owner,[first,foreign])).map(r=>r.conversion_id),[first]);
  assert.deepEqual(new Set((await read(admin,[first,foreign])).map(r=>r.conversion_id)),new Set([first,foreign]));
  assert.deepEqual(await read('',[first]),[]);
  assert.deepEqual(await read(admin,Array(101).fill(first)),[]);
  const privileges=await db.query<{ledger:boolean; anon_rpc:boolean}>(
    "select has_table_privilege('authenticated','public.atrio_meta_journey_events','select') ledger, has_function_privilege('anon','public.read_conversion_capi_traces(uuid[])','execute') anon_rpc");
  assert.deepEqual(privileges.rows,[{ledger:false,anon_rpc:false}]);
});
test("enriquece por lotes y mantiene orden, filas y los casos sin información",async()=>{
  const rows = Array.from({length:251},(_,i)=>({id:uuid(i)} as ConversionRow));
  const sizes:number[]=[];
  const result=await attachConversionCapiTraces(rows,async ids=>{
    sizes.push(ids.length);
    return ids.filter(id=>id!==rows[0].id).reverse().map(conversion_id=>({
      conversion_id,capi_traces:[],mkt_username_requested_at:null,mkt_username_sent_at:null,
    }));
  });
  assert.deepEqual(sizes,[100,100,51]);
  assert.deepEqual(result.map(r=>r.id),rows.map(r=>r.id));
  assert.equal(result[0].capi_traces,undefined); assert.deepEqual(result[1].capi_traces,[]);
});
