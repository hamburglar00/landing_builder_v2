import assert from "node:assert/strict";
import test from "node:test";
import type {ConversionRow} from "../lib/conversionsDb";

process.env.NEXT_PUBLIC_SUPABASE_URL ??= "https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "test-anon-key";

test("manager reporting follows the recorded sender and preserves a commercial journey across gerencias", async () => {
  const {conversionManagerDirectory, UNKNOWN_MANAGER} = await import("../lib/conversionManagers");
  const {adJourneyKey} = await import("../lib/conversionStats");
  const {computeStatisticsPurchasePlayers} = await import("../lib/conversionJourneyStats");
  const base = {user_id: "builder-a", currency: "ARS", phone:"54900000000",
    created_at:"2026-12-05T09:00:00Z", assigned_gerencia_external_id:101};
  const first = {...base, id:"journey-a", estado:"purchase", promo_code:"X-123", contact_event_id:"cta",
    lead_event_id:"lead", lead_agency_id:"101", pbadmin_administration_id:1, pbadmin_user_id:76,
    pbadmin_user_name:"Pepito", purchase_event_id:"first", purchase_type:"first", purchase_event_time:1796461201,
    purchase_agency_id:"101", purchase_pbadmin_journey_id:"journey-a",
    purchase_pbadmin_administration_id:1, purchase_pbadmin_user_id:76, purchase_pbadmin_user_name:"Pepito"} as ConversionRow;
  const repeat = {...base, id:"repeat-in-b", estado:"purchase", purchase_agency_id:"102",
    purchase_event_id:"repeat", purchase_type:"repeat", purchase_event_time:1796461202,
    purchase_pbadmin_journey_id:"journey-a", purchase_pbadmin_administration_id:1, purchase_pbadmin_user_id:76} as ConversionRow;
  const next = {...first, id:"journey-b", promo_code:"Y-456", purchase_event_id:"next", purchase_pbadmin_journey_id:"journey-b"};
  const otherSender = {...repeat, id:"other", purchase_event_id:"other", purchase_pbadmin_user_id:88,
    purchase_pbadmin_user_name:"Otro", purchase_agency_id:"103", purchase_pbadmin_journey_id:null};
  const standaloneContact = {...base, id:"contact", estado:"contact", contact_event_id:"cta-only"} as ConversionRow;
  const directory = conversionManagerDirectory([first, repeat, next, otherSender, standaloneContact]);
  const pepito = directory.key(first, "lead");
  assert.equal(directory.label(pepito), "Pepito (ID 76)");
  assert.ok(directory.matchesAgency(pepito, "101"));
  assert.ok(directory.matchesAgency(pepito, "102"));
  assert.ok(!directory.matchesAgency(pepito, "103"));
  assert.ok(directory.scope(standaloneContact, pepito, {})?.contact_event_id);
  assert.equal(directory.scope(otherSender, pepito, {}), null);
  assert.equal(directory.key({...repeat, purchase_pbadmin_user_id:null}, "purchase"), UNKNOWN_MANAGER);
  assert.equal(adJourneyKey(first,"lead"),adJourneyKey(repeat,"purchase"));
  assert.notEqual(adJourneyKey(first,"lead"),adJourneyKey(next,"purchase"));
  const stats = computeStatisticsPurchasePlayers([first, repeat, next]);
  assert.equal(stats.firstPlayers,2);
  assert.equal(stats.repeatEventsFromFirst,1);
});

test("repeated agency numbers stay scoped to their managers and test events stay out of the directory", async () => {
  const {conversionManagerDirectory, UNKNOWN_MANAGER} = await import("../lib/conversionManagers");
  const alpha = {user_id:"alpha", currency:"ARS", pbadmin_administration_id:1, pbadmin_user_id:76,
    pbadmin_user_name:"Pepito", lead_event_id:"lead", lead_agency_id:"101", lead_gerencia_id:1001,
    lead_gerencia_label:"Norte (ID 101)"} as ConversionRow;
  const beta = {...alpha,user_id:"beta",pbadmin_user_name:"María",lead_gerencia_id:1002,
    lead_gerencia_label:"Sur (ID 101)"};
  const testOnly = {...alpha,pbadmin_user_id:80,pbadmin_user_name:"Prueba",lead_agency_id:"333",
    lead_gerencia_id:9000,test_event_code:" TEST "};
  const blankName = {...alpha,pbadmin_user_name:"  ",lead_event_time:1000};
  const directory = conversionManagerDirectory([alpha, beta, testOnly, blankName]);
  const alphaManager = directory.key(alpha,"lead");
  const betaManager = directory.key(beta,"lead");
  assert.notEqual(alphaManager,betaManager);
  assert.ok(directory.matchesAgency(alphaManager,"101") && directory.matchesAgency(betaManager,"101"));
  assert.ok(directory.matchesAgency(alphaManager,"Norte (ID 101)"));
  assert.ok(!directory.matchesAgency(alphaManager,"Sur (ID 101)"));
  assert.ok(directory.matchesAgency(betaManager,"Sur (ID 101)"));
  assert.equal(directory.availabilityOwner(1001),alphaManager);
  assert.equal(directory.availabilityOwner(1002),betaManager);
  assert.equal(directory.availabilityOwner(9000),UNKNOWN_MANAGER);
  assert.equal(directory.label(alphaManager),"Pepito (ID 76)");
  assert.equal(directory.options.length,3);
});

test("an existing user's most recent label replaces the email received before the rename", async () => {
  const {conversionManagerDirectory} = await import("../lib/conversionManagers");
  const original = {user_id:"alpha",currency:"ARS",pbadmin_administration_id:1,pbadmin_user_id:76,
    pbadmin_user_name:"cajero@example.invalid",lead_event_id:"message-1",lead_event_time:100} as ConversionRow;
  const later = {...original,lead_event_id:"message-2",lead_event_time:200,pbadmin_user_name:"Pepito"};
  const initial = conversionManagerDirectory([original]);
  const manager = initial.key(original,"lead");
  assert.equal(initial.label(manager),"cajero@example.invalid (ID 76)");
  assert.equal(conversionManagerDirectory([later,original]).label(manager),"Pepito (ID 76)");
  assert.equal(conversionManagerDirectory([original,later]).label(manager),"Pepito (ID 76)");
});
