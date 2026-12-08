// Exercise the initial and scheduled senders with synthetic payments. No Meta requests leave the fixture.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const source = readFileSync(new URL("./check-meta-receipts.mjs", import.meta.url), "utf8");
const boundary = source.indexOf("const cases = [");
assert.ok(boundary > 0);
const setup = source.slice(0, boundary).replace("const root = fileURLToPath(new URL('../', import.meta.url));",
  "const root = " + JSON.stringify(root) + ";") + "\nexport {h};";
const {h} = await import("data:text/javascript;base64," + Buffer.from(setup).toString("base64"));

const midnight = Math.floor((h.now - 3 * 3600) / 86400) * 86400 + 3 * 3600 - 86400;
const timezone = "America/Argentina/Buenos_Aires";
const cases = [
  { firstAt:h.now-120, repeatAt:h.now-400, days:5, expected:"skipped_repeat_purchase_before_first" },
  { firstAt:h.now-120, repeatAt:h.now-400, days:null, expected:"enviado" },
  { firstAt:midnight-60, repeatAt:midnight-30, days:null, timezone, expected:"enviado" },
  { firstAt:midnight-60, repeatAt:midnight, days:null, timezone, expected:"skipped_repeat_purchase_outside_window" },
  { firstAt:midnight-60, repeatAt:midnight-30, days:null, timezone:"Invalid/Zone", expected:"skipped_repeat_purchase_invalid_timezone" },
  { firstAt:null, repeatAt:midnight-30, days:null, timezone:"Invalid/Zone", expected:"skipped_repeat_purchase_invalid_timezone" },
];
for (const [handler, {firstAt,repeatAt,days,timezone,expected}] of
  [h.api.handlePurchase,h.api.handleSimplePurchase].flatMap(handler=>cases.map(scenario=>[handler,scenario]))) {
  const s = h.fixture("rey_de_ases");
  h.activate(s);
  const cfg = {...h.config, repeat_purchase_capi_window_days: days,
    repeat_purchase_capi_calendar_timezone: timezone ?? null, meta_ads_only_capi: false};
  s.tables.conversions_config = [cfg];
  const pixels = [{...cfg, is_default:true}];
  s.tables.conversions_pixel_configs = pixels;
  s.tables.gerencias.push({id:1,user_id:h.owner,gerencia_id:147,workspace_currency:"ARS",source_type:"pbadmin"});
  const first = s.tables.conversions[0];
  Object.assign(first, {estado:"purchase", purchase_type:"first", purchase_player_username:"ana", purchase_gerencia_id:1,
    contact_event_time:(firstAt ?? repeatAt)-20,purchase_event_id:"already-recorded", purchase_event_time:firstAt, purchase_status_capi:"enviado"});
  if (firstAt === null) first.created_at = new Date(0).toISOString();
  const saved = structuredClone(first);
  const ctx = {};
  const ingest = await handler(s.db,{
    action:"PURCHASE",action_event_id:"earlier-payment",transaction_id:"earlier-transfer",agency_id:147,manager_id:635,
    phone:first.phone,player_username:"ana",amount:1000,meta_pixel_id:cfg.pixel_id,event_time:repeatAt,
    dateTime:new Date(repeatAt*1000).toISOString(),
  }, {...s.landing,id:"",name:""},cfg,pixels,ctx);
  assert.equal(ingest.status,200,await ingest.text());
  const late=s.tables.conversions.find(row=>row.id===ctx.conversionId);
  assert.ok(late);
  assert.equal(late.purchase_type,"repeat");
  assert.equal(late.purchase_event_time,repeatAt);
  if (repeatAt < firstAt) assert.ok(!late.purchase_journey_start_id && !late.fbc);
  assert.equal(late.purchase_status_capi,expected);
  const retry = () => h.handlers["retry-failed-conversions"](new Request("https://fixture.invalid/retry",{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({cron_secret:"synthetic-cron"}),
  }));
  // Only simulate a row already eligible for normal retry. No sweep of old statuses.
  late.purchase_status_capi="error";
  const res = await retry();
  assert.equal(res.status,200,await res.text());
  assert.equal(late.purchase_status_capi,expected);
  assert.deepEqual(s.tables.conversions[0],saved);
  if (expected !== "enviado") {
    assert.equal(s.sent.length,0);
    assert.match(late.observaciones, days ? /anterior/i : timezone === "Invalid/Zone" ? /zona horaria invalida/i : /fuera del plazo/i);
    assert.doesNotMatch(late.observaciones,/fecha invalida/i);
    const retryLog = s.tables.conversion_logs.findLast(log =>
      log.function_name === "retry-failed-conversions" && log.conversion_id === late.id);
    assert.ok(retryLog, "The retry logs the rejected purchase");
    const retryDetail = JSON.parse(retryLog.detail);
    assert.equal(retryDetail.calendar_timezone, timezone ?? null);
    if (firstAt === null) {
      assert.equal(retryDetail.first_event_time, null);
      assert.equal(retryDetail.reason, "invalid_calendar_timezone");
      const logs = s.tables.conversion_logs.length;
      assert.equal((await retry()).status, 200);
      assert.equal(s.tables.conversion_logs.length, logs);
    }
  } else {
    assert.equal(s.sent.length,2);
    for (const send of s.sent) {
      assert.equal(send.payload.data[0].event_time,repeatAt);
      assert.equal(send.payload.data[0].custom_data.purchase_type,"repeat");
      if (repeatAt < firstAt) assert.notEqual(send.payload.data[0].user_data.fbc,saved.fbc);
    }
  }
}
console.log("PASS purchase windows: rolling and calendar cutoffs on the initial send and retry, with original event time");
