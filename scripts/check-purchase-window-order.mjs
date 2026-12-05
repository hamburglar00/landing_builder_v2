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

const earlier = h.now - 400;
const later = h.now - 120;
for (const [handler,windowDays] of [
  [h.api.handlePurchase,5], [h.api.handlePurchase,null],
  [h.api.handleSimplePurchase,5], [h.api.handleSimplePurchase,null],
]) {
  const s = h.fixture("rey_de_ases");
  h.activate(s);
  const cfg = {...h.config, repeat_purchase_capi_window_days: windowDays, meta_ads_only_capi: false};
  s.tables.conversions_config = [cfg];
  const pixels = [{...cfg, is_default:true}];
  s.tables.conversions_pixel_configs = pixels;
  s.tables.gerencias.push({id:1,user_id:h.owner,gerencia_id:147,workspace_currency:"ARS",source_type:"pbadmin"});
  const first = s.tables.conversions[0];
  Object.assign(first, {estado:"purchase", purchase_type:"first", purchase_player_username:"ana", purchase_gerencia_id:1,
    contact_event_time:later-20,purchase_event_id:"already-recorded", purchase_event_time:later, purchase_status_capi:"enviado"});
  const saved = structuredClone(first);
  const expected = windowDays == null ? "enviado" : "skipped_repeat_purchase_before_first";
  const ctx = {};
  const ingest = await handler(s.db,{
    action:"PURCHASE",action_event_id:"earlier-payment",transaction_id:"earlier-transfer",agency_id:147,manager_id:635,
    phone:first.phone,player_username:"ana",amount:1000,meta_pixel_id:cfg.pixel_id,event_time:earlier,
    dateTime:new Date(earlier*1000).toISOString(),
  }, {...s.landing,id:"",name:""},cfg,pixels,ctx);
  assert.equal(ingest.status,200,await ingest.text());
  const late=s.tables.conversions.find(row=>row.id===ctx.conversionId);
  assert.ok(late);
  assert.equal(late.purchase_type,"repeat");
  assert.equal(late.purchase_event_time,earlier);
  assert.ok(!late.purchase_journey_start_id && !late.fbc);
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
  if (windowDays != null) {
    assert.equal(s.sent.length,0);
    assert.match(late.observaciones,/anterior/i);
    assert.doesNotMatch(late.observaciones,/fecha invalida/i);
  } else {
    assert.equal(s.sent.length,2);
    for (const send of s.sent) {
      assert.equal(send.payload.data[0].event_time,earlier);
      assert.equal(send.payload.data[0].custom_data.purchase_type,"repeat");
      assert.notEqual(send.payload.data[0].user_data.fbc,saved.fbc);
    }
  }
}
console.log("PASS delayed purchase: bounded/unbounded windows, original event time and no future campaign on initial send and retry");
