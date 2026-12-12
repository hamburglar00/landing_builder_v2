import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { selectedConversionEvent } from "../components/conversiones/conversionCapiColumns";
import { attachConversionCapiTraces, type MetaCapiTrace } from "../lib/conversionCapiTrace";
import type { ConversionRow } from "../lib/conversionsDb";

const uuid = (n: number) => "d1321bea-3045-4d41-85bb-" + String(n).padStart(12, "0");
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const owner = uuid(100), other = uuid(101), admin = uuid(102), landing = uuid(103);
const first = uuid(1), later = uuid(2), repeat = uuid(3), foreign = uuid(4);
const visit = hash("one explicit visit"), account = uuid(5), lead = uuid(6);
let db: PGlite;
before(async () => {
  db = new PGlite();
  await db.exec(await readFile(new URL("../../scripts/fixtures/conversion-trace.sql", import.meta.url), "utf8"));
  const migration = new URL("../../supabase/migrations/20261204160520_conversion_capi_traces.sql", import.meta.url);
  await db.exec(await readFile(migration, "utf8"));
  const omissions = new URL("../../supabase/migrations/20261206155145_whatsapp_milestone_capi_omissions.sql", import.meta.url);
  await db.exec(await readFile(omissions, "utf8"));
  const retries = new URL("../../supabase/migrations/20261206161338_whatsapp_capi_delivery_retries.sql", import.meta.url);
  await db.exec(await readFile(retries, "utf8"));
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
type Evidence = { conversion_id: string; capi_traces: MetaCapiTrace[]; mkt_username_requested_at: Date | null };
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
test("un hito omitido sin evento se lee solo desde su conversión autorizada", async () => {
  const eventId = hash("skipped request");
  await db.query(`insert into atrio_meta_journey_events(event_id,user_id,landing_id,pixel_id,event_name,
    event_time,delivery_status,conversion_id,source_milestone,response_payload)
    values ($1,$2,$3,'12345',null,15,'skipped',$4,'username_requested','{"reason":"milestone_not_mapped"}')`,
  [eventId, owner, landing, later]);
  try {
    const [row] = await read(owner, [later]);
    assert.equal(row.capi_traces[0].event_name, null);
    assert.deepEqual(row.capi_traces[0].response_payload, { reason: "milestone_not_mapped" });
    assert.deepEqual(await read(other, [later]), []);
    await assert.rejects(db.query("update atrio_meta_journey_events set delivery_status='pending' where event_id=$1", [eventId]),
      /atrio_meta_journey_events_attempt_shape_check/);
  } finally {
    await db.query("delete from atrio_meta_journey_events where event_id=$1", [eventId]);
  }
});
test("la RPC ordena el Lead omitido antes de un envío posterior aunque se guarde después", async () => {
  const registration = hash("sent registration");
  const omittedLead = hash("origin-filtered first message");
  await db.query(`insert into atrio_meta_journey_events(event_id,user_id,landing_id,pixel_id,event_name,
    event_time,delivery_status,conversion_id,source_milestone,response_payload)
    values ($1,$2,$3,'12345','CompleteRegistration',20,'sent',$4,'username_sent',null),
           ($5,$2,$3,'12345','Lead',10,'skipped',$4,'first_message','{"reason":"origin_filtered"}')`,
  [registration, owner, landing, later, omittedLead]);
  try {
    const [row] = await read(owner, [later]);
    assert.deepEqual(row.capi_traces.map(trace => [trace.event_id, trace.delivery_status]), [
      [omittedLead, "skipped"],
      [registration, "sent"],
    ]);
    assert.equal(selectedConversionEvent({ ...row, internal_events_version: 1, estado: "lead" }), "CompleteRegistration");
  } finally {
    await db.query("delete from atrio_meta_journey_events where event_id in ($1,$2)", [registration, omittedLead]);
  }
});

test("la cola admite una sola reserva por intento y mantiene privado el JSON preparado", async () => {
  const eventId = hash("queued request");
  await db.query(`insert into atrio_meta_journey_events(event_id,user_id,landing_id,pixel_id,event_name,
    event_time,conversion_id,source_milestone,whatsapp_delivery_payload,whatsapp_delivery_due_at)
    values ($1,$2,$3,'12345','InitiateCheckout',15,$4,'username_requested','{"body":{"data":[{"user_data":{"ph":["synthetic"]}}]}}',now())`,
  [eventId, owner, landing, later]);
  try {
    const claim = `update atrio_meta_journey_events set whatsapp_delivery_attempts=1, whatsapp_delivery_due_at=now()+interval '1 minute'
     where event_id=$1 and user_id=$2 and delivery_status='pending' and whatsapp_delivery_attempts=0
     and whatsapp_delivery_due_at<=now() returning event_id`;
    assert.equal((await db.query(claim, [eventId, owner])).rows.length, 1);
    assert.equal((await db.query(claim, [eventId, owner])).rows.length, 0);
    const [row] = await read(owner, [later]);
    assert.equal(row.capi_traces.length, 1);
    assert.doesNotMatch(JSON.stringify(row), /whatsapp_delivery_|user_data|synthetic/);
    await assert.rejects(db.query("update atrio_meta_journey_events set delivery_status='sent' where event_id=$1", [eventId]),
      /whatsapp_capi_queue_shape/);
    await db.query(`update atrio_meta_journey_events set delivery_status='sent',
      whatsapp_delivery_payload=null, whatsapp_delivery_due_at=null where event_id=$1`, [eventId]);
  } finally {
    await db.query("delete from atrio_meta_journey_events where event_id=$1", [eventId]);
  }
});
test("el backfill restaura solo omisiones de Lead comprobadas y se puede repetir", async () => {
  await db.exec(`alter table public.conversions
    add column lead_event_id text,
    add column lead_event_time bigint,
    add column lead_status_capi text,
    add column internal_events_version smallint,
    add column from_meta_ads boolean,
    add column lead_attribution_status text,
    add column source_platform text,
    add column atrio_id text,
    add column lead_atrio_id text`);
  const scenarios = [
    { id: uuid(11), reason: "origin_filtered", status: "", time: 10, expected: "skipped_not_meta_ads" },
    { id: uuid(12), reason: "workspace_capi_disabled", status: "", time: 10, expected: "" },
    { id: uuid(13), reason: "origin_filtered", status: "", time: 11, expected: "" },
    { id: uuid(14), reason: "origin_filtered", status: "enviado", time: 10, expected: "enviado" },
    { id: uuid(15), reason: "origin_filtered", status: "", time: 10, expected: "" },
  ];
  for (const { id, reason, status, time } of scenarios) {
    await db.query(`insert into conversions (id,user_id,landing_id,conversation_started_event_id,
      lead_event_id,lead_event_time,lead_status_capi,internal_events_version,from_meta_ads,lead_attribution_status,source_platform)
      values ($1,$2,$3,'message','message',$4,$5,1,false,'promo_coherent','landing')`, [id, owner, landing, time, status]);
    await db.query(`insert into atrio_meta_journey_events (event_id,user_id,landing_id,pixel_id,event_name,
      event_time,conversion_id,source_milestone,delivery_status,response_payload)
      values ($1,$2,$3,'12345','Lead',10,$4,'first_message','skipped',$5)`,
    [hash(id), owner, landing, id, JSON.stringify({ reason })]);
  }
  await db.query(`insert into atrio_meta_journey_events (event_id,user_id,landing_id,pixel_id,
    event_name,event_time,conversion_id,source_milestone,delivery_status)
    values ($1,$2,$3,'12345','Lead',20,$4,'username_sent','sent')`, [hash("confirmed lead"), owner, landing, uuid(15)]);
  const migration = new URL("../../supabase/migrations/20261211221500_backfill_whatsapp_lead_origin_omission.sql", import.meta.url);
  const sql = await readFile(migration, "utf8");
  assert.equal((await db.exec(sql))[0].affectedRows, 1);
  assert.equal((await db.exec(sql))[0].affectedRows, 0);
  const { rows } = await db.query<{ id: string; lead_status_capi: string }>(
    "select id, lead_status_capi from conversions where id = any($1::uuid[]) order by id",
    [scenarios.map(({ id }) => id)],
  );
  assert.deepEqual(rows, scenarios.map(({ id, expected }) => ({ id, lead_status_capi: expected })));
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
