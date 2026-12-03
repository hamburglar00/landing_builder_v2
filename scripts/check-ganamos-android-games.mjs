// QA asistida y optativa. Manual y requisitos en docs/validation/QA_ANDROID_JUEGOS_REALES.md.
// El modo predeterminado solo muestra el plan. No lo importa ningún workflow de CI.
import { execFileSync } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { setTimeout as pause } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

const require = createRequire(new URL('../frontend/package.json', import.meta.url));
const origins = new Set(['https://www.ganamosnet.icu', 'https://ganamosnet.icu']);
const lobbyPaths = new Set(['/entry', '/home', '/slots']);
const games = [
  { title: 'Deadline Survival', path: '/slots/mascot/deadline_survival', domain: 't-t-t.games' },
  { title: 'Volcano Rising', path: '/slots/rubyplay/rp_558', domain: 'prrplt3.com' },
];
const lobbyWaitMs = 60_000; // Una respuesta fallida puede llegar a los 52 s.

class QAStop extends Error {}
function need(condition, reason) { if (!condition) throw new QAStop(reason); }
function inGateway(frame) {
  try { return origins.has(new URL(frame.url()).origin); } catch { return false; }
}
function isLobby(frame) {
  return inGateway(frame) && lobbyPaths.has(new URL(frame.url()).pathname.replace(/\/$/, ''));
}
function isProvider(frame, game) {
  try {
    const url = new URL(frame.url());
    return url.protocol === 'https:' && (url.hostname === game.domain || url.hostname.endsWith('.' + game.domain));
  } catch { return false; }
}
async function eventually(probe, reason, timeout = 90_000) {
  const end = Date.now() + timeout;
  do {
    // Un iframe puede desaparecer entre seleccionar y leerlo durante una navegación.
    const result = await probe().catch(error => { if (error instanceof QAStop) throw error; });
    if (result) return result;
    await pause(500);
  } while (Date.now() < end);
  throw new QAStop(reason);
}

function verifyAndroid(adb, port) {
  const read = (...args) => execFileSync(adb, args, { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const serial = read('-d', 'get-serialno');
  need(serial && serial !== 'unknown' && read('-d', 'get-state') === 'device', 'No se encontró un Android físico autorizado por USB.');
  need(read('-d', 'shell', 'getprop', 'ro.kernel.qemu') !== '1', 'El dispositivo es un emulador.');
  need(read('forward', '--list').split(/\r?\n/).some(line => {
    const [device, local, remote] = line.trim().split(/\s+/);
    return device === serial && local === 'tcp:' + port && remote === 'localabstract:chrome_devtools_remote';
  }), 'El puerto no está asociado a Chrome del teléfono por USB.');
}

async function visible(loc) {
  return loc.first().isVisible().catch(() => false);
}
async function authenticatedLobby(page) {
  if (!isLobby(page.mainFrame())) return false;
  let accountVisible = false;
  for (const frame of page.frames().filter(isLobby)) {
    const headers = frame.locator('header, [role="banner"], [class*="header" i]');
    const login = headers.getByText(/^(acceder|ingresar|iniciar sesi[oó]n)$/i).filter({ visible: true });
    if (await visible(login)) return false;
    if (await visible(headers.getByText(/\bARS\b|^\$\s*[\d.,]+$/i).filter({ visible: true }))) accountVisible = true;
  }
  return accountVisible;
}
async function steadyReturn(page) {
  const backAt = Date.now();
  await page.goBack({ waitUntil: 'commit', timeout: 20_000 }).catch(() => {});
  await eventually(() => authenticatedLobby(page), 'Atrás no devolvió al lobby con saldo visible.');
  const start = Date.now();
  do {
    need(await authenticatedLobby(page), 'El lobby perdió la presentación de cuenta autenticada después de volver.');
    await pause(1000);
  } while (Date.now() - start < lobbyWaitMs);
  need(await authenticatedLobby(page), 'Se perdió el acceso al finalizar la observación del lobby.');
  return { backToLobbyMs: start - backAt, observedLobbyMs: Date.now() - start };
}
async function openGame(page, game) {
  const selectionStarted = Date.now();
  let searched = false;
  let enteredSlots = false;
  const card = await eventually(async () => {
    for (const frame of page.frames().filter(isLobby)) {
      const links = frame.locator('a[href*="' + game.path + '"]').filter({ visible: true });
      for (const link of await links.all()) {
        const href = new URL(await link.getAttribute('href'), frame.url());
        if (origins.has(href.origin) && href.pathname.replace(/\/$/, '') === game.path) return link;
      }
      if (!enteredSlots && new URL(frame.url()).pathname.replace(/\/$/, '') === '/home') {
        const catalog = frame.locator('a[href="/slots"], a[href="/slots/"]').filter({ visible: true }).first();
        if (await visible(catalog)) {
          await catalog.click({ timeout: 1800 });
          enteredSlots = true;
        }
      }
      if (!searched && new URL(frame.url()).pathname.replace(/\/$/, '') === '/slots') {
        const search = frame.getByPlaceholder(/buscar|b[uú]squeda|search/i).filter({ visible: true });
        if (await search.count() === 1) {
          await search.fill(game.title, { timeout: 1500 });
          await search.press('Enter', { timeout: 2500 });
          // Android puede mantener abierto el teclado tras enviar la búsqueda.
          // Cerrarlo devuelve al catálogo la superficie normal de toque.
          await search.blur({ timeout: 1500 });
          searched = true;
        }
      }
    }
  }, 'La tarjeta del catálogo no estuvo disponible. No se navegó por URL directa.');
  // Los indicadores de carga del casino pueden interceptar toques durante casi un minuto.
  // Trial espera a que el control realmente acepte el toque sin atravesar ese indicador.
  await card.click({ trial: true, timeout: 90_000 }).catch(() => {
    throw new QAStop('La tarjeta de ' + game.title + ' no admitió el toque en 90 s. Comprobá si el catálogo muestra un indicador de carga.');
  });
  const startedAt = Date.now();
  await card.click({ timeout: 90_000, noWaitAfter: true }).catch(() => {
    throw new QAStop('La tarjeta de ' + game.title + ' cambió o dejó de responder antes de completar el toque.');
  });
  return { startedAt, cardReadyMs: startedAt - selectionStarted, clickMs: Date.now() - startedAt };
}
async function findBoard(page, game) {
  return eventually(async () => {
    for (const frame of page.frames().filter(item => isProvider(item, game))) {
      if (game === games[1] && !/volcano rising.*rubyplay/i.test(await frame.title())) continue;
      const canvases = frame.locator('canvas').filter({ visible: true });
      for (const canvas of await canvases.all()) {
        const box = await canvas.boundingBox();
        if (box && box.width >= 150 && box.height >= 150) return { frame, canvas };
      }
    }
  }, 'No se encontró la superficie del proveedor esperado.', 120_000);
}
async function noChatOverGame(page) {
  for (const frame of page.frames().filter(inGateway)) {
    for (const loc of await frame.locator('#gateway-chat-button, #gateway-chat-shell').all()) {
      const coversGame = await loc.evaluate(el => {
        const box = el.getBoundingClientRect();
        if (!box.width || !box.height) return false;
        const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return Boolean(top && el.contains(top));
      }).catch(() => false);
      need(!coversGame, 'La burbuja o el chat está visible sobre el juego.');
    }
  }
}

async function mascotControl(frame, screenshotPath) {
  const start = frame.getByText(/toca para empezar a jugar/i).filter({ visible: true }).first();
  const tab = frame.getByText('Mis apuestas', { exact: true }).filter({ visible: true }).first();
  await eventually(async () => {
    if (await visible(start)) { await start.click({ timeout: 1800 }); return true; }
    return visible(tab);
  }, 'Mascot no habilitó la entrada al tablero.');
  const label = text => frame.getByText(text, { exact: true }).filter({ visible: true }).first();
  await eventually(() => visible(label('Jugador')), 'No se vio la grilla inicial de jugadores en Mascot.');
  need(!await visible(label('Tiempo')), 'Mascot ya mostraba la columna final antes de tocar el control.');
  await tab.click({ timeout: 5000 });
  await eventually(async () => {
    const selected = (await tab.getAttribute('class') || '').toLowerCase().includes('tabactive') || await tab.getAttribute('aria-selected') === 'true';
    return selected && await visible(label('Tiempo')) && !await visible(label('Jugador'));
  }, 'El tablero no cambió de Jugador a Tiempo al tocar Mis apuestas.', 12_000);
  // Exclusivamente la etiqueta pública de la cabecera. Nunca la tabla de jugadores.
  const header = label('Tiempo');
  const size = await header.boundingBox();
  if (size && size.width <= 150 && size.height <= 64) {
    const pixels = await header.screenshot({ timeout: 5000 });
    const sharp = require('sharp');
    const { width, height } = await sharp(pixels).metadata();
    if (width <= 2 || height <= 2) return false;
    // Un píxel del elemento contiguo puede entrar por el redondeo del recorte.
    const interior = await sharp(pixels).extract({ left: 1, top: 1, width: width - 2, height: height - 2 }).png().toBuffer();
    const { channels } = await sharp(interior).stats();
    if (channels.slice(0, 3).some(channel => channel.min !== channel.max)) {
      await writeFile(screenshotPath, pixels);
      return true;
    }
  }
  return false;
}
async function operatorAnswer(prompt) {
  if (!process.stdin.isTTY) return '';
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try { return (await terminal.question(prompt, { signal: AbortSignal.timeout(120_000) })).trim(); }
  catch { return ''; } finally { terminal.close(); }
}
async function rubyControl(board, screenshotPath) {
  console.log('En el teléfono, verificá las líneas de símbolos, cambiá sólo la selección de apuesta y comprobá el cambio de importe. Nunca toques Girar.');
  const confirmed = await operatorAnswer('Escribí CONTROL si viste el tablero y el importe cambió. Enter deja el caso pendiente. ');
  if (confirmed !== 'CONTROL') return { status: 'pendiente-control-visual' };
  const { frame, canvas } = board;
  need(isProvider(frame, games[1]) && await visible(canvas), 'El tablero cambió antes de registrar la confirmación visual.');
  const clear = await operatorAnswer('¿El recorte central del tablero contiene únicamente símbolos, sin datos personales, saldo ni identificadores? Escribí LIMPIO para guardarlo, o Enter para omitirlo. ');
  if (clear !== 'LIMPIO') return { status: 'control-confirmado-por-operador' };
  const sharp = require('sharp');
  const image = sharp(await canvas.screenshot({ timeout: 5000 }));
  const { width, height } = await image.metadata();
  await image.extract({ left: Math.floor(width * .35), top: Math.floor(height * .37), width: Math.floor(width * .30), height: Math.floor(height * .18) }).png().toFile(screenshotPath);
  return { status: 'control-confirmado-por-operador', screenshot: 'ruby-carretes.png' };
}

async function returnToChat(page) {
  if (page.frames().some(f => isLobby(f) && new URL(f.url()).pathname === '/slots')) {
    let home;
    for (const frame of page.frames().filter(isLobby)) {
      const links = frame.locator('a[href="/home"], a[href="/home/"]').filter({ visible: true });
      if (await links.count()) { home = links.first(); break; }
    }
    need(home, 'Falta verificar el regreso a Inicio desde el catálogo.');
    await home.click({ timeout: 8000 });
  }
  const opener = await eventually(async () => {
    if (!await authenticatedLobby(page)) return false;
    for (const frame of page.frames().filter(isLobby)) {
      const bubble = frame.getByRole('button', { name: 'Abrir chat de Atrio', exact: true });
      if (await visible(bubble)) {
        await bubble.click({ trial: true, timeout: 800 });
        return bubble;
      }
    }
  }, 'La burbuja no quedó visible y tocable al regresar a Inicio.', 25_000);
  await opener.click({ timeout: 5000 });
  await eventually(async () => {
    for (const frame of page.frames().filter(isLobby)) {
      const minimize = frame.locator('#gateway-chat-button[aria-expanded="true"]');
      if (await minimize.count() && await visible(frame.locator('#gateway-chat-shell'))) return true;
    }
    return false;
  }, 'El toque final no abrió el chat.', 12_000);
}

async function main() {
  const { values } = parseArgs({ options: {
    'run-on-qa-android': { type: 'boolean' }, 'dry-run': { type: 'boolean' },
    'cdp-port': { type: 'string', default: '9222' }, adb: { type: 'string', default: 'adb' },
    release: { type: 'string' },
  } });
  need(/^\d{1,5}$/.test(values['cdp-port']) && Number(values['cdp-port']) > 0 && Number(values['cdp-port']) <= 65535, 'Puerto CDP inválido.');
  need(!values.release || /^[\da-f]{7,40}$/i.test(values.release), 'La versión debe ser un SHA de Git.');
  if (!values['run-on-qa-android'] || values['dry-run']) {
    console.log('Plan sin conexión: Deadline Survival → Atrás → Volcano Rising → Atrás → Inicio con chat. Solo controles sin apuesta. RubyPlay requiere confirmación visual.');
    return 0;
  }
  need(!process.env.CI && !process.env.DEBUG && !process.env.PWDEBUG, 'Esta prueba requiere una terminal de QA local con el registro de depuración desactivado.');
  verifyAndroid(values.adb, values['cdp-port']);
  const { chromium } = require('playwright');
  const browser = await chromium.connectOverCDP('http://127.0.0.1:' + values['cdp-port'], { timeout: 7000 });
  const tabs = browser.contexts().flatMap(context => context.pages()).filter(page => isLobby(page.mainFrame()));
  need(tabs.length === 1, 'Dejá una sola pestaña de Ganamos NET en Inicio o Slots con la cuenta de QA.');
  const page = tabs[0];
  need(await page.evaluate(() => /Android/.test(navigator.userAgent)), 'Chrome conectado no se identificó como Android.');
  need(await authenticatedLobby(page), 'Debe estar abierta una sesión de QA con el saldo visible en la cabecera.');
  const dir = await mkdtemp(join(tmpdir(), 'qa-ganamos-android-'));
  const report = { createdAt: new Date().toISOString(), browser: 'Chrome Android físico USB', chrome: browser.version(), release: values.release || null, games: [], result: 'incompleto' };
  try {
    for (const game of games) {
      const run = { title: game.title, status: 'pendiente', returnedWithAccount: false };
      report.games.push(run);
      console.log('Buscando la tarjeta de ' + game.title + '. Podés usar el filtro o desplazar el catálogo hasta que se vea.');
      // El reloj comienza al tocar la tarjeta, fuera de la espera de selección del operador.
      const { startedAt, cardReadyMs, clickMs } = await openGame(page, game);
      run.cardReadyMs = cardReadyMs;
      run.clickMs = clickMs;
      const board = await findBoard(page, game);
      run.providerSurfaceMs = Date.now() - startedAt;
      await noChatOverGame(page);
      if (game === games[0]) {
        const captured = await mascotControl(board.frame, join(dir, 'mascot-tiempo.png'));
        run.status = 'control-comprobado';
        if (captured) run.screenshot = 'mascot-tiempo.png';
        run.controlMs = Date.now() - startedAt;
      } else Object.assign(run, await rubyControl(board, join(dir, 'ruby-carretes.png')));
      await noChatOverGame(page);
      Object.assign(run, await steadyReturn(page));
      run.returnedWithAccount = true;
    }
    await returnToChat(page);
    report.bubbleOpenedChatOnHome = true;
    report.result = report.games.some(item => item.status.startsWith('pendiente')) ? 'pendiente-visual' : 'completo';
  } catch (error) { report.issue = error instanceof QAStop ? error.message : 'Falló una interacción del navegador. Verificá el juego o el estado del lobby en el dispositivo.'; }
  finally {
    await writeFile(join(dir, 'resultado.json'), JSON.stringify(report, null, 2) + '\n');
    console.log('Resultado ' + report.result + '. Evidencia local en ' + dir);
  }
  return report.result === 'completo' ? 0 : 1;
}
// La salida del proceso desconecta CDP y deja abiertas la sesión y las pestañas del teléfono.
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().then(code => process.exit(code), error => { console.error(error instanceof QAStop ? error.message : 'No se pudo iniciar el QA físico. Revisá los requisitos del manual.'); process.exit(1); });
}
export { authenticatedLobby, findBoard, games, isProvider, mascotControl, noChatOverGame, openGame };
