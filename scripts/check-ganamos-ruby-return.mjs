// Run with node scripts/check-ganamos-ruby-return.mjs. All hosts and launch results are local fixtures.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { withTestBrowser } from '../../internal-chat/tests/helpers/browser-session.mjs';

const require = createRequire(new URL('../frontend/package.json', import.meta.url));
const { build } = require('esbuild');
const { chromium, webkit } = require('playwright');
const root = fileURLToPath(new URL('../../ganamos-gateway/', import.meta.url));
const bundle = await build({
  absWorkingDir: root, tsconfig: root + 'tsconfig.json', bundle: true, write: false, platform: 'node', format: 'esm',
  stdin: { resolveDir: root, loader: 'ts', contents: `
    import {renderGatewayEntryShell} from './src/lib/gateway-entry-shell';
    import {rewriteGanamosHtml} from './src/lib/html-rewriter';
    import {getProviderConfig} from './src/lib/skin-registry';
    export const entry = renderGatewayEntryShell('/home','#11001f','Fixture',{topLevelSlots:true});
    export function slot(script, restore) {
      return rewriteGanamosHtml('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"></head><body><main>Abriendo</main><script>'+script+'</script></body></html>',
        {appId:'ganamos_net_gateway',displayName:'Fixture',provider:getProviderConfig(),mobileSlotEntry:restore});
    }` },
});
const { entry, slot } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const origin = 'https://gateway.test';
const game = '/slots/rubyplay/rp_558';
const scenarios = [
  { name: 'without restoration the native default returns to catalog', source: '/home', result: 'reject', expected: '/slots', restore: false },
  { name: 'from home, launch rejected', source: '/home', result: 'reject', expected: '/home' },
  { name: 'from home, launcher succeeded', source: '/home', result: 'success', expected: '/home' },
  { name: 'from catalog', source: '/slots', result: 'reject', expected: '/slots' },
  { name: 'direct link', source: null, result: 'reject', expected: '/slots' },
  { name: 'blocked storage', source: '/home', result: 'reject', expected: '/slots', storageBlocked: true },
  { name: 'stalled client', source: '/home', result: 'stalled', expected: '/home' },
  { name: 'off-center embedded provider player, no recovery overlay', source: '/home', result: 'embedded', expected: '/home' },
];

for (const engine of [chromium, webkit]) await withTestBrowser(engine, async browser => {
  for (const scenario of scenarios) {
    const context = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    try {
      const page = await context.newPage();
      if (scenario.result === 'embedded') await page.clock.install();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.addInitScript(({ game, blocked }) => {
        if (blocked) Object.defineProperty(window,'sessionStorage',{get(){throw new Error('Storage unavailable');}});
        if (location.pathname === game) history.replaceState({idx:4,usr:{testField:7}},'');
      }, {game,blocked:scenario.storageBlocked});
      let gameRequests = 0, providerRequests = 0;
      const diagnostics = [];
      await context.route('**/*', async route => {
        const { origin: host, pathname } = new URL(route.request().url());
        if (host === 'https://game.test' && pathname === '/launcher') {
          providerRequests++;
          return route.fulfill({contentType:'text/html',body:'<h1>Tablero</h1>'});
        }
        if (host !== origin) return route.abort();
        if (pathname === '/api/ruby-launch-diagnostic') {
          assert.equal(route.request().method(),'POST');
          assert.equal(route.request().headers().referer,undefined);
          diagnostics.push(route.request().postDataJSON());
          return route.fulfill({status:204});
        }
        if (pathname === '/rubiplay/game_list') return route.fulfill({status:503,contentType:'application/json',body:'{}'});
        if (pathname === '/entry') return route.fulfill({contentType:'text/html',body:entry});
        if (pathname === '/home' || pathname === '/slots') {
          const link = scenario.source === '/slots' && pathname === '/home' ? '/slots' : game;
          return route.fulfill({contentType:'text/html',body:'<h1>Lobby</h1><a href="'+link+'">Continuar</a>'});
        }
        if (pathname === game) {
          gameRequests++;
          // Mobile SlotRedirect replaces its route with the previous native page (default /slots).
          // It then follows the provider's URL on success. On rejection it stays in that page.
          const script = `
            const state = history.state;
            const prev = state.usr.prevPath || '/slots';
            window.observed = {prev,idx:state.idx,field:state.usr.testField};
            ${scenario.result === 'embedded' ? `const frame=document.createElement('iframe');frame.style.cssText='position:fixed;right:10px;bottom:25px;width:152px;height:120px';frame.srcdoc='<button>Juego</button>';document.body.appendChild(frame);` : ''}
            window.finish = () => {
              history.replaceState({usr:null,idx:state.idx},'',prev);
              ${scenario.result === 'success' ? "location.replace('https://game.test/launcher');" : ''}
            };`;
          return route.fulfill({contentType:'text/html',body:slot(script,scenario.restore !== false)});
        }
        return route.fulfill({status:204});
      });
      if (scenario.source) {
        await page.goto(origin + '/entry');
        await page.evaluate(() => window.dispatchEvent(new Event('gateway:load-casino')));
        const link = page.frameLocator('#gateway-casino').getByRole('link',{name:'Continuar'});
        if (scenario.source === '/slots') { await link.tap(); await page.waitForFunction(() => document.querySelector('#gateway-casino').contentDocument.location.pathname === '/slots'); }
        await link.tap();
      } else await page.goto(origin + game);
      await page.waitForURL(origin + game);
      await page.waitForFunction(() => window.observed);
      assert.deepEqual(await page.evaluate(() => window.observed),{prev:scenario.expected,idx:4,field:7});
      assert.equal(await page.locator('#gateway-slot-launch-help').count(),0);
      if (scenario.result === 'stalled') {
        await page.evaluate(async () => {
          await fetch('/rubiplay/game_list?partner_name=private-fixture').then(r => r.text());
          const script = document.createElement('script');
          document.head.appendChild(script);
          script.dispatchEvent(new Event('error'));
          window.dispatchEvent(new ErrorEvent('error',{message:'private failure',error:new Error('private error')}));
        });
        await page.locator('#gateway-slot-launch-help').waitFor({timeout:26000});
        await page.waitForFunction(() => document.querySelector('#gateway-slot-launch-help'));
        await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
        await page.getByRole('link',{name:'Abrir el chat'}).tap();
        await page.waitForURL(origin + '/home?gateway_chat=open');
      } else if (scenario.result === 'embedded') {
        await page.clock.fastForward(21000);
        await page.frameLocator('iframe').getByRole('button',{name:'Juego'}).tap();
        assert.equal(await page.locator('#gateway-slot-launch-help').count(),0);
      } else {
        await page.evaluate(() => { window.finish(); });
        await page.waitForURL(scenario.result === 'success' ? 'https://game.test/launcher' : origin + scenario.expected);
      }
      assert.equal(gameRequests,1);
      assert.equal(providerRequests,scenario.result === 'success' ? 1 : 0);
      if (scenario.result === 'stalled') {
        assert.equal(diagnostics.length,1);
        assert.equal(diagnostics[0].scriptError,true);
        assert.equal(diagnostics[0].runtimeError,true);
        assert.equal(diagnostics[0].session,'not_observed');
        assert.equal(typeof diagnostics[0].catalog,'object');
        assert.ok(diagnostics[0].catalog.status === null || diagnostics[0].catalog.status === 503);
        assert.ok(!JSON.stringify(diagnostics).includes('private'));
      } else assert.equal(diagnostics.length,0);
      assert.deepEqual(errors,[]);
      console.log(engine.name(), scenario.name, 'PASS');
    } finally { await context.close(); }
  }
});
