import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { withTestBrowser } from '../../internal-chat/tests/helpers/browser-session.mjs';

const require = createRequire(new URL('../frontend/package.json', import.meta.url));
const { chromium, webkit } = require('playwright');
const root = fileURLToPath(new URL('../../ganamos-gateway/', import.meta.url));
const build = await require('esbuild').build({
  absWorkingDir: root, bundle: true, write: false, platform: 'node', format: 'esm', tsconfig: root + 'tsconfig.json',
  stdin: { resolveDir: root, loader: 'ts', contents: `
    import { rewriteGanamosHtml } from './src/lib/html-rewriter';
    import { getProviderConfig } from './src/lib/skin-registry';
    export function render(body:string, enabled:boolean, slot:boolean) {
      const provider = getProviderConfig();
      return rewriteGanamosHtml('<!doctype html><html><head></head><body>'+body+'</body></html>', {
        appId:'ganamos_net_gateway',displayName:'Ganamos NET',provider,mobileSlotEntry:slot,
        lobbySessionRecovery:true,chatEmbedUrl:enabled?'https://chat.invalid/fixture':undefined
      });
    }` }
});
const { render } = await import('data:text/javascript;base64,' + Buffer.from(build.outputFiles[0].text).toString('base64'));
const origin = 'https://gateway.test';
const slot = '/slots/mascot/deadline_survival';
const marker = 'data-ganamos-return-check';
const body = '<header class="header-mobile"><div class="header-mobile__button"><button><span class="header-mobile__button-text">Acceder</span></button></div></header><button id="other">Más juegos</button><section id="chat">Conversación</section><dialog open><button>Confirmar edad</button></dialog>';

for (const engine of [chromium, webkit]) await withTestBrowser(engine, async browser => {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  let enabled = true, responseStatus = 200, calls = 0;
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === slot || url.pathname === '/home') return route.fulfill({ contentType: 'text/html', body: render(body, enabled, url.pathname === slot) });
    if (url.pathname === '/api/user/check') {
      calls++;
      return route.fulfill({ status: responseStatus, contentType: 'application/json', headers: responseStatus === 200 ? { 'server-timing': 'ganamos_identity_verified' } : {}, body: '{}' });
    }
    return route.fulfill({status:204,body:''});
  });
  const page = await context.newPage();
  const guest = page.locator('header button');
  const pending = () => page.locator('html[' + marker + ']').count();
  async function backFromGame() {
    await page.goto(origin + slot);
    assert.equal(await pending(), 0);
    assert.equal(await guest.isVisible(), true);
    await page.goto(origin + '/home'); // new document, as in a rebuilt Safari lobby
  }
  await page.goto(origin + '/home');
  assert.equal(await pending(), 0);
  assert.equal(await guest.isVisible(), true);
  enabled = false;
  await backFromGame();
  assert.equal(await guest.isVisible(), true);
  enabled = true;
  for (const rejection of [401, 403, 502]) {
    await backFromGame();
    assert.equal(await pending(), 1);
    assert.equal(await guest.isVisible(), false);
    assert.equal(await page.locator('#other').isVisible(), true);
    assert.equal(await page.locator('#chat').isVisible(), true);
    assert.equal(await page.getByRole('button', { name: 'Confirmar edad' }).isVisible(), true);
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor), 'rgb(17, 0, 31)');
    responseStatus = rejection;
    await sendNativeIdentityCheck();
    await guest.waitFor({ state: 'visible', timeout: 1800 });
    assert.equal(await pending(), 0);
  }
  function sendNativeIdentityCheck() {
    return page.evaluate(() => new Promise(resolve => {
      const request = new XMLHttpRequest();
      request.open('GET', '/api/user/check');
      request.onloadend = () => resolve();
      request.send();
    }));
  }
  await backFromGame();
  responseStatus = 200;
  await sendNativeIdentityCheck();
  assert.equal(await page.locator('header button').isVisible(), false);
  await page.evaluate(() => {
    const balance = document.createElement('div');
    balance.className='header-mobile__balance';
    balance.innerHTML='<span class="header-mobile__currency">ARS</span>';
    document.querySelector('header').replaceChildren(balance);
  });
  await page.waitForFunction(flag => !document.documentElement.hasAttribute(flag), marker);
  assert.equal(await page.getByText('ARS',{exact:true}).isVisible(), true);
  await backFromGame();
  await guest.waitFor({ state:'visible', timeout:6500 }); // missing check never strands a real guest
  assert.equal(await pending(), 0);
  assert.equal(calls, 4); // only the fixture's explicit read requests
  await context.close();
  console.log(engine.name(), 'guest/return, native CTA, real balance, 401/403/502, bounded fallback and no extra lookup PASS');
});
