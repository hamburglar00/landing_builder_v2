// node scripts/check-ganamos-mobile-public-build.mjs --device=android|iphone
// Compare only the public build files linked by the official mobile lobby.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../frontend/package.json', import.meta.url));
const { devices } = require('playwright');
const profiles = new Map([['android', 'Pixel 7'], ['iphone', 'iPhone 13']]);
const device = process.argv[2]?.replace(/^--device=/, '');
assert.ok(profiles.has(device), 'Pass --device=android or --device=iphone.');
const userAgent = devices[profiles.get(device)].userAgent;
const official = 'https://ganamosbet.net';
const gateway = 'https://www.ganamosnet.icu';
const pathPattern = /^\/assets\/[\w.-]+-[\w-]{8,}\.(?:js|css)$/;
const workers = 3;

function get(origin, path, accept) {
  return fetch(new URL(path, origin), {
    headers: { 'user-agent': userAgent, accept },
    redirect: 'error',
    credentials: 'omit',
    signal: AbortSignal.timeout(25_000),
  });
}

async function readAsset(origin, path) {
  const start = performance.now();
  const response = await get(origin, path, path.endsWith('.css') ? 'text/css' : 'application/javascript');
  const ttfb = performance.now() - start;
  if (response.status !== 200) {
    await response.body?.cancel();
    throw Error(new URL(origin).host + ' HTTP ' + response.status);
  }
  const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  const validMime = path.endsWith('.css') ? mime === 'text/css'
    : /^(?:application|text)\/(?:ecmascript|javascript)$/.test(mime || '');
  if (!validMime) {
    await response.body?.cancel();
    throw Error(new URL(origin).host + ' unexpected MIME ' + mime);
  }
  const digest = createHash('sha256');
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    assert.ok(bytes <= 8 * 1024 * 1024, 'Asset exceeds the public gateway limit');
    digest.update(chunk);
  }
  return {
    hash: digest.digest('hex'), bytes, mime, ttfb,
    edge: response.headers.get('x-vercel-cache') ?? 'absent',
    public: response.headers.get('x-gateway-public-asset') === 'hashed'
      && !response.headers.has('set-cookie')
      && /\bpublic\b/i.test(response.headers.get('cache-control') ?? ''),
  };
}

function summarize(samples) {
  const times = samples.map(row => row.ttfb).sort((a, b) => a - b);
  const percentile = n => times.length ? Math.round(times[Math.ceil(times.length * n) - 1]) : null;
  return {
    count: samples.length, hits: samples.filter(s => s.edge === 'HIT').length,
    ttfbP50Ms: percentile(0.5), ttfbP90Ms: percentile(0.9),
  };
}

const home = await get(official, '/home', 'text/html');
assert.equal(home.status, 200, 'Official lobby unavailable');
assert.match(home.headers.get('content-type') || '', /^text\/html\b/i);
const html = await home.text();
const paths = new Set();
for (const tag of html.matchAll(/<(?:script|link)\b[^>]*>/gi)) {
  const path = /\s(?:src|href)=["']([^"']+)["']/i.exec(tag[0])?.[1];
  if (path && pathPattern.test(path)) paths.add(path);
}
assert.ok(paths.size && paths.size <= 128, 'Expected 1–128 hashed JS/CSS files in the mobile HTML');
const queue = Array.from(paths);
const first = [], second = [], failures = [];
let matched = 0;
await Promise.all(Array.from({ length: workers }, async () => {
  while (queue.length) {
    const path = queue.shift();
    try {
      const original = await readAsset(official, path);
      const cold = await readAsset(gateway, path);
      first.push(cold);
      const warm = await readAsset(gateway, path);
      second.push(warm);
      assert.ok(cold.public && warm.public, 'Missing public asset marker or cache policy');
      assert.ok([cold, warm].every(row => row.mime === original.mime && row.hash === original.hash),
        'Content or MIME differs from original');
      matched++;
      assert.equal(warm.edge, 'HIT', 'Repeated request is ' + warm.edge);
    } catch (error) {
      failures.push({ path, reason: error.message.split('\n')[0] });
    }
  }
}));
console.log(JSON.stringify({
  time: new Date().toISOString(), device, files: paths.size, matched,
  first: summarize(first), second: summarize(second), failures,
}, null, 2));
if (failures.length) process.exitCode = 1;
