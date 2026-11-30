import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE).href);
const db = new PGlite();
const id = n => `f1000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const at = n => new Date(Date.UTC(2020, 0, 1, 0, n)).toISOString();
const config = { owner_id: id(1), landing_id: id(2), advisor_id: id(3), since: at(0),
  until: at(10), as_of: at(20), grace: "5 minutes", manual_continue: true };

async function report(file, overrides = {}) {
  const values = { ...config, ...overrides };
  const params = [];
  const source = await readFile(new URL(file, import.meta.url), "utf8");
  const sql = source.replaceAll(':"events_table"', 'entry_funnel_events').replace(/:'(\w+)'/g, (_, key) => {
    assert.ok(Object.hasOwn(values, key), `Missing ${key}`);
    params.push(values[key]);
    return `$${params.length}`;
  });
  return (await db.query(sql, params)).rows;
}

try {
  await db.exec(`create table entry_funnel_events(owner_id uuid,landing_id uuid,flow_id uuid,attempt_id uuid,
    template integer,environment text,event_name text,source text,received_at timestamptz,event_id uuid default gen_random_uuid());
    create table conversations(id uuid primary key,advisor_id uuid,player_id uuid);
    create table messages(id uuid primary key,conversation_id uuid,sender text,type text,created_at timestamptz);
    create table receipt_analyses(message_id uuid primary key,conversation_id uuid,advisor_id uuid,player_id uuid,
      detected boolean,coelsa_id text,created_at timestamptz);
    create table pbadmin_confirmed_loads(receipt_message_id uuid,advisor_id uuid,player_id uuid,
      conversation_id uuid,confirmed_at timestamptz,created_at timestamptz);`);

  const migration = await readFile(new URL("../supabase/migrations/20261130145945_t9_entry_client_cohort.sql", import.meta.url), "utf8");
  await db.query("insert into entry_funnel_events(event_name) values('historical')");
  await db.exec(migration);
  assert.deepEqual((await db.query("select client_browser,client_device from entry_funnel_events where event_name='historical'")).rows,
    [{client_browser:null,client_device:null}]);
  const event = (attempt, name, minute, owner = 1, source = "unknown") => db.query(
    "insert into entry_funnel_events(owner_id,landing_id,flow_id,attempt_id,template,environment,event_name,source,received_at) values ($1,$2,$3,$4,9,'production',$5,$6,$7)",
    [id(owner),id(2),id(4),id(attempt),name,source,at(minute)]);
  await db.query("select set_config('request.headers',$1,false)", [JSON.stringify({
    "x-entry-client-browser":"facebook","x-entry-client-device":"android"})]);
  for (const i of [11,12,13,14,15,16,17,18]) await event(i,"cta_clicked",1);
  await db.query("select set_config('request.headers',$1,false)", [JSON.stringify({
    "x-entry-client-browser":"not-a-bucket","x-entry-client-device":"raw value rejected"})]);
  await event(11,"account_ready",2,99); // Another owner's event cannot fill this attempt.
  await event(11,"cta_clicked",2);
  await event(12,"account_ready",2);
  await event(12,"credentials_visible",3);
  await event(13,"account_ready",2);
  await event(13,"continue_clicked",3);
  await event(14,"account_ready",2);
  await event(14,"chat_usable",12); // Completion after cohort window, before observation ends.
  await event(15,"chat_usable",2);
  await event(16,"entry_error",2,1,"synthetic");
  await event(17,"cta_clicked",-2); // Re-delivery in window, originally before window.
  await event(18,"account_ready",12);
  await event(18,"continue_clicked",19);
  const entry = await report("./t9-entry-health.sql");
  assert.ok(entry.every(row=>row.browser === "facebook" && row.device === "android"));
  const late = (await db.query("select client_browser,client_device from entry_funnel_events where event_name='chat_usable' limit 1")).rows[0];
  assert.equal(late.client_browser,"unknown"); assert.equal(late.client_device,"unknown");
  const byAttempt = Object.fromEntries(entry.map(r=>[r.attempt_id,r.observation]));
  assert.deepEqual(byAttempt, Object.fromEntries([
    [11,"click_without_observed_account"],[12,"credentials_without_observed_continue"],
    [13,"account_without_observed_chat"],[14,"chat_observed"],[15,"missing_account_marker"],
    [16,"synthetic"],[18,"within_observation_grace"]].map(([i,result])=>[id(i),result])));
  const auto = await report("./t9-entry-health.sql", { manual_continue: false });
  assert.equal(auto.find(row=>row.attempt_id === id(12)).observation, "account_without_observed_chat");

  await db.query("insert into conversations values($1,$2,$3),($4,$5,$6)",[id(21),id(3),id(31),id(22),id(99),id(32)]);
  const message = (i, conv, minute) => db.query("insert into messages values($1,$2,'cliente','imagen',$3)",[id(i),id(conv),at(minute)]);
  const analysis = (i, conv, advisor, player, detected, reference, minute) => db.query(
    "insert into receipt_analyses values ($1,$2,$3,$4,$5,$6,$7)",[id(i),id(conv),id(advisor),id(player),detected,reference,at(minute)]);
  const confirmation = (i, conv, advisor, player, minute) => db.query(
    "insert into pbadmin_confirmed_loads values($1,$2,$3,$4,$5,$5)",[id(i),id(advisor),id(player),id(conv),at(minute)]);
  const reference = "ABCDEFGHIJ012345678901";
  await message(41,21,1); await analysis(41,21,3,31,true,reference,2);
  await message(42,21,12); await analysis(42,21,3,31,true,reference.toLowerCase(),13);
  await confirmation(42,21,3,31,14);
  await message(43,21,2); await analysis(43,21,3,31,true,"9999999999999999999999",3);
  await confirmation(43,21,99,31,4);
  await message(44,21,3); await analysis(44,21,3,31,false,null,4);
  await message(45,21,4); await analysis(45,21,3,31,true,null,25);
  await message(46,22,5); await analysis(46,22,99,32,true,reference,6);
  await message(47,21,6); await confirmation(47,21,3,31,25);
  const receipts = await report("./t9-receipt-health.sql");
  assert.deepEqual(receipts.map(row=>[row.first_message_id,row.observation,Number(row.observed_files)]), [
    [id(41),"confirmation_linked",2],[id(43),"receipt_without_linked_confirmation",1],
    [id(44),"attachment_not_identified_as_receipt",1],[id(45),"attachment_without_analysis",1],
    [id(47),"attachment_without_analysis",1]]);
  const waiting = await report("./t9-receipt-health.sql",{until:at(4),as_of:at(4)});
  assert.equal(waiting[0].observation,"within_observation_grace");
  assert.equal((await report("./t9-entry-health.sql",{owner_id:id(199)})).length,0);
  console.log("PGlite: tenant isolation, timing boundaries, reading, duplicates, late confirmation, unclassified and synthetic cases passed.");
} finally {
  await db.close();
}
