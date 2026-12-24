import assert from 'node:assert/strict';import{createRequire}from'node:module';import{fileURLToPath}from'node:url';
const req=createRequire(new URL('../frontend/package.json',import.meta.url)),{build}=req('esbuild');
const root=fileURLToPath(new URL('../frontend/',import.meta.url));
const entry = 'app/api/template7/prepare/route.ts';
const result = await build({absWorkingDir:root,entryPoints:[entry],bundle:true,write:false,platform:'node',format:'esm',packages:'external',metafile:true,tsconfig:'tsconfig.json'});
// after() dynamically imports the account worker. Inspect the eager graph
// (including external packages) so it cannot migrate into the issuance path.
const eager = new Set();
function visit(path) {
  if (eager.has(path)) return;
  eager.add(path);
  for (const dependency of result.metafile.inputs[path]?.imports ?? []) {
    if (dependency.kind !== 'dynamic-import') visit(dependency.path);
  }
}
assert.ok(result.metafile.inputs[entry]);
visit(entry);
const pureCookies = '../supabase/functions/conversions/meta_cookies.ts';
if (eager.has(pureCookies)) assert.deepEqual(result.metafile.inputs[pureCookies].imports, []);
const forbidden = [...eager].filter(path => path !== pureCookies &&
  /(?:^|\/)(?:start|preparation|integrations|rateLimit)\.server|supabase/i.test(path));
assert.deepEqual(forbidden, [], 'Issuing a transition token must not load account creation or DB clients');
console.log(JSON.stringify({passed:true,eagerModules:eager.size,accountOrDatabaseModules:forbidden.length}));
