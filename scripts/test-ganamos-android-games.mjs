import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, stat } from 'node:fs/promises';
import { withTestBrowser } from '../../internal-chat/tests/helpers/browser-session.mjs';
import { authenticatedLobby, findBoard, games, isProvider, mascotControl, noChatOverGame, openGame } from './check-ganamos-android-games.mjs';

// Fixture del verificador físico. Intercepta toda navegación y nunca se conecta por ADB/CDP.
const { chromium } = createRequire(new URL('../frontend/package.json', import.meta.url))('playwright');
const origin = 'https://www.ganamosnet.icu';
const screenshotDir = await mkdtemp(join(tmpdir(), 'fixture-ganamos-android-'));
const report = [];
await withTestBrowser(chromium, async browser => {
  const context = await browser.newContext({ viewport: { width: 450, height: 850 }, serviceWorkers: 'block' });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    let html;
    if (url.origin === origin && url.pathname === '/slots') {
      html = `<header><span>0 ARS</span></header><input placeholder="Búsqueda"><section></section><script>
        document.querySelector('input').oninput=function(){
          if(this.value==='Deadline Survival'){
            document.querySelector('section').innerHTML='<a href="${games[0].path}">Deadline Survival</a>';
            const cover=document.createElement('div'); cover.style='position:fixed;inset:0;z-index:2';
            document.body.append(cover);setTimeout(()=>cover.remove(),1200);
          }
        };</script>`;
    } else if (url.origin === origin && url.pathname === games[0].path) {
      html = '<iframe style="width:400px;height:800px" src="https://qa.t-t-t.games/fixture"></iframe>';
    } else if (url.hostname === 'qa.t-t-t.games' && url.pathname === '/fixture') {
      html = `<canvas width="280" height="280"></canvas><button onclick="this.hidden=true;document.querySelector('main').hidden=false">Toca para empezar a jugar</button>
        <main hidden><button onclick="this.className='tabActive';document.querySelector('span').innerText='Tiempo'">Mis apuestas</button><span>Jugador</span></main>`;
    } else return route.abort();
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
  });
  const page = await context.newPage();
  await page.goto(origin + '/slots');
  assert.ok(await authenticatedLobby(page));
  const timing = await openGame(page, games[0]);
  assert.ok(timing.cardReadyMs >= 900 && timing.clickMs >= 0);
  const board = await findBoard(page, games[0]);
  assert.ok(isProvider(board.frame, games[0]));
  assert.equal(isProvider({ url: () => 'https://t-t-t.games.unverified.example/fixture' }, games[0]), false);
  await noChatOverGame(page);
  const shot = join(screenshotDir, 'cabecera.png');
  assert.equal(await mascotControl(board.frame, shot), true);
  assert.ok((await stat(shot)).size > 0);
  report.push('Filtro, espera del indicador, tarjeta, host del proveedor, tablero y control de Mascot.');
  await page.goBack();
  await page.locator('header').evaluate(header => { header.textContent = 'Acceder'; });
  assert.equal(await authenticatedLobby(page), false);
  report.push('El lobby que exige acceder no aprueba.');
  await context.close();
});
console.log(report.join('\n'));
