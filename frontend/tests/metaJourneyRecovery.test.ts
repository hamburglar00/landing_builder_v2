import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createHash,randomUUID } from "node:crypto";
import { recoverWebJourneys, reserveAtrioMetaJourney } from "../lib/tracking/atrioMetaJourney.server";

function mockQueue(t: TestContext) {
  const env = ["NEXT_PUBLIC_SUPABASE_URL","NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
  const previous = env.map(k => process.env[k]);
  t.after(()=>env.forEach((k,i)=>{if(previous[i] === undefined) delete process.env[k];else process.env[k] = previous[i];}));
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.example";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test";
  const pixel = "123456781", now = Date.now(), visitor = randomUUID();
  const landing = {id:randomUUID(),user_id:randomUUID(),name:"example",pixel_id:pixel,workspace_currency:"ARS",
    config:{ template:"template9",ctaDestination:"atrio",sendViewContentPixel:true },
    landing_config:{layout:{template:9},tracking:{pixelId:pixel,sendViewContentPixel:true}}};
  const rows: Record<string, any>[] = [];
  const config = { enabled:true, unavailable:false, sweeps:0 };
  const bodies: string[] = [];
  t.mock.method(globalThis,"fetch",async(input:RequestInfo|URL, init?: RequestInit)=>{
    const url=new URL(input instanceof Request?input.url:input.toString());
    if(url.origin==="https://graph.facebook.com"){
      bodies.push(String(init?.body));
      return bodies.length===1?Response.json({events_received:0}):Response.json({events_received:1});
    }
    assert.equal(url.origin,"https://db.example");
    if(url.pathname.endsWith("/conversions_config"))return config.unavailable
      ? Response.json({message:"configuration unavailable"},{status:400})
      : Response.json([{capi_workspace_settings:{ARS:true}}]);
    if(url.pathname.endsWith("/conversions_pixel_configs"))return Response.json([{meta_access_token:"fake-token",send_atrio_view_content:config.enabled}]);
    assert.ok(url.pathname.endsWith("/atrio_meta_journey_events"));
    if(init?.method==="POST"){
      const row={...JSON.parse(String(init.body)),delivery_status:"pending"};
      rows.push(row);
      return Response.json([{event_id:row.event_id}]);
    }
    const params = url.searchParams;
    const due = params.get("web_delivery_due_at");
    const filterTime = params.get("event_time");
    const matches = rows.filter(row => {
      if (params.get("delivery_status") !== "eq."+row.delivery_status) return false;
      if (params.has("event_id") && params.get("event_id") !== "eq."+row.event_id) return false;
      if (params.has("web_delivery_attempts") && params.get("web_delivery_attempts") !== "eq."+row.web_delivery_attempts) return false;
      if (due && row.web_delivery_due_at == null) return false;
      if (due?.startsWith("lte.") && Date.parse(row.web_delivery_due_at) > Date.parse(due.slice(4))) return false;
      if (due?.startsWith("eq.") && due !== "eq."+row.web_delivery_due_at) return false;
      if (filterTime?.startsWith("lte.") && row.event_time > Number(filterTime.slice(4))) return false;
      if (filterTime?.startsWith("gt.") && row.event_time <= Number(filterTime.slice(3))) return false;
      return true;
    });
    if(init?.method==="PATCH"){
      if(!params.has("event_id")) {
        assert.equal(due,"not.is.null");
        assert.match(filterTime || "",/^lte\.\d+$/);
        config.sweeps++;
      }
      for(const row of matches) Object.assign(row,JSON.parse(String(init.body)));
      if(!url.searchParams.has("select"))return new Response(null,{status:204});
      return matches.length? Response.json({event_id:matches[0].event_id}):Response.json({code:"PGRST116",details:"The result contains 0 rows"},{status:406});
    }
    return Response.json(matches.slice(0,Number(params.get("limit"))));
  });
  const reserve = () => reserveAtrioMetaJourney({
    request: new Request("https://mkt.panelbotadmin.com/l/example"),
    landing,name:"ViewContent",key:randomUUID(),externalId:visitor,
    fbc:"fb.1."+now+".Fixture",fbp:"fb.2."+now+".1234.sdk",
    provenance:{version:2,landing_id:landing.id,workspace_currency:"ARS",pixel_id:pixel,captured_at:now,entry_source:"url",fbc_source:"url"}
  });
  return {rows,config,bodies,reserve,now,visitor};
}

test("a lost web delivery resumes with the same Pixel ID and timestamp, then clears private signals", async t => {
  const {rows,config,bodies,reserve,now,visitor}=mockQueue(t);
  const event=await reserve();
  let [row]=rows;
  assert.ok(event?.browserEnabled);
  assert.equal(bodies.length,0);
  assert.ok(!JSON.stringify(row).includes("fake-token"));
  assert.equal(row.request_payload.data[0].user_data,undefined);
  assert.equal(await recoverWebJourneys(),0);
  row.web_delivery_due_at=new Date(now-1).toISOString();
  const abandoned=structuredClone(row);
  // Serve the expired lease to two workers. Only the compare-and-update winner can post.
  await Promise.all([recoverWebJourneys(),recoverWebJourneys()]);
  assert.equal(bodies.length,1);
  const [posted]=JSON.parse(bodies[0]).data;
  assert.equal(posted.event_id,event.eventId);
  assert.equal(posted.event_time,row.event_time);
  assert.equal(posted.user_data.fbp,"fb.2."+now+".1234.sdk");
  assert.deepEqual(posted.user_data.external_id,[createHash("sha256").update(visitor).digest("hex")]);
  assert.equal(row.delivery_status,"pending");
  assert.equal(await recoverWebJourneys(),0);
  row.web_delivery_due_at=new Date(now-1).toISOString();
  await recoverWebJourneys();
  assert.deepEqual(bodies,[bodies[0],bodies[0]]);
  assert.equal(row.delivery_status,"sent");
  assert.equal(row.web_delivery_context,null);
  assert.equal(await recoverWebJourneys(),0);
  for(const [attempts,active] of [[5,true],[2,false]] as const){
    rows[0]=row={...abandoned,web_delivery_attempts:attempts};config.enabled=active;
    await recoverWebJourneys();
    assert.equal(row.delivery_status,"failed");
    assert.equal(row.web_delivery_due_at,null);
    assert.equal(row.web_delivery_context,null);
    assert.equal(bodies.length,2);
  }
});

test("configuration failures defer delivery without consuming any of the remaining attempts", async t => {
  const {rows,config,bodies,reserve,now}=mockQueue(t);
  await reserve();
  const [row]=rows;
  config.unavailable=true;
  for (let i=0;i<4;i++) {
    row.web_delivery_due_at=new Date(now-1).toISOString();
    await assert.rejects(recoverWebJourneys(), /recovery incomplete/);
    assert.equal(row.web_delivery_attempts,1);
    assert.equal(row.delivery_status,"pending");
    assert.ok(row.web_delivery_context);
    assert.ok(Date.parse(row.web_delivery_due_at)>Date.now());
    assert.equal(await recoverWebJourneys(),0);
    assert.equal(bodies.length,0);
  }
  config.unavailable=false;
  row.web_delivery_due_at=new Date(now-1).toISOString();
  await recoverWebJourneys();
  assert.equal(row.web_delivery_attempts,2);
  assert.equal(bodies.length,1);
});

test("a malformed web context cannot stop valid recoveries or consume the WhatsApp queue", async t => {
  const {rows,bodies,reserve,now}=mockQueue(t);
  await reserve();
  await reserve();
  const [broken,valid]=rows;
  for (const row of rows) row.web_delivery_due_at=new Date(now-1).toISOString();
  broken.web_delivery_context={};
  const whatsapp={event_id:"whatsapp",delivery_status:"pending",web_delivery_due_at:null,
    whatsapp_delivery_due_at:new Date(now-1).toISOString(),event_time:valid.event_time};
  rows.push({...whatsapp});
  assert.equal(await recoverWebJourneys(),2);
  assert.equal(broken.delivery_status,"failed");
  assert.equal(broken.web_delivery_context,null);
  assert.deepEqual(rows[2],whatsapp);
  assert.equal(bodies.length,1);
  assert.equal(JSON.parse(bodies[0]).data[0].event_id,valid.event_id);
  assert.equal(valid.web_delivery_attempts,2);
  const remaining=Date.parse(valid.web_delivery_due_at)-Date.now();
  assert.ok(remaining>290_000&&remaining<=300_000);
});

test("one configuration outage cannot strand the following batch of web jobs", async t=>{
  const {rows,config,reserve,now}=mockQueue(t);
  for(let i=0;i<8;i++)await reserve();
  config.unavailable=true;
  for(const row of rows)row.web_delivery_due_at=new Date(now-1).toISOString();
  await assert.rejects(recoverWebJourneys(), /recovery incomplete/);
  assert.ok(rows.every(row=>row.web_delivery_attempts===1&&Date.parse(row.web_delivery_due_at)>Date.now()));
});

test("one sweep expires every old web context independently of due time and live batch limits", async t => {
  const {rows,config,bodies,reserve,now}=mockQueue(t);
  for(let i=0;i<20;i++) await reserve();
  const expired=rows.slice(0,12);
  const active=rows.slice(12,19);
  const future=rows[19];
  for (const row of rows.slice(0,19)) row.web_delivery_due_at=new Date(now-1).toISOString();
  for (const row of expired) row.event_time-=86401;
  expired[0].web_delivery_due_at=future.web_delivery_due_at;
  const legacy={event_id:"whatsapp",event_time:expired[0].event_time,delivery_status:"pending",web_delivery_due_at:null};
  rows.push({...legacy});
  assert.equal(await recoverWebJourneys(6),6);
  assert.equal(config.sweeps,1);
  assert.ok(expired.every(row=>row.delivery_status==="failed" && row.web_delivery_context===null &&
    row.web_delivery_due_at===null && row.response_payload.outcome==="retry_expired"));
  assert.equal(bodies.length,6);
  assert.equal(await recoverWebJourneys(),1);
  assert.equal(bodies.length,7);
  assert.ok(active.every(row=>row.web_delivery_attempts===2));
  assert.equal(future.web_delivery_attempts,1);
  assert.deepEqual(rows.at(-1),legacy);
});
