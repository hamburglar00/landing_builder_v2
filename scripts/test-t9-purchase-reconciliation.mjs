import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
const moduleName = process.env.PGLITE_MODULE;
const { PGlite } = await import(moduleName ? pathToFileURL(moduleName).href : "@electric-sql/pglite");
const db = new PGlite();
const uuid = value => "00000000-0000-4000-8000-" + String(value).padStart(12, "0");
async function run(file, params) {
  const keys = Object.keys(params);
  const source = await readFile(new URL(file, import.meta.url), "utf8");
  const sql = source.replace(/:'(\w+)'/g, (_, name) => {
    assert.ok(keys.includes(name));
    return "$" + (keys.indexOf(name) + 1);
  });
  return (await db.query(sql, keys.map(k => params[k]))).rows;
}
try {
  await db.exec(`create table pbadmin_confirmed_loads(operation_key text,advisor_id uuid,player_id uuid,
    conversation_id uuid,amount numeric,currency text,source text,confirmed_at timestamptz);
    create table integration_event_deliveries(idempotency_key text, advisor_id uuid, player_id uuid, conversation_id uuid,
      integration_key text, action text, payload jsonb, status text);
    create table meta_purchase_delivery_history(user_id uuid, landing_id uuid, operation_reference text, event_id text,
      amount numeric, currency text, status text, meta_response jsonb, created_at timestamptz);`);
  await db.query("insert into pbadmin_confirmed_loads values('api2:manual:7',$1,$2,$3,5000,'ARS','manual','2026-11-25')",[uuid(1),uuid(2),uuid(3)]);
  await db.query("insert into pbadmin_confirmed_loads values('api2:8',$1,$2,$3,3000,'ARS','automatic','2026-11-26')",[uuid(1),uuid(2),uuid(3)]);
  await db.query(`insert into integration_event_deliveries values('pbadmin-purchase:api2:manual:7',$1,$2,$3,
    'meta_tracking','PURCHASE','{"transaction_id":"tr-7"}','sent')`,[uuid(1),uuid(2),uuid(3)]);
  const [row] = await run("./t9-confirmed-purchases-export.sql", {advisor_id:uuid(1),since:"2026-11-01",until:"2026-12-01"});
  const confirmations = Object.values(row)[0];
  assert.equal(confirmations[0].reference, "tr-7");
  assert.equal(confirmations.length, 2);
  assert.equal(confirmations[1].source, "automatic");
  const audit = list => run("./t9-purchase-reconciliation.sql", {confirmed_json: JSON.stringify(list),owner_id:uuid(4),as_of:"2026-12-01"});
  async function delivery(owner,event,amount=5000) {
    await db.query(`insert into meta_purchase_delivery_history values($1,$2,'tr-7',$3,$4,'ARS','sent',
      '{"events_received":1}','2026-11-25')`,[owner,uuid(7),event,amount]);
  }
  await delivery(uuid(9),"other-workspace");
  assert.equal((await audit(confirmations))[0].result,"no_builder_history");
  assert.equal((await audit(confirmations))[1].result,"missing_transaction_reference");
  assert.equal((await audit([{...confirmations[0], confirmed_at:"2026-12-02"}])).length,0);
  assert.equal((await audit([{...confirmations[0], reference:null}]))[0].result,"missing_transaction_reference");
  await delivery(uuid(4),"event");
  await delivery(uuid(4),"event");
  assert.equal((await audit(confirmations))[0].result,"accepted");
  assert.equal((await audit([{...confirmations[0], amount:5001}]))[0].result,"check_currency_or_amount");
  assert.equal((await audit([...confirmations,...confirmations]))[0].result,"ambiguous_transaction_reference");
  await delivery(uuid(4),"different-event-id");
  assert.equal((await audit(confirmations))[0].result,"multiple_accepted_event_ids");
  console.log("PASS manual and automatic confirmation shape, tenant isolation, missing evidence, amounts, duplicate receipts and distinct event IDs");
} finally { await db.close(); }
