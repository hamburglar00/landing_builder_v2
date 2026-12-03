// node --env-file=<test-account.env> scripts/check-ganamos-lobby-cache.mjs [--device=desktop|android|iphone] [--verify-local] [--expect-edge-hits]
// Only test credentials, an in-memory browser session and read-only lobby navigation are used.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';

const require = createRequire(new URL('../frontend/package.json', import.meta.url));
const { chromium, webkit, devices } = require('playwright');
const device = process.argv.find(arg => arg.startsWith('--device='))?.slice('--device='.length) ?? 'desktop';
assert.ok(['desktop', 'android', 'iphone'].includes(device), 'Expected desktop, android or iphone.');
const browserSettings = device === 'iphone' ? devices['iPhone 13'] : device === 'android' ? devices['Pixel 7'] : {};
const origin = 'https://www.ganamosnet.icu';
const expectEdgeHits = process.argv.includes('--expect-edge-hits');
const verifyLocal = process.argv.includes('--verify-local') || expectEdgeHits;
const username = process.env.GANAMOS_NET_TEST_USERNAME;
const password = process.env.GANAMOS_NET_TEST_PASSWORD;
assert.ok(username && password, 'Use the existing GANAMOS_NET_TEST_USERNAME and GANAMOS_NET_TEST_PASSWORD fixture.');

function count(rows, field) {
  const values = {};
  for (const row of rows) values[row[field]] = (values[row[field]] || 0) + 1;
  return values;
}

function latency(rows) {
  const samples = rows.map(row => row.ttfb).filter(value => value >= 0).sort((a, b) => a - b);
  const p = fraction => samples.length ? Math.round(samples[Math.ceil(samples.length * fraction) - 1]) : null;
  return { count: samples.length, p50Ms: p(0.5), p90Ms: p(0.9) };
}

function observe(page) {
  const assets = new Map();
  const outstanding = new Set();
  const pendingReads = [];
  const failures = new Set();
  let lastChange = Date.now();
  const relevant = request => {
    const url = new URL(request.url());
    return url.origin === origin && url.pathname.startsWith('/assets/') && request.method() === 'GET';
  };
  page.on('request', request => {
    if (relevant(request)) {
      outstanding.add(request);
      lastChange = Date.now();
    }
  });
  page.on('requestfailed', request => {
    if (outstanding.delete(request)) {
      failures.add(request.url());
      lastChange = Date.now();
    }
  });
  page.on('requestfinished', request => {
    if (!outstanding.delete(request)) return;
    lastChange = Date.now();
    pendingReads.push((async () => {
      const response = await request.response();
      if (!response) return;
      const headers = response.headers();
      const mime = (headers['content-type'] || '').split(';')[0];
      const timing = request.timing();
      const path = new URL(request.url()).pathname;
      const kind = path.endsWith('.js') ? 'js' : path.endsWith('.css') ? 'css' : 'other';
      const mimeOk = kind === 'js' ? /javascript|ecmascript/.test(mime) : kind === 'css' ? mime === 'text/css' : true;
      assets.set(request.url(), {
        kind, mime, mimeOk, status: response.status(), edge: headers['x-vercel-cache'] || 'absent',
        publicMarker: headers['x-gateway-public-asset'] || 'absent',
        hash: verifyLocal ? createHash('sha256').update(await response.body()).digest('hex') : undefined,
        ttfb: timing.requestStart >= 0 && timing.responseStart >= 0 ? timing.responseStart - timing.requestStart : -1,
      });
    })());
  });
  return async () => {
    const start = Date.now();
    while (Date.now() - start < 45000) {
      if (Date.now() - start > 5000 && assets.size && !outstanding.size && Date.now() - lastChange > 3000) break;
      await delay(200);
    }
    await Promise.all(pendingReads);
    assert.ok(assets.size, 'No lobby assets were observed.');
    return { assets, failedRequests: failures.size, outstanding: outstanding.size };
  };
}

// Exercise the checkout's actual public-response policy against the current provider.
// The only requests sent to the provider by this stage are anonymous GETs.
async function checkLocalPolicy(lobbyAssets, firstRunAssets, userAgent) {
  const source = new URL('../../ganamos-gateway/src/lib/public-provider-assets.ts', import.meta.url);
  const js = await require('esbuild').transform(await readFile(source, 'utf8'), { loader: 'ts', format: 'cjs' });
  const loaded = { exports: {} };
  new Function('require', 'module', 'exports', js.code)(createRequire(source), loaded, loaded.exports);
  const queue = [...lobbyAssets];
  const counts = { compared: 0, skipped: 0, publicAndIdentical: 0, mismatched: 0, repeatedPublic: 0, repeatedHits: 0 };
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (queue.length) {
      const [url, row] = queue.pop();
      const res = await loaded.exports.proxyPublicProviderAsset({
        request: new Request(url, { headers: { 'user-agent': userAgent } }), provider: 'ganamos_net', upstreamOrigin: 'https://ganamosbet.net',
      });
      counts.compared++;
      if (!res) { counts.skipped++; continue; }
      assert.equal(res.headers.get('x-gateway-public-asset'), 'hashed');
      assert.ok(!res.headers.has('set-cookie'));
      if (firstRunAssets.has(url)) {
        counts.repeatedPublic++;
        if (row.edge === 'HIT') counts.repeatedHits++;
      }
      const hash = createHash('sha256').update(new Uint8Array(await res.arrayBuffer())).digest('hex');
      if (hash === row.hash && res.headers.get('content-type')?.split(';')[0] === row.mime) counts.publicAndIdentical++;
      else counts.mismatched++;
    }
  }));
  return counts;
}

async function confirmPrivateSession(context) {
  const response = await context.request.get(origin + '/api/user/check', { maxRedirects: 0 });
  const body = await response.json();
  assert.ok(response.ok() && body?.status === 0 && body.result?.username?.toLowerCase() === username.toLowerCase(),
    'The test player session was not confirmed.');
  const headers = response.headers();
  assert.ok(/private|no-store/i.test(headers['cache-control'] || '') && headers['x-vercel-cache'] !== 'HIT',
    'Unexpected caching policy on the private identity check.');
}

function summary(result) {
  const rows = [...result.assets.values()];
  const code = rows.filter(row => row.kind !== 'other');
  const byEdge = {};
  for (const edge of new Set(code.map(row => row.edge))) byEdge[edge] = latency(code.filter(row => row.edge === edge));
  return {
    uniqueAssets: rows.length, failedRequests: result.failedRequests, unfinishedRequests: result.outstanding,
    byKind: count(rows, 'kind'), byMime: count(rows, 'mime'), byStatus: count(rows, 'status'),
    allEdgeStates: count(rows, 'edge'), codeEdgeStates: count(code, 'edge'), codeTtfbByEdge: byEdge,
    codeWrongMime: code.filter(row => !row.mimeOk).length, codePublicMarker: count(code, 'publicMarker'),
    otherEdgeStates: count(rows.filter(row => row.kind === 'other'), 'edge'),
  };
}

const browser = await (device === 'iphone' ? webkit : chromium).launch();
try {
  const first = await browser.newContext({ ...browserSettings, serviceWorkers: 'block' });
  const page = await first.newPage();
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  const finishFirst = observe(page);
  await page.locator('[name=username]').fill(username);
  await page.locator('[name=password]').fill(password);
  await page.locator('#login-submit').click();
  await page.waitForURL(url => url.origin === origin && url.pathname === '/home');
  await confirmPrivateSession(first);
  const firstRun = await finishFirst();
  const second = await browser.newContext({ ...browserSettings, serviceWorkers: 'block', storageState: await first.storageState() });
  const lobby = page.url();
  await first.close();
  const secondPage = await second.newPage();
  const finishSecond = observe(secondPage);
  await secondPage.goto(lobby, { waitUntil: 'domcontentloaded' });
  await confirmPrivateSession(second);
  const secondRun = await finishSecond();
  const common = [...secondRun.assets].filter(([url]) => firstRun.assets.has(url)).map(([, row]) => row);
  const commonCode = common.filter(row => row.kind !== 'other');
  const nonPublicBuildFiles = [...secondRun.assets].filter(([, row]) => row.publicMarker === 'absent')
    .map(([url]) => new URL(url).pathname).filter(path => /^\/assets\/[\w.%-]+$/.test(path));
  const localPolicy = verifyLocal ? await checkLocalPolicy(secondRun.assets, firstRun.assets, await secondPage.evaluate(() => navigator.userAgent)) : undefined;
  console.log(JSON.stringify({
    measuredAt: new Date().toISOString(), authenticated: true, device, browser: browser.version(),
    first: summary(firstRun), second: summary(secondRun), repeatedAssets: common.length,
    repeatedCode: commonCode.length, repeatedCodeEdge: count(commonCode, 'edge'),
    repeatedCodeTtfb: latency(commonCode), nonPublicBuildFiles,
    localPolicy,
  }, null, 2));
  assert.ok(!secondRun.failedRequests && !secondRun.outstanding, 'The repeated lobby capture is incomplete.');
  assert.ok(commonCode.length && commonCode.every(row => row.mimeOk && row.status === 200),
    'The repeated lobby returned an unexpected code response.');
  if (localPolicy) {
    assert.ok(localPolicy.publicAndIdentical > 0, 'No anonymous asset matched a signed-in response.');
    assert.equal(localPolicy.mismatched, 0, 'An eligible public asset differed from its signed-in copy.');
    if (expectEdgeHits) {
      assert.ok(localPolicy.repeatedPublic > 0, 'No eligible asset was requested twice.');
      assert.equal(localPolicy.repeatedHits, localPolicy.repeatedPublic, 'Some repeated public assets missed the deployed edge cache.');
    }
  }
} finally {
  await browser.close();
}
