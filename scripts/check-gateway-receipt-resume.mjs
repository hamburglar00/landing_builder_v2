import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createContext, runInContext } from "node:vm";
import { loadProductPaths } from "./product-worktrees.mjs";

const products = loadProductPaths();
const gateways = ["landing-autologuin", "ases-gateway", "ganamos-gateway", "multi-skin-gateway"];
const first = "11111111-1111-4111-8111-111111111111";
const second = "22222222-2222-4222-8222-222222222222";
const chatOrigin = "https://chat.example";

for (const gateway of gateways) {
  const source = await readFile(products(gateway, "public", "gateway-share-client.js"), "utf8");
  const events = [];
  const makeStorage = () => {
    const storage = new Map();
    return {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    };
  };
  const localStorage = makeStorage(), tabStorage = makeStorage();
  let clock = 100;
  function loadTab(sessionStorage = tabStorage, hidden = false) {
    const document = { hidden, addEventListener: (name, fn) => { document[name] = fn; } };
    const window = { addEventListener: (name, fn) => { window[name] = fn; } };
    const context = createContext({ document, window, Date: { now: () => clock }, localStorage, sessionStorage });
    runInContext(source.replace("export function", "function"), context);
    const bridge = context.createReceiptBridge({
      chatOrigin,
      frame: { contentWindow: { postMessage: (message, origin) => events.push({ ...message, origin }) } },
      shell: {}, openChat: () => events.push("chat"), source: "gateway", canReceiveShares: () => false,
    });
    return { bridge, document, window };
  }
  let { bridge, document, window } = loadTab();
  function restoreTab(storage, hidden) {
    ({ bridge, document, window } = loadTab(storage, hidden));
  }
  const ready = conversationId => bridge.receive({ type: "atrio.widget.ready", conversationId });
  const intent = (conversationId, pending) => bridge.receive({ type: "atrio.widget.receipt-intent", conversationId, pending });
  const shown = (conversationId, resumeId) => bridge.receive({ type: "atrio.widget.receipt-guide", open: true, conversationId, resumeId });
  function visibility(hidden) {
    document.hidden = hidden;
    document.visibilitychange();
  }
  function departureAndReturn() {
    visibility(true);
    visibility(false);
  }
  const countGuides = () => events.filter(event => event.type === "gateway.chat.receipt-resume").length;

  await ready(first);
  departureAndReturn();
  assert.deepEqual(events, []);
  await intent(first, true);
  visibility(false);
  assert.deepEqual(events, [], "Copy itself keeps the chat unobstructed");
  departureAndReturn();
  assert.deepEqual(events, ["chat", { type: "gateway.chat.receipt-resume", source: "gateway", conversationId: first, resumeId: 1, hiddenAt: 100, origin: chatOrigin }]);
  clock += 50;
  departureAndReturn();
  assert.equal(countGuides(), 2, "A return can be offered again when the widget has not acknowledged it");
  assert.equal(events.at(-1).resumeId, 1);
  assert.equal(events.at(-1).hiddenAt, 150);
  await intent(first, false);
  departureAndReturn();
  assert.equal(countGuides(), 2, "The return stops being offered once the widget clears the intent");
  await intent(first, true);
  await shown(first, 1);
  await shown(second, 2);
  departureAndReturn();
  assert.equal(countGuides(), 3, "Older or unrelated acknowledgements do not consume a new copy");
  assert.equal(events.at(-1).resumeId, 2);
  await shown(first, 2);
  departureAndReturn();
  assert.equal(countGuides(), 3, "A matching legacy acknowledgement clears the return");
  const eventsAfterLegacy = events.length;
  restoreTab();
  await ready(first);
  assert.equal(events.length, eventsAfterLegacy, "Reloading after a legacy acknowledgement does not reopen the chat");
  await intent(first, true);
  await ready(second);
  departureAndReturn();
  assert.equal(countGuides(), 3, "The guide is scoped to the conversation that copied");
  await intent(second, true);
  clock += 30 * 60 * 1000 + 1;
  departureAndReturn();
  assert.equal(countGuides(), 3, "An expired intent cannot reopen the guide");

  await intent(second, true);
  window.pagehide();
  visibility(true);
  restoreTab();
  await ready(second);
  assert.equal(countGuides(), 3, "The visibility event during a reload is not a background departure");
  await intent(second, true);
  window.pagehide();
  visibility(true);
  window.pageshow();
  visibility(false);
  assert.equal(countGuides(), 3, "Going back to a cached document does not count as a background departure");
  visibility(true);
  const awayAt = clock;
  window.pagehide();
  clock += 1000;
  restoreTab(makeStorage());
  await ready(second);
  assert.equal(countGuides(), 3, "Another tab cannot show this tab's guide");
  restoreTab();
  await ready(first);
  assert.equal(countGuides(), 3, "Restoration still requires the same conversation");
  restoreTab();
  await ready(second);
  assert.equal(countGuides(), 4, "A tab restored from the background can show the pending guide");
  assert.equal(events.at(-1).hiddenAt, awayAt);
  await intent(second, false);
  restoreTab();
  await ready(second);
  assert.equal(countGuides(), 4, "A reload cannot offer a cleared return again");
  await intent(second, true);
  visibility(true);
  restoreTab(undefined, true);
  await ready(second);
  assert.equal(countGuides(), 4, "Restoration while still hidden does not show the guide");
  visibility(false);
  assert.equal(countGuides(), 5, "The restored tab offers the guide when it next becomes visible");
}
console.log("Receipt return verified for all four gateways");

if (process.argv.includes("--browser")) {
  const { createServer } = await import("node:http");
  const { createRequire } = await import("node:module");
  const require = createRequire(new URL("../frontend/package.json", import.meta.url));
  const { chromium, webkit } = require("playwright");
  const modules = new Map();
  for (const repo of gateways) {
    for (const variant of ["", "/gateway-compat"]) {
      modules.set("/" + repo + variant + "/gateway-share-client.js",
        await readFile(products(repo, "public" + variant, "gateway-share-client.js")));
    }
  }
  const server = createServer((request, response) => {
    const url = new URL(request.url, "http://localhost");
    const module = modules.get(url.pathname);
    if (module) {
      response.writeHead(200, { "Content-Type": "application/javascript" }).end(module);
      return;
    }
    const modulePath = url.pathname + "/gateway-share-client.js";
    if (!modules.has(modulePath)) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(`<!doctype html>
      <script type="module">
        import { createReceiptBridge } from ${JSON.stringify(modulePath)};
        const record = state => {
          const log = JSON.parse(sessionStorage.getItem("exit-events") || "[]");
          sessionStorage.setItem("exit-events", JSON.stringify([...log, state]));
        };
        window.addEventListener("pagehide", () => record("pagehide"));
        document.addEventListener("visibilitychange", () => { if (document.hidden) record("hidden"); });
        window.guides = [];
        window.bridge = createReceiptBridge({
          chatOrigin: ${JSON.stringify(chatOrigin)},
          frame: { contentWindow: { postMessage: message => window.guides.push(message) } },
          shell: {}, openChat: () => {}, source: "gateway", canReceiveShares: () => false,
        });
        await window.bridge.receive({ type: "atrio.widget.ready", conversationId: ${JSON.stringify(first)} });
        window.ready = true;
      <\/script>`);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    for (const [name, type] of [["Chromium", chromium], ["WebKit", webkit]]) {
      const browser = await type.launch();
      try {
        for (const modulePath of modules.keys()) {
          const page = await browser.newPage();
          try {
            const url = `http://127.0.0.1:${server.address().port}` + modulePath.replace(/\/gateway-share-client\.js$/, "");
            await page.goto(url);
            for (const leave of [() => page.reload(), () => page.goto(url + "?next=1")]) {
              await page.waitForFunction(() => window.ready);
              await page.evaluate(conversationId => {
                sessionStorage.removeItem("exit-events");
                return window.bridge.receive({ type: "atrio.widget.receipt-intent", conversationId, pending: true });
              }, first);
              await leave();
              await page.waitForFunction(() => window.ready);
              const result = await page.evaluate(() => ({
                exitEvents: JSON.parse(sessionStorage.getItem("exit-events") || "[]"), guides: window.guides,
              }));
              assert.deepEqual(result.exitEvents, ["pagehide", "hidden"], name + " " + modulePath);
              assert.deepEqual(result.guides, [], name + " " + modulePath + " opened the guide during a navigation");
            }
          } finally { await page.close(); }
        }
        console.log(name + ": reload and navigation tested with both gateway clients for every provider");
      } finally { await browser.close(); }
    }
  } finally { server.close(); }
}
