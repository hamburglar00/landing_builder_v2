import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import test from "node:test";
import { assignedExperiment, experimentHead } from "../lib/landing/entryExperiments";
import { validateEntryFunnelBatch } from "../lib/landing/entryFunnel";
const landing = "11111111-1111-4111-8111-111111111111";

test("T9 bucket is stable on reload, control included, and disabled templates emit no experiment script", () => {
  const store = new Map<string,string>();
  const storage = {getItem:(k:string)=>store.get(k)??null,setItem:(k:string,v:string)=>store.set(k,v)};
  function visit(mask:number,random:number){
    const window = {localStorage:storage,sessionStorage:storage,__T9_ENTRY_COHORT__:undefined};
    let compact = false;
    const doc = experimentHead({id:landing, layout:{template:9}, entryExperimentMask:mask});
    const script = doc.match(/<script>([\s\S]+?)<\/script>/)![1];
    runInNewContext(script, {window,document:{documentElement:{setAttribute:()=>{compact=true;}}},crypto:{getRandomValues:(v:Uint8Array)=>{v[0]=random;return v;}}});
    return [window.__T9_ENTRY_COHORT__,compact];
  }
  assert.deepEqual(visit(7,3),["v1-7-3",true]);
  assert.deepEqual(visit(7,6),["v1-7-3",true]);
  assert.deepEqual(visit(4,7),["v1-4-0",false]);
  assert.equal(experimentHead({id:landing,layout:{template:8},entryExperimentMask:7}),"");
  assert.equal(experimentHead({id:landing,layout:{template:9}}),"");
});

test("only published treatments can reach account presentation and telemetry rejects malformed labels",()=>{
  const config={layout:{template:9},entryExperimentMask:7};
  assert.deepEqual(assignedExperiment(config,"v1-7-4"),{cohort:"v1-7-4",safari_tap:true,early_bank:false});
  assert.equal(assignedExperiment(config,"v1-3-1"),undefined);
  const batch = {landing_id:landing,flow_id:landing,template:9,events:[{id:landing,name:"form_visible",elapsed_ms:2}]};
  assert.equal(validateEntryFunnelBatch({...batch,experiment_cohort:"v1-7-1"})?.experiment_cohort,"v1-7-1");
  for (const label of ["v1-1-7","v1-8-1","free text",{},2]) assert.equal(validateEntryFunnelBatch({...batch,experiment_cohort:label}),null);
  assert.equal(validateEntryFunnelBatch({...batch,template:2,experiment_cohort:"v1-1-0"}),null);
});
