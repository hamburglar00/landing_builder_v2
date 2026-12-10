import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {gzipSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
const root=fileURLToPath(new URL('../',import.meta.url));
const frontend=path.join(root,'frontend');
const baselineRef=process.env.ENTRY_BASELINE||'3725beb38efb7293a3c7707a45d4e299335906e9';
const require=createRequire(path.join(frontend,'package.json'));
const {build}=require('esbuild');
Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:'https://fixture.supabase.co',NEXT_PUBLIC_SUPABASE_ANON_KEY:'public-fixture',INTERNAL_CHAT_ORIGIN:'https://chat.invalid',GANAMOS_NET_GATEWAY_ORIGIN:'https://net.invalid'});
async function load(baseline){
 const renderers=['renderPublicLandingHtml','renderClassicTemplate7InlineHtml'];
 if(!baseline)renderers.push('renderClassicPublicLandingHtml','renderClassicTemplate10InlineHtml');
 const contents=`export {${renderers.join(',')}} from "./components/public-landing/renderPublicLandingHtml";`;
 const result=await build({absWorkingDir:frontend,stdin:{contents,resolveDir:frontend,loader:'ts'},bundle:true,write:false,platform:'node',format:'cjs',target:'es2020',jsx:'automatic',packages:'external',plugins:baseline?[{name:'committed-baseline',setup(plugin){plugin.onLoad({filter:/\.(?:[cm]?[jt]sx?|json)$/},args=>{if(!args.path.startsWith(frontend)||args.path.includes('node_modules'))return;const relative=path.relative(root,args.path).replaceAll('\\','/');return {contents:execFileSync('git',['show',baselineRef+':'+relative],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}),loader:args.path.endsWith('.json')?'json':args.path.endsWith('tsx')?'tsx':'ts'};})}}]:[]});
 const mod={exports:{}};new Function('module','exports','require',result.outputFiles[0].text)(mod,mod.exports,require);return mod.exports;
}
const baseline=await load(true),current=await load(false);
const result=[];
for(const template of [1,2,3,4,5,6,7,8,9,10])for(const classic of [false,true]){
 const config={id:'a0000000-0000-4000-8000-000000000001',schemaVersion:1,updatedAt:'',comment:'',name:'Fixture',layout:{template,ctaPosition:'bottom'},tracking:{pixelId:'123456789',postUrl:'https://events.invalid/conversions',landingTag:'TEST',target_provider:'ganamos_net'},content:{logoUrl:'',title:['Creá tu cuenta'],subtitle:['Ingresá tu nombre'],ctaText:'CREAR USUARIO',template8:{cardCount:2,backgroundImageUrl:'',headerText:'Elegí',footerText:'',cards:[{imageUrl:'',text:'Plus',ctaText:'Elegir',targetProvider:'multi_skin',multiSkinCode:'ganamos_plus'},{imageUrl:'',text:'Bet30',ctaText:'Elegir',targetProvider:'multi_skin',multiSkinCode:'bet30'}]}}};
 const params={slug:'fixture',config};
 const deviceIdScript='function getOrCreateDeviceId(){return "a0000000-0000-4000-8000-000000000009";}';
 const render=mod=>{
   if(!classic)return mod.renderPublicLandingHtml(params);
   if(template===10)return mod.renderClassicPublicLandingHtml(params,deviceIdScript);
   if(template>=7)return mod.renderClassicTemplate7InlineHtml(params,deviceIdScript);
   return mod.renderPublicLandingHtml({...params,engine:'classic'});
 };
 if(template===10)config.tracking.ctaDestination='whatsapp';
 const baselineNote=template===10
   ?'Template 10 did not exist in the comparison baseline'
   :classic&&template<7?'Classic T1-6 previously used the React page, not this HTML renderer':undefined;
 const before=baselineNote?null:render(baseline),after=render(current);
 const measure=html=>({html_bytes:Buffer.byteLength(html),html_gzip_bytes:gzipSync(html).length,inline_js_bytes:[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].reduce((sum,match)=>sum+Buffer.byteLength(match[1]),0)});
 const presentation=html=>html.replace(/<script(?:\s[^>]*)?>[\s\S]*?<\/script>/g,'');
 const engine=classic?(template===10?'classic-document':'classic'):'constructor';
 result.push({template,engine,before:before===null?null:measure(before),after:measure(after),baseline_note:baselineNote,presentation_unchanged:before===null?undefined:presentation(before)===presentation(after)});
 if(classic&&template===10){
   const inline=current.renderClassicTemplate10InlineHtml(params);
   result.push({template,engine:'classic-inline',before:null,after:measure(inline),baseline_note:baselineNote});
 }
}
const assets=JSON.parse(fs.readFileSync(path.join(frontend,'components/public-landing/template7RuntimeAssets.generated.json'),'utf8'));
const priorAssets=JSON.parse(execFileSync('git',['show',baselineRef+':frontend/components/public-landing/template7RuntimeAssets.generated.json'],{cwd:root,encoding:'utf8'}));
const cacheable_assets=Object.entries(assets).map(([variant,asset])=>({variant,name:asset.name,before:{js_bytes:Buffer.byteLength(priorAssets[variant].source),js_gzip_bytes:gzipSync(priorAssets[variant].source).length},after:{js_bytes:Buffer.byteLength(asset.source),js_gzip_bytes:gzipSync(asset.source).length}}));
const publicName=JSON.parse(fs.readFileSync(path.join(frontend,'components/public-landing/publicLandingRuntimeAsset.generated.json'),'utf8')).name;
const priorPublicName=JSON.parse(execFileSync('git',['show',baselineRef+':frontend/components/public-landing/publicLandingRuntimeAsset.generated.json'],{cwd:root,encoding:'utf8'})).name;
const priorPublic=execFileSync('git',['show',baselineRef+':frontend/public/public-assets/template-entry/'+priorPublicName],{cwd:root});
const publicBytes=fs.readFileSync(path.join(frontend,'public/public-assets/template-entry',publicName));
cacheable_assets.push({variant:'t1-t6',name:publicName,before:{js_bytes:priorPublic.length,js_gzip_bytes:gzipSync(priorPublic).length},after:{js_bytes:publicBytes.length,js_gzip_bytes:gzipSync(publicBytes).length}});
console.log(JSON.stringify({baseline:execFileSync('git',['rev-parse',baselineRef],{cwd:root,encoding:'utf8'}).trim(),kind:'same-fixture-generated-html-not-network-or-CPA',results:result,cacheable_assets},null,2));
