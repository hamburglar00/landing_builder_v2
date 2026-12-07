import {readFile,writeFile} from 'node:fs/promises';
import {loadProductPaths} from './product-worktrees.mjs';
const productPath=loadProductPaths();
const repos=['landing-autologuin','ases-gateway','ganamos-gateway','multi-skin-gateway'];
for(const name of ['gateway-entry-shell.ts','gateway-session-reuse.ts','parallel-chat-prepare.ts','gateway-entry-shell.test.ts','gateway-session-reuse.test.ts','parallel-chat-prepare.test.ts']){
 const source=await readFile(productPath('landing-autologuin','src/lib',name),'utf8');
 for(const repo of repos){const file=productPath(repo,'src/lib',name);
  if(process.argv.includes('--check')){if(await readFile(file,'utf8')!==source)throw Error('Entry runtime drift: '+repo+'/'+name);}
  else await writeFile(file,source);
 }
}
const shell=await readFile(productPath('landing-autologuin','src/lib/gateway-entry-shell.ts'),'utf8');
const guard=shell.split('export const GATEWAY_CASINO_FRAME_GUARD = `')[1].split('`;')[0].replaceAll('\r\n','\n');
const canonicalClient=(await readFile(productPath(repos[0],'public/gateway-client.js'),'utf8')).replaceAll('\r\n','\n');
const timingPattern=/    \/\/ Shared agency timing reader\.[\s\S]*?    \/\/ End shared agency timing reader\./;
const resumePattern=/  \/\/ Shared Safari lobby resume\.[\s\S]*?  \/\/ End shared Safari lobby resume\./;
const resume=canonicalClient.match(resumePattern)?.[0];
if(!resume)throw Error('Missing canonical Safari lobby resume');
const timings=canonicalClient.match(timingPattern)?.[0];
if(!timings)throw Error('Missing canonical agency timing reader');
for(const repo of repos){
 const file=productPath(repo,'public/gateway-client.js');let source=(await readFile(file,'utf8')).replaceAll('\r\n','\n');
 if(!timingPattern.test(source)||!source.includes('      onAgencyTiming(event.data);'))throw Error('Missing agency timing hooks: '+repo);
 if(!resumePattern.test(source))throw Error('Missing Safari lobby resume: '+repo);
 const synced=source.replace(timingPattern,()=>timings).replace(resumePattern,()=>resume);
 if(synced!==source){
  if(process.argv.includes('--check'))throw Error('Agency timing reader drift: '+repo);
  source=synced;await writeFile(file,source);
 }
 if(!source.includes(guard)){
  if(process.argv.includes('--check'))throw Error('Missing casino frame guard: '+repo);
  if(source.includes('gateway-casino-frame'))throw Error('Conflicting casino frame guard: '+repo);
  source=source.replace('(() => {\n','(() => {\n'+guard);await writeFile(file,source);
 }
}
console.log('Entry runtime synchronized across all four gateways.');
