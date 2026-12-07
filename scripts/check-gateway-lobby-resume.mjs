// Exercise the distributed gateway client with synthetic sessions, without contacting a casino.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { loadProductPaths } from "./product-worktrees.mjs";

const productPath = loadProductPaths();
const require = createRequire(new URL("../frontend/package.json", import.meta.url));
let playwright;
try { playwright = require("playwright"); }
catch { playwright = require(path.join(process.env.APPDATA, "npm/node_modules/playwright")); }
const safari = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";
const gateways = ["landing-autologuin", "ases-gateway", "ganamos-gateway", "multi-skin-gateway"];
for (const [engine, launcher] of [["WebKit", playwright.webkit], ["Chromium", playwright.chromium]]) {
  const browser = await launcher.launch();
  try {
    for (const repo of gateways) {
      const script = await readFile(productPath(repo, "public", "gateway-client.js"), "utf8");
      const page = await browser.newPage({ userAgent: safari });
      const origin = "https://resume.test";
      let lobbyLoads = 0, shellLoads = 0;
      const writes = [];
      await page.route("**/*", async route => {
        const req = route.request(), url = new URL(req.url());
        if (url.origin !== origin) return route.fulfill({ body: "<html></html>", contentType: "text/html" });
        if (url.pathname === "/client.js") return route.fulfill({ body: script, contentType: "application/javascript" });
        if (url.pathname === "/home") {
          lobbyLoads++;
          return route.fulfill({ body: "<p>Lobby de prueba</p>", contentType: "text/html" });
        }
        if (url.pathname === "/entry") {
          shellLoads++;
          return route.fulfill({ contentType: "text/html", body:
          '<meta name="viewport" content="width=device-width"><script>window.__GATEWAY_ENTRY_SHELL__ = true</script>' +
          '<iframe id="gateway-casino" src="/home"></iframe><script src="/client.js" data-chat-url="https://chat.test/embed"></script>' });
        }
        if (req.method() !== "GET") writes.push(url.pathname);
        return route.fulfill({ contentType: "application/json", body: "{}" });
      });
      await page.goto(origin + "/entry");
      await page.frameLocator("#gateway-casino").getByText("Lobby de prueba").waitFor();
      const cycle = async minutes => page.evaluate(minutes => {
        let now = Date.now();
        const clock = Date.now;
        Date.now = () => now;
        Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
        document.dispatchEvent(new Event("visibilitychange"));
        window.dispatchEvent(new Event("pagehide"));
        now += minutes * 60_000;
        Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
        document.dispatchEvent(new Event("visibilitychange"));
        window.dispatchEvent(new Event("pageshow"));
        Date.now = clock;
      }, minutes);
      await cycle(1);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(lobbyLoads, 1, "brief switch");
      const refreshed = page.waitForEvent("framenavigated", frame => frame.parentFrame() && frame.url() === origin + "/home");
      // Keep the open chat and its draft intact until the player minimizes it.
      await page.evaluate(() => { document.querySelector("#gateway-chat-shell").dataset.open = "true"; });
      await cycle(8);
      assert.equal(shellLoads, 1);
      await page.evaluate(() => {
        document.querySelector("#gateway-chat-shell").dataset.open = "false";
        window.dispatchEvent(new Event("online"));
      });
      await refreshed;
      await page.frameLocator("#gateway-casino").getByText("Lobby de prueba").waitFor();
      assert.equal(lobbyLoads, 2, "visibility and pageshow cause one refresh");
      assert.equal(page.url(), origin + "/entry");
      assert.equal(shellLoads, 2);
      assert.equal(await page.evaluate(() => history.state?.gatewayChatMinimized), true);
      assert.ok(!writes.some(url => /register|prepare|login|operation/.test(url)));
      await page.frameLocator("#gateway-casino").locator("body").evaluate(node => node.ownerDocument.defaultView.history.pushState({}, "", "/slots/game/123"));
      await cycle(8);
      assert.equal(await page.locator("#gateway-casino").evaluate(frame => frame.contentWindow.location.pathname), "/slots/game/123");
      assert.equal(lobbyLoads, 2);
      // WebKit can revoke access to the casino document during a frame navigation.
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.locator("#gateway-casino").evaluate(frame => {
        Object.defineProperty(frame, "contentDocument", { configurable: true, get() {
          throw new DOMException("Casino frame is navigating", "SecurityError");
        } });
      });
      await cycle(8);
      await page.locator("#gateway-casino").evaluate(frame => { delete frame.contentDocument; });
      await page.frameLocator("#gateway-casino").locator("body").evaluate(node => {
        node.insertAdjacentHTML("beforeend", "<dialog open>Fixture</dialog>");
        node.ownerDocument.defaultView.history.replaceState({}, "", "/home");
      });
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      assert.equal(shellLoads, 2, "returning to the lobby keeps its open notice");
      await page.frameLocator("#gateway-casino").locator("dialog").evaluate(dialog => dialog.remove());
      const restored = page.waitForEvent("framenavigated", frame => frame.parentFrame() && frame.url() === origin + "/home");
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await page.waitForTimeout(300);
      assert.equal(shellLoads, 2, "dismissing the notice leaves a grace period");
      await restored;
      assert.equal(shellLoads, 3, "the postponed session refresh runs once back in the lobby");
      // A loading frame can block a reload, but there is no modal to dismiss.
      await page.waitForSelector("#gateway-chat-shell", { state: "attached" });
      const frameBody = page.frameLocator("#gateway-casino").locator("body");
      await frameBody.evaluate(node => node.ownerDocument.defaultView.history.pushState({}, "", "/slots/game/456"));
      await cycle(8);
      await frameBody.evaluate(node => {
        const doc = node.ownerDocument;
        Object.defineProperty(doc, "readyState", { configurable: true, value: "loading" });
        doc.defaultView.history.replaceState({}, "", "/home");
      });
      await page.evaluate(() => {
        history.replaceState({ ...history.state, gatewayLobbyResume: false }, "");
        window.dispatchEvent(new Event("online"));
      });
      assert.equal(shellLoads, 3, "a loading lobby must not reload");
      const loadedWithoutModal = page.waitForEvent("framenavigated", frame => frame.parentFrame() && frame.url() === origin + "/home");
      const [refreshStarted] = await Promise.all([
        page.evaluate(() => {
          delete document.querySelector("#gateway-casino").contentDocument.readyState;
          window.dispatchEvent(new Event("online"));
          return history.state.gatewayLobbyResume;
        }),
        loadedWithoutModal,
      ]);
      assert.equal(refreshStarted, true, "the ready lobby must start refreshing on the first check without a modal delay");
      assert.equal(shellLoads, 4);
      assert.deepEqual(errors, [], "a frame becoming inaccessible must not interrupt the gateway");
      await page.close();
      console.log(engine, repo, "OK");
    }
  } finally { await browser.close(); }
}
