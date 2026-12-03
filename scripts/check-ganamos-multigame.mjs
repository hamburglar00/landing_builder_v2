// Real gateway shell, rewritten documents, proxy and session renewal. The casino
// and both game boards are local fixtures; the harness never calls a casino.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { withTestBrowser } from '../../internal-chat/tests/helpers/browser-session.mjs';

const require = createRequire(new URL('../frontend/package.json', import.meta.url));
const { chromium, webkit } = require('playwright');
const { build } = require('esbuild');
const root = fileURLToPath(new URL('../../ganamos-gateway/', import.meta.url));
const compiled = await build({
  absWorkingDir: root, tsconfig: root + 'tsconfig.json', bundle: true, write: false,
  platform: 'node', format: 'cjs', external: ['next/*','zod'],
  stdin: {resolveDir:root,loader:'ts',contents:`
    export {NextRequest} from 'next/server';
    export {proxyToGanamos} from './src/lib/proxy';
    export {GET as entryDocument} from './src/app/entry/route';
    export {renderGatewayEntryShell} from './src/lib/gateway-entry-shell';
    export {createGatewaySession,encryptGatewaySession,GATEWAY_SESSION_COOKIE} from './src/lib/gateway-session';
  `},
});
const loaded = {exports:{}};
new Function('module','exports','require',compiled.outputFiles[0].text)(loaded,loaded.exports,createRequire(root + 'package.json'));
const { NextRequest,proxyToGanamos,entryDocument,renderGatewayEntryShell,createGatewaySession,encryptGatewaySession,GATEWAY_SESSION_COOKIE }=loaded.exports;
const first = '/slots/rubyplay/rp_558';
const second = '/slots/mascot/deadline_survival';
const key = '9'.repeat(64);
const cookie = encryptGatewaySession(createGatewaySession({
  upstreamCookies:'session=fixture-initial',username:'fixture-player',password:'fixture-pass',
  identity:{advisorSlug:'fixture',targetProvider:'ganamos_net',playerId:'11111111-1111-4111-8111-111111111111',playerProviderAccountId:'22222222-2222-4222-8222-222222222222'},
}),key);
const html = body => '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>'+body+'</body></html>';
const server = async (handler,hostname='127.0.0.1') => {
  const app = createServer((req,res) => Promise.resolve(handler(req,res)).catch(error => {
    console.error(error); res.writeHead(500); res.end();
  }));
  await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));
  return {app,origin:'http://'+hostname+':'+app.address().port};
};

async function journey(browser, engine, scenario) {
  const boards=[], launches=[], logins=[], checks=[], forbidden=[];
  const earlyTap=scenario==='early lobby tap';
  const nativeReturn=scenario==='native home return' || earlyTap;
  const slotDocuments=[];
  const entryRequests=[];
  const player = await server((req,res) => {
    const path = new URL(req.url,'http://fixture.test').pathname;
    if (!['/volcano','/deadline'].includes(path)) { res.writeHead(204); return res.end(); }
    boards.push(path);
    res.setHeader('content-type','text/html;charset=utf-8');
    res.end(html('<h1>'+path.slice(1)+'</h1><button onclick="document.querySelector(\'output\').textContent=\'Reglas abiertas\'">Reglas</button><output></output>'));
  });
  const gateway = await server(async (req,res) => {
    const url = new URL(req.url,gateway.origin);
    if(nativeReturn && url.pathname==='/entry') entryRequests.push(url.href);
    if(nativeReturn && /^(?:\/gateway-assets\/[^/]+)?\/gateway-client\.(js|css)$/.test(url.pathname)) {
      const asset=url.pathname.split('/').at(-1);
      res.setHeader('content-type',asset.endsWith('.js')?'application/javascript':'text/css');
      return res.end(await readFile(root+'public/'+asset));
    }
    if (url.pathname === '/ganamos-lobby-session.js') {
      res.setHeader('content-type','application/javascript');
      return res.end(await readFile(root+'public/ganamos-lobby-session.js'));
    }
    // A generic infrastructure 502 does not establish that the gateway saw a
    // temporary player-check failure. This fixture intentionally omits its marker.
    if (url.pathname==='/api/user/check' && scenario==='lobby unmarked') {
      checks.push(url.pathname);
      res.writeHead(502,{'content-type':'application/json','server-timing':'edge;dur=10'});
      return res.end('{"status":1}');
    }
    if (url.pathname === '/entry' && !nativeReturn) {
      res.setHeader('content-type','text/html;charset=utf-8');
      return res.end(renderGatewayEntryShell('/home','#11001f','Ganamos NET',{topLevelSlots:true}));
    }
    if (![first,second,'/entry','/home','/slots','/api/user/check','/rubiplay/open_session','/mascot/session'].includes(url.pathname)) {
      res.writeHead(204); return res.end();
    }
    if (url.pathname===first || url.pathname===second) slotDocuments.push(url.pathname);
    const result=await (url.pathname==='/entry'?entryDocument:proxyToGanamos)(new NextRequest(url,{headers:req.headers,method:req.method}));
    for(const [name,value] of result.headers) if(name!=='set-cookie') res.setHeader(name,value);
    if(result.headers.has('set-cookie')) res.setHeader('set-cookie',result.headers.getSetCookie());
    res.writeHead(result.status); res.end(Buffer.from(await result.arrayBuffer()));
  },nativeReturn?'localhost':'127.0.0.1');
  let renewed=false;
  const oldFetch=globalThis.fetch;
  globalThis.fetch=async (input,init={})=>{
    const url=new URL(input), path=url.pathname;
    if(url.hostname!=='ganamosbet.net') throw new Error('Unexpected fixture origin');
    const headers=new Headers(init.headers);
    if(path==='/api/user/login' && init.method==='POST') {
      logins.push(path);
      if(scenario==='lobby rejected') return Response.json({status:1},{status:401});
      if(scenario==='manual document retry' && logins.length===1) return Response.json({status:1},{status:503});
      renewed=true;
      return Response.json({status:0},{headers:{'set-cookie':'session=fixture-renewed; Path=/; HttpOnly'}});
    }
    if(init.method && init.method!=='GET') {forbidden.push(path);throw new Error('Unexpected write');}
    if(path==='/api/user/check') {
      checks.push(path);
      if(scenario==='lobby rejected') return Response.json({status:1},{status:401});
      if(scenario.startsWith('lobby ') && checks.length<=2) return Response.json({status:1},{status:502});
      return Response.json({status:0,result:{username:'fixture-player',changed_password:true}});
    }
    if((path==='/slots' || path==='/home') && scenario.startsWith('lobby ')) {
      return new Response(html('<output>Verificando</output><script>function check(){fetch("/api/user/check").then(r=>r.json()).then(b=>{document.querySelector("output").textContent=b.result?"Sesión verificada":"Acceder"})}check()</script>'),{headers:{'content-type':'text/html'}});
    }
    if(path==='/home') {
      const links='<a href="'+first+'">Volcano Rising</a> <a href="'+second+'">DeadLine Survival</a>';
      // The live mobile cards use router links. SlotRedirect replaces the local
      // view, then the browser navigates to the URL returned by the provider.
      const router=nativeReturn?'<script>document.addEventListener("click",async e=>{const a=e.target.closest("a");if(!a)return;e.preventDefault();const provider=a.pathname.includes("rubyplay")?"/rubiplay/open_session":"/mascot/session";history.pushState({usr:{prevPath:"/home"}},"",a.pathname);const answer=await fetch(provider).then(r=>r.json());history.replaceState({},"","/home");location.replace(answer.launch)})</script>':'';
      const poster=earlyTap?'<img src="/fixture-lobby-poster" alt="">':'';
      return new Response(html(links+router+poster),{headers:{'content-type':'text/html'}});
    }
    if(path===second && (!renewed || !headers.get('cookie')?.includes('session=fixture-renewed'))) return Response.json({error:'expired'},{status:401});
    if(path===first || path===second) {
      const api=path===first?'/rubiplay/open_session':'/mascot/session';
      // Mirrors SlotRedirect. Only the simulated issuer returns the destination.
      const home='<a href="'+first+'">Volcano Rising</a> <a href="'+second+'">DeadLine Survival</a>';
      return new Response(html('<script>fetch('+JSON.stringify(api)+').then(r=>r.json()).then(r=>{const previous=history.state?.usr?.prevPath || "/slots";history.replaceState(null,"",previous);if(r.launch){location.replace(r.launch)}else{document.body.innerHTML='+JSON.stringify(home)+'}})</script>'),{headers:{'content-type':'text/html'}});
    }
    if(path==='/rubiplay/open_session' || path==='/mascot/session') {
      launches.push(path);
      if(scenario==='manual game retry' && path==='/mascot/session' && launches.length===2) return Response.json({error:'temporary'},{status:502});
      return Response.json({launch:player.origin+(path.includes('rubiplay')?'/volcano':'/deadline')});
    }
    forbidden.push(path); throw new Error('Unexpected fixture route');
  };
  const context=await browser.newContext({hasTouch:true,isMobile:true,viewport:{width:390,height:844},userAgent:engine==='webkit'?'Mozilla/5.0 (iPhone; Mobile)':'Mozilla/5.0 (Linux; Android 13; Mobile)'});
  const page=await context.newPage();
  await context.addCookies([{name:GATEWAY_SESSION_COOKIE,value:cookie,url:gateway.origin,httpOnly:true}]);
  async function visit(title,board,secondTitle=false) {
    if(new URL(page.url()).pathname==='/entry') {
      await page.evaluate(()=>window.dispatchEvent(new Event('gateway:load-casino')));
      await page.frameLocator('#gateway-casino').getByRole('link',{name:title}).tap();
    } else await page.getByRole('link',{name:title}).tap();
    if(secondTitle && scenario==='manual document retry') {
      await page.getByRole('heading',{name:'No pudimos abrir este juego'}).waitFor();
      assert.deepEqual(launches,['/rubiplay/open_session']);
      await page.getByRole('link',{name:'Reintentar'}).tap();
    }
    if(secondTitle && scenario==='manual game retry') {
      await page.waitForURL(gateway.origin+'/home');
      assert.deepEqual(launches,['/rubiplay/open_session','/mascot/session']);
      await page.getByRole('link',{name:title}).tap();
    }
    await page.waitForURL(player.origin+board);
    await page.getByRole('button',{name:'Reglas'}).tap();
    assert.equal(await page.locator('output').innerText(),'Reglas abiertas');
  }
  let finishPoster;
  try {
    if(earlyTap) {
      const posterReady=new Promise(resolve=>{finishPoster=resolve;});
      await context.route('**/fixture-lobby-poster',async route=>{
        await posterReady;
        await route.abort().catch(()=>{});
      });
    }
    if(nativeReturn) {
      await context.route('https://chat.test/**',route=>route.fulfill({contentType:'text/html',body:html(
        '<p>CBU de prueba</p><input placeholder="Escribí un mensaje"><script>parent.postMessage({source:"atrio-widget",type:"atrio.widget.ready",visibleEntry:true,presentation:{template:"atrio",shortcuts:[]}},"*")</script>'
      )}));
      await page.addInitScript(()=>{
        if(window.top===window && location.pathname==='/entry') {
          addEventListener('pagehide',()=>sessionStorage.setItem('fixture-return',location.href));
        }
      });
      await page.goto(gateway.origin+'/entry?gateway_chat=open&gateway_action=wallet');
      const chat=page.frameLocator('#gateway-chat-shell iframe');
      await chat.getByText('CBU de prueba').waitFor();
      await page.locator('#gateway-chat-backdrop').tap({position:{x:4,y:4}});
      assert.equal(await page.evaluate(()=>history.state.gatewayChatMinimized),true);
      const lobby=page.frameLocator('#gateway-casino');
      const firstLink=lobby.getByRole('link',{name:'Volcano Rising'});
      if(earlyTap) {
        await firstLink.waitFor();
        assert.notEqual(await lobby.locator('body').evaluate(body=>body.ownerDocument.readyState),'complete');
      }
      await firstLink.tap();
      await page.waitForURL(player.origin+'/volcano',{waitUntil:'commit'});
      await page.getByRole('button',{name:'Reglas'}).tap();
      assert.equal(await page.locator('output').innerText(),'Reglas abiertas');
      if(finishPoster) finishPoster();
      await page.goBack();
      await page.waitForURL(gateway.origin+'/**');
      const marked=entryRequests.find(url=>new URL(url).searchParams.get('gateway_return')==='home') ||
        await page.evaluate(()=>sessionStorage.getItem('fixture-return'));
      assert.ok(marked && new URL(marked).searchParams.get('gateway_return')==='home',
        'return entry was not marked: '+new URL(page.url()).pathname+'; observed '+entryRequests.map(url=>new URL(url).pathname+new URL(url).search));
      const traversed=new URL(page.url()).pathname;
      if(traversed==='/entry') {
        // A live BFCache restoration keeps the existing shell. Also test the
        // network rebuild Safari used on the reported phone.
        assert.equal(new URL(page.url()).searchParams.has('gateway_return'),false);
        await page.goto(marked);
      }
      await page.waitForURL(gateway.origin+'/home');
      assert.equal(await page.locator('#gateway-casino').count(),0);
      const launcher=page.getByRole('button',{name:'Abrir chat de Atrio'});
      await launcher.tap();
      const message = chat.getByRole('textbox');
      await message.fill('Sigo en el chat', {timeout:5000});
      assert.equal(await message.inputValue(),'Sigo en el chat');
      await page.locator('#gateway-chat-backdrop').tap({position:{x:4,y:4}});
      await page.getByRole('link',{name:'DeadLine Survival'}).tap();
      await page.waitForURL(player.origin+'/deadline');
      await page.getByRole('button',{name:'Reglas'}).tap();
      assert.deepEqual(slotDocuments,[first]);
      assert.deepEqual(launches,['/rubiplay/open_session','/mascot/session']);
      assert.deepEqual(boards,['/volcano','/deadline']);
      assert.deepEqual(forbidden,[]);
      console.log(engine,scenario,'Back to '+traversed+', next slot HTML requests = 0','PASS');
      return;
    }
    if(scenario.startsWith('lobby ')) {
      const embedded=scenario==='lobby embedded';
      const filtered=scenario==='lobby catalog';
      await page.goto(gateway.origin+(embedded?'/entry':filtered?'/slots?sP=mascot&fixture=discard':'/slots'));
      if(embedded) await page.evaluate(()=>window.dispatchEvent(new Event('gateway:load-casino')));
      const view=embedded?page.frameLocator('#gateway-casino'):page;
      const help=view.getByRole('button',{name:'Reintentar conexión'});
      await view.getByText('Acceder',{exact:true}).waitFor();
      if(scenario==='lobby rejected' || scenario==='lobby unmarked') {
        // Wait until the native resource entry exists and its observer can render.
        await page.waitForFunction(()=>performance.getEntriesByType('resource')
          .some(entry=>new URL(entry.name).pathname==='/api/user/check'));
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        assert.equal(await help.count(),0);
        assert.equal(logins.length,scenario==='lobby rejected'?1:0);
        assert.equal(checks.length,1);
      } else {
        await help.waitFor({timeout:5000});
        assert.equal(checks.length,2);
        if (embedded) {
          // /entry owns the chat; the catalog notice lives in #gateway-casino.
          await page.evaluate(()=>{
            const chat=document.createElement('section');
            chat.id='gateway-chat-shell';
            chat.dataset.open='true';
            document.body.append(chat);
          });
          await help.waitFor({state:'hidden',timeout:2500});
          await page.locator('#gateway-chat-shell').evaluate(chat=>{ chat.dataset.open='false'; });
          await help.waitFor({state:'visible',timeout:2500});
          assert.equal(checks.length,2);
        }
        if(scenario==='lobby overlays') {
          // The provider and chat can change the visible surface without a page load.
          for (const surface of ['age','chat','board','game']) {
            await page.evaluate(({surface,game})=>{
              if (surface==='game') {
                history.pushState({},'',game);
                window.dispatchEvent(new Event('gateway:casino-view-change'));
                return;
              }
              if (surface==='board') {
                // Some providers mount the board without changing the catalog URL.
                document.body.append(document.createElement('canvas'));
                return;
              }
              const overlay=document.createElement(surface==='age'?'dialog':'section');
              if (surface==='age') {
                overlay.textContent='Confirmá tu edad';
                overlay.style.cssText='width:200px;height:160px';
                document.body.append(overlay);
                overlay.showModal();
              } else {
                overlay.id='gateway-chat-shell';
                overlay.dataset.open='true';
                document.body.append(overlay);
              }
            },{surface,game:second});
            await help.waitFor({state:'hidden',timeout:2500});
            if (surface==='game') await page.goBack();
            else {
              const selector={age:'dialog[open]',chat:'#gateway-chat-shell',board:'canvas'}[surface];
              await page.locator(selector).evaluate(node=>node.remove());
            }
            await help.waitFor({state:'visible',timeout:2500});
            assert.equal(checks.length,2,'UI changes must not trigger another player check');
            assert.deepEqual(launches,[],'recovery must not launch a slot');
          }
        }
        if(scenario==='lobby hydrated') {
          // A balance left in the DOM is insufficient until the provider confirms identity.
          await page.evaluate(()=>{
            const header=document.createElement('header');
            header.className='header-mobile';
            header.innerHTML='<div class="header-mobile__balance"><span class="header-mobile__currency">ARS</span></div>';
            document.body.prepend(header);
          });
          await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
          assert.equal(await help.isVisible(),true);
          await page.locator('header.header-mobile').evaluate(header=>{header.hidden=true;});
        }
        if(scenario==='lobby native recovery' || scenario==='lobby hydrated') {
          await page.evaluate(()=>window.check());
        } else {
          await help.tap();
        }
        await view.getByText('Sesión verificada',{exact:true}).waitFor();
        if(scenario==='lobby native recovery') {
          await view.getByRole('button',{name:'Reabrir catálogo'}).waitFor();
          await view.getByRole('button',{name:'Cerrar'}).tap();
        }
        if(scenario==='lobby hydrated') {
          const reopen=view.getByRole('button',{name:'Reabrir catálogo'});
          await reopen.waitFor();
          await page.locator('header.header-mobile').evaluate(header=>{header.hidden=false;});
          await reopen.waitFor({state:'hidden',timeout:2500});
          assert.equal(await page.locator('#gateway-lobby-session-help').isVisible(),false);
        }
        await help.waitFor({state:'hidden'});
        assert.equal(checks.length,3);
        assert.equal(logins.length,0);
      }
      assert.equal(new URL(page.url()).pathname,embedded?'/entry':'/slots');
      if(filtered) assert.equal(new URL(page.url()).search,'?sP=mascot','the legitimate provider filter must survive the manual retry');
      assert.deepEqual(boards,[]);
      assert.deepEqual(launches,[]);
      assert.deepEqual(forbidden,[]);
      console.log(engine,scenario,'PASS');
      return;
    }
    await page.goto(gateway.origin+'/entry');
    await visit('Volcano Rising','/volcano');
    await page.goBack();
    await visit('DeadLine Survival','/deadline',true);
    await page.goBack();
    await visit('Volcano Rising','/volcano');
    assert.deepEqual(launches,['/rubiplay/open_session','/mascot/session',...(scenario==='manual game retry'?['/mascot/session']:[]),'/rubiplay/open_session']);
    assert.deepEqual(boards,['/volcano','/deadline','/volcano']);
    assert.equal(logins.length,scenario==='manual document retry'?2:1);
    assert.equal(checks.length,1);
    assert.deepEqual(forbidden,[]);
    console.log(engine, 'Volcano → Atrás → DeadLine → Atrás → Volcano',scenario,'PASS');
  } finally {
    if(finishPoster) finishPoster();
    globalThis.fetch=oldFetch;
    await context.close();
    for(const {app} of [gateway,player]) { app.closeAllConnections(); await new Promise(resolve=>app.close(resolve)); }
  }
}

const previousKey=process.env.SESSION_ENCRYPTION_KEY;
process.env.SESSION_ENCRYPTION_KEY=key;
const previousChat=process.env.INTERNAL_CHAT_EMBED_URL, previousSecret=process.env.INTERNAL_CHAT_GATEWAY_SECRET;
process.env.INTERNAL_CHAT_EMBED_URL='https://chat.test/embed';
process.env.INTERNAL_CHAT_GATEWAY_SECRET='fixture-secret-'.repeat(4);
try {
  for(const engine of [chromium,webkit]) await withTestBrowser(engine,async browser=>{
    await journey(browser,engine.name(),'native home return');
    for(const scenario of ['early lobby tap','renewal','manual document retry','manual game retry','lobby embedded','lobby catalog','lobby overlays','lobby rejected','lobby unmarked','lobby native recovery','lobby hydrated']) await journey(browser,engine.name(),scenario);
  });
} finally {
  if(previousChat===undefined) delete process.env.INTERNAL_CHAT_EMBED_URL; else process.env.INTERNAL_CHAT_EMBED_URL=previousChat;
  if(previousSecret===undefined) delete process.env.INTERNAL_CHAT_GATEWAY_SECRET; else process.env.INTERNAL_CHAT_GATEWAY_SECRET=previousSecret;
  if(previousKey===undefined) delete process.env.SESSION_ENCRYPTION_KEY;
  else process.env.SESSION_ENCRYPTION_KEY=previousKey;
}
