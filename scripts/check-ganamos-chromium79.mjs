// node scripts/check-ganamos-chromium79.mjs --chromium /path/to/chrome
// Real Chromium 79; only the provider, account session and embedded chat are fixtures.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { loadGateway, loadSource, targets } from "./gateway-browser-fixtures.mjs";
import { loadProductPaths } from "./product-worktrees.mjs";

const { values } = parseArgs({ options: { chromium: { type: "string" } } });
if (!values.chromium) throw new Error("Pass --chromium with the path to a local Chromium 79 executable.");
const executable = path.resolve(values.chromium);
const root = loadProductPaths()("ganamos-gateway");
// next.config.ts reads the built asset files relative to the gateway working directory.
process.chdir(root);
const { config } = await loadSource(root, 'export {default as config} from "./next.config";');
const version = config.compiler.defineServer.GATEWAY_CLIENT_VERSION;
globalThis.GATEWAY_CLIENT_VERSION = version;
const gateway = await loadGateway(targets.find((target) => target.code === "ganamos_net"));
const { GET, NextRequest } = await loadSource(root,
  'export {GET} from "./src/app/prepare/route"; export {NextRequest} from "next/server";');
const files = new Map([["/gateway-compat/gateway-browser-transfer.js", "/gateway-compat/gateway-browser-transfer.js"],
  ["/ganamos-net-transition-logo.webp", "/ganamos-net-transition-logo.webp"]]);
for (const rule of await config.rewrites()) {
  files.set(rule.source.replace(":version([0-9a-f]{16})", version), rule.destination);
}
const mime = { ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp" };
const policy = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'";
const androidFacebook = "Mozilla/5.0 (Linux; Android 8.0.0; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/79.0.3945.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/99]";
const hits = new Map();
const count = (route) => hits.get(route) ?? 0;
let base;
const serverErrors = [];
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, base);
    const route = url.pathname;
    hits.set(route, count(route) + 1);
    const reply = (body, type = "application/json") => {
      res.writeHead(200, { "content-type": type, "content-security-policy": policy, "cache-control": "no-store" });
      res.end(type === "application/json" ? JSON.stringify(body) : body);
    };
    if (files.has(route)) {
      return reply(await readFile(path.join(root, "public", files.get(route))), mime[path.extname(route)]);
    }
    const html = "text/html; charset=utf-8";
    switch (route) {
      case "/prepare": {
        const page = await GET(new NextRequest(url, { headers: { "user-agent": req.headers["user-agent"] } }));
        return reply(await page.text(), html);
      }
      case "/entry": return reply(gateway.casinoHtml(base + "/fixture-chat"), html);
      case "/api/preparations/complete":
        return reply({ username: "fixture", continuation_token: "c1.fixture", entry_token: "e1.fixture", handoff_url: base + "/start?t=test" });
      case "/start":
        return reply({ username: "fixture", password: "fixture", entry_confirmation: "ge1.confirmed", entry_id: "fixture-entry",
          redirect_url: base + "/home", entry_wait: { enabled: false, seconds: 4, continueButtonEnabled: false } });
      case "/api/session/recover": return reply({ active: true, entry_confirmed: true, entry_id: "fixture-entry" });
      case "/fixture-chat":
      case "/home": return reply("<!doctype html><p>Local fixture</p>", html);
      default: res.writeHead(404); res.end();
    }
  } catch (error) {
    serverErrors.push(error.message);
    res.writeHead(500); res.end();
  }
});

const deny = createServer((_req, res) => { res.writeHead(403); res.end(); });
deny.on("connect", (_req, socket) => socket.end("HTTP/1.1 403 Forbidden\r\n\r\n"));
async function listen(localServer) {
  localServer.listen(0, "127.0.0.1");
  await once(localServer, "listening");
  return "http://127.0.0.1:" + localServer.address().port;
}

async function until(check, label) {
  const deadline = Date.now() + 8000;
  do {
    const result = await check();
    if (result) return result;
    await sleep(50);
  } while (Date.now() < deadline);
  throw new Error("Timed out waiting for " + label);
}

async function connect(profile, child, exceptions) {
  const port = await until(async () => {
    if (child.exitCode != null) throw new Error("Chromium exited before starting DevTools: " + child.exitCode);
    try { return (await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]; }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  }, "local Chromium DevTools");
  const debug = "http://127.0.0.1:" + port;
  const { Browser: browser } = await fetch(debug + "/json/version").then((r) => r.json());
  assert.match(browser, /Chrome\/79\./, "This regression requires an actual Chromium 79 engine.");
  const tabs = await fetch(debug + "/json/list").then((r) => r.json());
  const socket = new WebSocket(tabs.find((t) => t.type === "page").webSocketDebuggerUrl);
  await once(socket, "open", { signal: AbortSignal.timeout(5000) });
  let sequence = 0;
  const pending = new Map();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const handler = pending.get(message.id);
      if (!handler) return;
      pending.delete(message.id);
      if (message.error) handler.reject(new Error(message.error.message));
      else handler.resolve(message.result);
    } else if (message.method === "Runtime.exceptionThrown") {
      const d = message.params.exceptionDetails;
      exceptions.push(d.exception?.description || d.text);
    }
  };
  const command = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error("DevTools timeout: " + method)); }, 5000);
    pending.set(id, {
      resolve(value) { clearTimeout(timer); resolve(value); },
      reject(error) { clearTimeout(timer); reject(error); },
    });
    socket.send(JSON.stringify({ id, method, params }));
  });
  return { browser, socket, command };
}

const profile = await mkdtemp(path.join(tmpdir(), "gateway-cr79-profile-"));
let processHandle, connection;
try {
  base = await listen(server);
  const proxy = await listen(deny);
  // Keep the historical executable isolated from the network and every real user profile.
  processHandle = spawn(executable, ["--headless", "--disable-gpu", "--disable-background-networking",
    "--disable-sync", "--no-first-run", "--no-default-browser-check", "--disable-component-update",
    "--proxy-server=" + proxy, "--proxy-bypass-list=localhost;127.0.0.1",
    "--host-resolver-rules=EXCLUDE 127.0.0.1, EXCLUDE localhost, MAP * ~NOTFOUND",
    "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0",
    "--user-data-dir=" + profile, "--user-agent=" + androidFacebook, "about:blank"],
  { windowsHide: true, stdio: "ignore" });
  await once(processHandle, "spawn");
  const exceptions = [];
  connection = await connect(profile, processHandle, exceptions);
  const { browser, command } = connection;
  const evaluate = async (expression) => {
    const reply = await command("Runtime.evaluate", { expression, returnByValue: true });
    if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description || reply.exceptionDetails.text);
    return reply.result.value;
  };
  await command("Runtime.enable");
  await command("Page.enable");
  assert.equal(await evaluate('(function(){try{new Function("a?.b");return true}catch(e){return false}})()'), false);
  await command("Page.navigate", { url: base + "/prepare?t=p1.fixture" });
  await until(() => evaluate(`(function(){
    var button = document.getElementById("continue");
    return button && !button.hidden && button.getBoundingClientRect().width > 0 && button.textContent === "Abrir en el navegador";
  })()`), "the external-browser action");
  assert.equal(count("/api/preparations/complete"), 1);
  assert.equal(count("/start"), 1);
  assert.equal(count("/home"), 0);
  await command("Page.navigate", { url: base + "/entry" });
  await until(() => count("/fixture-chat"), "the local chat iframe");
  assert.equal(await evaluate('!!window.__GATEWAY_ENTRY_SHELL__ && !!document.getElementById("gateway-casino")'), true);
  assert.equal(count("/home"), 0, "casino loaded before the chat readiness signal");
  await evaluate('window.dispatchEvent(new Event("gateway:load-casino"))');
  await until(() => count("/home"), "the local casino iframe");
  assert.equal(count("/home"), 1);
  assert.deepEqual(exceptions, []);
  assert.deepEqual(serverErrors, []);
  console.log(browser + ": prepare visible, one preparation and login, chat frame before casino, zero JS exceptions.");
} finally {
  if (connection) {
    await connection.command("Browser.close").catch(() => {});
    connection.socket.close();
  }
  if (processHandle?.pid && processHandle.exitCode == null) {
    const finished = once(processHandle, "exit", { signal: AbortSignal.timeout(4000) }).catch(() => {});
    processHandle.kill();
    await finished;
  }
  for (const localServer of [server, deny]) { localServer.closeAllConnections(); localServer.close(); }
  // Only remove the profile allocated by mkdtemp immediately above.
  assert.equal(path.dirname(path.resolve(profile)), path.resolve(tmpdir()));
  assert.ok(path.basename(profile).startsWith("gateway-cr79-profile-"));
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
