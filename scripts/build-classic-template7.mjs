import { createRequire } from "node:module";
import { readFile, writeFile, readdir, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createHash } from 'node:crypto';
import { loadProductPaths } from './product-worktrees.mjs';

const root = fileURLToPath(new URL("../", import.meta.url));
const classicRoot = path.resolve(process.env.LANDING_CLASSIC_ROOT || loadProductPaths()("landing-prueba-1"));
const require = createRequire(path.join(root, "frontend/package.json"));
const { build } = require("esbuild");
const target = path.join(classicRoot, "lib/template7/shared.cjs");
const resolutionTarget = path.join(classicRoot, "lib/landing/resolution.ts");
const resolutionSource = '// GENERATED from landing-builder/frontend/lib/landing/resolution.ts.\n' +
  await readFile(path.join(root, 'frontend/lib/landing/resolution.ts'), 'utf8');
const handoffTarget = path.join(classicRoot, "lib/reyDeAses/handoff-url.ts");
const handoffSource = '// GENERATED from landing-builder/frontend/lib/reyDeAses/handoff-url.ts.\n' +
  await readFile(path.join(root, 'frontend/lib/reyDeAses/handoff-url.ts'), 'utf8');
const fbcTarget = path.join(classicRoot, "lib/tracking/landingFbc.ts");
const fbcSource = '// GENERATED from landing-builder/frontend/lib/tracking/landingFbc.ts.\n' +
  await readFile(path.join(root, 'frontend/lib/tracking/landingFbc.ts'), 'utf8');
const registrationStatsTarget = path.join(classicRoot, "lib/reyDeAses/registrationStats.server.ts");
const registrationStatsSource = '// GENERATED from landing-builder/frontend/lib/reyDeAses/registrationStats.server.ts.\n' +
  await readFile(path.join(root, 'frontend/lib/reyDeAses/registrationStats.server.ts'), 'utf8');
// Both landing engines send into the same Builder ledger.
for (const [source, target] of [
  ['frontend/lib/tracking/atrioMetaJourney.server.ts', 'lib/tracking/atrioMetaJourney.server.ts'],
  ['frontend/lib/tracking/atrioMetaView.server.ts', 'lib/tracking/atrioMetaView.server.ts'],
  ['supabase/functions/_shared/landing-meta-matrix.ts', 'lib/tracking/landingMetaMatrix.ts'],
  ['supabase/functions/_shared/landing-purchase-options.ts', 'lib/tracking/landing-purchase-options.ts'],
  ['supabase/functions/_shared/whatsapp-landing-pilot.ts', 'lib/tracking/whatsapp-landing-pilot.ts'],
  ['frontend/lib/landing/entryFunnel.ts', 'lib/landing/entryFunnel.ts'],
  ['frontend/lib/landing/entryFunnel.client.ts', 'lib/landing/entryFunnel.client.ts'],
  ['frontend/lib/landing/entryFunnel.bootstrap.ts', 'lib/landing/entryFunnel.bootstrap.ts'],
  ['supabase/functions/_shared/landing-template.ts', 'lib/landing/template-classification.ts'],
  ['supabase/functions/_shared/meta-journey-receipt.ts', 'lib/tracking/metaJourneyReceipt.ts'],
]) {
  const canonical = (await readFile(path.join(root, source), 'utf8')).replaceAll('\r\n', '\n')
    .replace('from "./whatsapp-landing-pilot.ts"', 'from "./whatsapp-landing-pilot"')
    .replace('from "./landing-purchase-options.ts"', 'from "./landing-purchase-options"');
  const file = path.join(classicRoot, target);
  if (process.argv.includes('--write')) await writeFile(file, canonical);
  else if ((await readFile(file, 'utf8')).replaceAll('\r\n', '\n') !== canonical) throw Error('Classic CAPI tracking is out of sync: ' + target);
}
const entryPolicyTarget = path.join(classicRoot, "lib/landing/gatewayEntry.ts");
const entryPolicySource = "// GENERATED from landing-builder/frontend/lib/landing/gatewayEntry.ts.\n" +
  await readFile(path.join(root, "frontend/lib/landing/gatewayEntry.ts"), "utf8");
const result = await build({
  absWorkingDir: path.join(root, "frontend"),
  entryPoints: ["components/public-landing/template7ClassicEntry.ts"],
  bundle: true, write: false, platform: "node", format: "cjs", target: "node22",
  jsx: "automatic", external: ["react", "react/jsx-runtime"],
  banner: { js: "// GENERATED from landing-builder. Run scripts/build-classic-template7.mjs --write there.\n// Contains only public rendering/tracking logic; no environment values are embedded." },
});
const source = result.outputFiles[0].text;
const analytics=await build({absWorkingDir:classicRoot,entryPoints:['lib/landing/analytics-runtime.ts'],bundle:true,write:false,platform:'browser',format:'iife',target:'es2020',minify:true,legalComments:'none',define:{'process.env.NODE_ENV':'"production"'}});
const analyticsSource=analytics.outputFiles[0].text;
const analyticsName=`analytics-${createHash('sha256').update(analyticsSource).digest('hex').slice(0,24)}.js`;
const analyticsFile=path.join(classicRoot,'public/public-assets/template-entry',analyticsName);
const analyticsManifest=JSON.stringify({name:analyticsName},null,2)+'\n';
const analyticsManifestFile=path.join(classicRoot,'lib/landing/analytics.generated.json');
if(process.argv.includes('--write')){
  await writeFile(analyticsFile,analyticsSource);await writeFile(analyticsManifestFile,analyticsManifest);
}else if(await readFile(analyticsFile,'utf8')!==analyticsSource||await readFile(analyticsManifestFile,'utf8')!==analyticsManifest)throw Error('Classic analytics adapter out of sync');
const assetSource=path.join(root,'frontend/public/public-assets/template-entry');
const assetTarget=path.join(classicRoot,'public/public-assets/template-entry');
if(process.argv.includes('--write'))await mkdir(assetTarget,{recursive:true});
for(const name of await readdir(assetSource)){
  if(!/^(?:t[78]-(?:classic|builder)-[a-f0-9]{24}\.js|landing-[a-f0-9]{24}\.(?:js|css)|landingbuilder-favicon-[a-f0-9]{24}\.svg)$/.test(name))continue;
  const contents=await readFile(path.join(assetSource,name),'utf8');
  if(process.argv.includes('--write'))await writeFile(path.join(assetTarget,name),contents);
  else if(await readFile(path.join(assetTarget,name),'utf8')!==contents)throw Error('Classic entry asset out of sync: '+name);
}
if (process.argv.includes("--write")) {
  await writeFile(target, source);
  await writeFile(entryPolicyTarget, entryPolicySource);
  await writeFile(resolutionTarget, resolutionSource);
  await writeFile(handoffTarget, handoffSource);
  await writeFile(fbcTarget, fbcSource);
  await writeFile(registrationStatsTarget, registrationStatsSource);
  console.log(`Generated shared Template 7 renderer (${Buffer.byteLength(source)} bytes, server-side only).`);
} else {
  const classicEntryPolicy = await readFile(entryPolicyTarget, "utf8");
  if (classicEntryPolicy.replaceAll("\r\n", "\n") !== entryPolicySource.replaceAll("\r\n", "\n")) throw new Error("Classic entry policy is out of sync.");
  const current = await readFile(target, "utf8");
  if (current !== source) throw new Error("Classic Template 7 is out of sync; regenerate before release.");
  if (await readFile(registrationStatsTarget, 'utf8') !== registrationStatsSource) throw new Error('Confirmed account statistics are out of sync.');
  if (await readFile(resolutionTarget, 'utf8') !== resolutionSource) throw new Error('Classic landing resolution capture is out of sync.');
  if (await readFile(handoffTarget, 'utf8') !== handoffSource) throw new Error('Classic handoff URL validation is out of sync.');
  if (await readFile(fbcTarget, 'utf8') !== fbcSource) throw new Error('Classic scoped FBC is out of sync.');
  console.log("Classic and constructor Template 7 sources are in sync.");
}
