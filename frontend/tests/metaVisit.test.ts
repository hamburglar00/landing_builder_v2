import { strict as assert } from "node:assert";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { buildMetaBrowserHelpers } from "../lib/tracking/metaBrowser";
import { metaVisit, scopedFbc, visitCookie } from "../lib/tracking/metaVisit";

test("an older visit cannot supply names, mail or phone, including partial URL data", () => {
  const storage = new Map(["p", "p:em", "p:ph", "p:fn", "p:zip", "p:external_id", "q:ph"].map(k => [k,k]));
  const context = { window: { fbq(){ throw Error("blocked"); } }, localStorage: { removeItem(k: string){storage.delete(k);} } };
  const helpers = runInNewContext(buildMetaBrowserHelpers() + "\nmetaBrowser", context);
  const url = new URLSearchParams("fn=Otro");
  const person = helpers.identity(url, "p", {email:"test@example.org",phone:"999"});
  assert.equal(person.fn, "Otro");
  assert.equal(person.email, "");
  assert.equal(person.phone, "");
  assert.deepEqual([...storage.keys()], ["p:external_id","q:ph"]);
  context.localStorage.removeItem = () => { throw Error("blocked"); };
  assert.equal(helpers.identity(new URLSearchParams(), "p").fn,"");
  assert.equal(helpers.track("12345","Lead",{}, "fixture"),false);
  assert.equal(helpers.testCode(new URLSearchParams("test_event_code=TEST42")),"TEST42");
  assert.equal(helpers.testCode(new URLSearchParams("test_event_code=invalid+code")),"");
  assert.equal(helpers.testCode(new URLSearchParams("test_event_code=TEST42&test_event_code=TEST43")),"");
  const now = Date.now();
  assert.equal(helpers.recent(now-299999,now),true);
  assert.equal(helpers.recent(now-300000,now),false);
  assert.equal(helpers.recent(now+1000,now),false);
});

test("checkout accepts the original scoped return click without generating a new ad view", () => {
  const captured = Date.now()-86400_000, click = `fb.2.${captured}.Click_a.test`;
  const p = {version:2,landing_id:"L",pixel_id:"12345",workspace_currency:"ARS",entry_source:"direct",fbc_source:"persisted",captured_at:captured};
  const accepted = (scope:unknown, checkout=true) => scopedFbc(click,scope,"L","12345","ARS",checkout);
  assert.equal(accepted(p),click);
  assert.equal(accepted(p,false),"");
  for (const patch of [{landing_id:"A"},{pixel_id:"321"},{workspace_currency:"USD"},{captured_at:captured+1},{entry_source:"url"},{version:1}]) {
    assert.equal(accepted({...p,...patch}),"");
  }
  assert.equal(accepted(null),"");
  assert.equal(visitCookie("fbp","other"),"");
  assert.equal(visitCookie("fbp",{}),"");
  const first=metaVisit({external_id:"a6bce522-8b9d-4b1c-9f60-84f47eb53d75",landing_attribution:p});
  assert.deepEqual(metaVisit({},first),first);
  assert.equal(metaVisit({external_id:"test@example.com"},first).externalId,"");
  assert.equal(accepted(metaVisit({external_id:"123"},first).provenance),"");
});
