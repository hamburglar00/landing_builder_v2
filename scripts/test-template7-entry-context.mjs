import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {loadSource} from './gateway-browser-fixtures.mjs';

const frontend = new URL('../frontend/', import.meta.url);
const require = createRequire(new URL('package.json', frontend));
const {PGlite} = await import(process.env.PGLITE_MODULE
  ? pathToFileURL(process.env.PGLITE_MODULE).href : pathToFileURL(require.resolve('@electric-sql/pglite')).href);
const {assignedExperiment} = await loadSource(fileURLToPath(frontend),
  "export {assignedExperiment} from './lib/landing/entryExperiments';");
const db = new PGlite();
try {
  // Stand-in for the independently tested, mutating rate-limit/permission RPC.
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table saved_landing(status text, raw jsonb, published jsonb);
    create sequence context_calls;
    grant select on saved_landing to service_role;
    grant usage on sequence context_calls to service_role;
    create function public.resolve_template7_start_context(uuid,text,uuid,text,text,text,text,text)
    returns table(status text,landing_id uuid,landing_name text,owner_user_id uuid,workspace_currency text,
      landing_config_raw jsonb,landing_config_published jsonb,target_provider text,
      atrio_client_id uuid,advisor_id text,advisor_slug text) language plpgsql as $$
    begin
      perform nextval('public.context_calls');
      return query select l.status,$1,$2,$3,'ARS'::text,l.raw,l.published,'multi_skin'::text,
        $3,$4,$5 from public.saved_landing l;
    end $$;`);
  await db.exec(await readFile(new URL('../supabase/migrations/20261129233818_compact_template7_entry_context.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/20261202060000_preserve_template9_entry_experiment.sql', import.meta.url), 'utf8'));
  const call = "select * from resolve_template7_entry_context(null,'denis',null,'advisor','slug','a','b',null)";
  for (const role of ['anon', 'authenticated']) {
    await db.exec('set role ' + role);
    await assert.rejects(db.query(call), /permission denied/);
    await db.exec('reset role');
  }
  const policy = {mode:'credentials_manual',seconds:2};
  const published = {layout:{template:9}, tracking:{pixelId:'12345',skin_code:'ganamos_plus'}, gatewayEntry:policy, content:'large unused art'};
  const shared = {ctaDestination:'atrio', targetProvider:'multi_skin', gatewayEntry:policy};
  const variant = {multiSkinCode:null, template7WhatsappEnabled:true, gatewayEntry:{mode:'direct',seconds:1}};
  let calls = 0;
  async function resolve(status, raw, savedConfig = published) {
    await db.exec('truncate saved_landing');
    await db.query('insert into saved_landing values ($1,$2,$3)', [status, raw, savedConfig]);
    await db.exec('set role service_role');
    try {
      const {rows} = await db.query(call);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].status, status);
      return rows[0];
    } finally {
      await db.exec('reset role');
      assert.equal(Number((await db.query('select last_value from context_calls')).rows[0].last_value), ++calls);
    }
  }
  for (const template of ['template7','template9']) {
    const raw = {...shared,template,templateConfigs:{unrelated:{image:'large'},[template]:{...variant,image:'large'}},image:'large'};
    const ok = await resolve('ok',raw);
    assert.deepEqual(ok.landing_config_raw,{...shared,template,templateConfigs:{[template]:variant}});
    assert.deepEqual(ok.landing_config_published,{layout:published.layout,tracking:published.tracking,gatewayEntry:policy});
    assert.equal(ok.target_provider,'multi_skin');
    assert.equal(ok.advisor_id,'advisor');
    assert.equal(ok.advisor_slug,'slug');
  }
  const minimal = await resolve('ok',{template:'template7'});
  assert.deepEqual(minimal.landing_config_raw,{template:'template7'});
  const experiment = await resolve('ok', {...shared, template:'template9'}, {...published, entryExperimentMask:4});
  assert.deepEqual(experiment.landing_config_published, {
    layout: published.layout, tracking: published.tracking, gatewayEntry: policy, entryExperimentMask: 4,
  });
  assert.equal(assignedExperiment(experiment.landing_config_published, 'v1-4-4')?.safari_tap, true);
  assert.equal(assignedExperiment(experiment.landing_config_published, 'v1-4-0')?.safari_tap, false);
  assert.equal(assignedExperiment(experiment.landing_config_published, 'v1-7-4'), undefined);
  const historical = await resolve('ok',{ctaDestination:'atrio',legacy:'value'});
  assert.deepEqual(historical.landing_config_raw,{ctaDestination:'atrio',legacy:'value'});
  assert.deepEqual(historical.landing_config_published,published);
  for (const status of ['rate_limited','advisor_not_assigned','landing_unavailable','landing_not_found','integration_pending']) {
    const denied = await resolve(status,{...shared,template:'template9'});
    assert.equal(denied.landing_config_raw,null);
    assert.equal(denied.landing_config_published,null);
  }
  console.log('Passed compact entry context checks for scopes, settings, permissions and single gate consumption.');
} finally {
  await db.close();
}
