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
    export {renderGatewayEntryShell} from './src/lib/gateway-entry-shell';
    export {createGatewaySession,encryptGatewaySession,GATEWAY_SESSION_COOKIE} from './src/lib/gateway-session';
  `},
});
const loaded = {exports:{}};
new Function('module','exports','require',compiled.outputFiles[0].text)(loaded,loaded.exports,createRequire(root + 'package.json'));
const { NextRequest,proxyToGanamos,renderGatewayEntryShell,createGatewaySession,encryptGatewaySession,GATEWAY_SESSION_COOKIE }=loaded.exports;
const first = '/slots/rubyplay/rp_558';
const second = '/slots/mascot/deadline_survival';
const key = '9'.repeat(64);
const cookie = encryptGatewaySession(createGatewaySession({
  upstreamCookies:'session=fixture-initial',username:'fixture-player',password:'fixture-pass',
  identity:{advisorSlug:'fixture',targetProvider:'ganamos_net',playerId:'11111111-1111-4111-8111-111111111111',playerProviderAccountId:'22222222-2222-4222-8222-222222222222'},
}),key);
const html = body => '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>'+body+'</body></html>';
const server = async handler => {
  const app = createServer((req,res) => Promise.resolve(handler(req,res)).catch(error => {
    console.error(error); res.writeHead(500); res.end();
  }));
  await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));
  return {app,origin:'http://127.0.0.1:'+app.address().port};
};

async function journey(browser, engine, scenario) {
  const boards=[], launches=[], logins=[], checks=[], forbidden=[];
  const player = await server((req,res) => {
    const path = new URL(req.url,'http://fixture.test').pathname;
    if (!['/volcano','/deadline'].includes(path)) { res.writeHead(204); return res.end(); }
    boards.push(path);
    res.setHeader('content-type','text/html;charset=utf-8');
    res.end(html('<h1>'+path.slice(1)+'</h1><button onclick="document.querySelector(\'output\').textContent=\'Reglas abiertas\'">Reglas</button><output></output>'));
  });
  const gateway = await server(async (req,res) => {
    const url = new URL(req.url,gateway.origin);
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
    if (url.pathname === '/entry') {
      res.setHeader('content-type','text/html;charset=utf-8');
      return res.end(renderGatewayEntryShell('/home','#11001f','Ganamos NET',{topLevelSlots:true}));
    }
    if (![first,second,'/home','/slots','/api/user/check','/rubiplay/open_session','/mascot/session'].includes(url.pathname)) {
      res.writeHead(204); return res.end();
    }
    const result=await proxyToGanamos(new NextRequest(url,{headers:req.headers,method:req.method}));
    for(const [name,value] of result.headers) if(name!=='set-cookie') res.setHeader(name,value);
    if(result.headers.has('set-cookie')) res.setHeader('set-cookie',result.headers.getSetCookie());
    res.writeHead(result.status); res.end(Buffer.from(await result.arrayBuffer()));
  });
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
    if(path==='/home') return new Response(html('<a href="'+first+'">Volcano Rising</a> <a href="'+second+'">DeadLine Survival</a>'),{headers:{'content-type':'text/html'}});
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
  try {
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
        if(scenario==='lobby native recovery') {
          await page.evaluate(()=>window.check());
        } else {
          await help.tap();
        }
        await view.getByText('Sesión verificada',{exact:true}).waitFor();
        if(scenario==='lobby native recovery') {
          await view.getByRole('button',{name:'Reabrir catálogo'}).waitFor();
          await view.getByRole('button',{name:'Cerrar'}).tap();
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
    globalThis.fetch=oldFetch;
    await context.close();
    for(const {app} of [gateway,player]) { app.closeAllConnections(); await new Promise(resolve=>app.close(resolve)); }
  }
}

const previousKey=process.env.SESSION_ENCRYPTION_KEY;
process.env.SESSION_ENCRYPTION_KEY=key;
try {
  for(const engine of [chromium,webkit]) await withTestBrowser(engine,async browser=>{
    for(const scenario of ['renewal','manual document retry','manual game retry','lobby embedded','lobby catalog','lobby overlays','lobby rejected','lobby unmarked','lobby native recovery']) await journey(browser,engine.name(),scenario);
  });
} finally {
  if(previousKey===undefined) delete process.env.SESSION_ENCRYPTION_KEY;
  else process.env.SESSION_ENCRYPTION_KEY=previousKey;
}
