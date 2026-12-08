// Real gateway assets and transitions in real browsers; Atrio and all HTTP are fixtures.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const workspace = fileURLToPath(new URL("../../", import.meta.url));
const requireBuilder = createRequire(new URL("../frontend/package.json", import.meta.url));
const { build } = requireBuilder("esbuild");
const { chromium, webkit } = requireBuilder(process.env.PLAYWRIGHT_MODULE_PATH || "playwright");
const providers = { "landing-autologuin": "rey_de_ases", "ases-gateway": "ases_del_norte", "ganamos-gateway": "ganamos_net", "multi-skin-gateway": "multi_skin" };
const compatible = process.argv.includes("--compat");
const recoveryOnly = process.argv.includes("--recovery-only");
const gatewayScript = compatible ? "gateway-compat/gateway-client.js" : "gateway-client.js";
const sdkPath = compatible ? "/gateway-compat/gateway-app-sdk.js" : "/gateway-app-sdk.js";
const compiled = await build({ absWorkingDir: path.join(workspace, "landing-autologuin"), entryPoints: ["src/lib/gateway-entry-transition.ts"], bundle: true, write: false, platform: "node", format: "esm" });
const { renderGatewayEntryTransition } = await import("data:text/javascript;base64," + Buffer.from(compiled.outputFiles[0].text).toString("base64"));
const results = [];
const homes = { rey_de_ases: "/casino/list/home", ases_del_norte: "/jugadores/home.php", ganamos_net: "/home", multi_skin: "/home" };
const gamePaths = { rey_de_ases: "/casino/game/fixture", ases_del_norte: "/jugadores/jugar.php", ganamos_net: "/slots/mascot/fixture", multi_skin: "/games/play/100/fixture" };

async function checkDirectGameReturn(page, provider, signal, waitVisibility) {
  // Start with a fresh document on the slot, as when NET promotes its launcher
  // to the top window. The provider may render its catalog and home in this SPA.
  await page.goto("https://fixture.test" + gamePaths[provider]);
  const launcher = page.locator("#gateway-chat-button");
  await launcher.waitFor({ state: "attached" });
  const frame = page.frameLocator("#gateway-chat-shell iframe");
  await frame.locator("main").waitFor({ state: "attached" });
  await frame.locator("body").evaluate(() => { window.firstChatDocument = document; });
  await signal({ type: "atrio.widget.ready" });
  await waitVisibility(false);
  assert.equal(await launcher.isVisible(), false, "No launcher on a direct game document");

  await page.evaluate(() => history.replaceState({}, "", "/slots"));
  assert.equal(await launcher.isVisible(), false, "The game catalog is outside Inicio");
  await page.evaluate(home => history.pushState({}, "", home), homes[provider]);
  await launcher.waitFor({ state: "visible" });
  // Locator.click checks actual hit testing and stability, unlike isVisible.
  await launcher.click();
  await waitVisibility(true);
  assert.equal(await frame.locator("body").evaluate(() => window.firstChatDocument === document), true,
    "Returning to Inicio opens the chat that already belongs to this player");
}

async function checkLobbyOnly(page, provider, waitVisibility) {
  const home = homes[provider];
  const game = gamePaths[provider];
  const launcher = page.locator("#gateway-chat-button");
  const shell = page.locator("#gateway-chat-shell");
  await page.route("https://fixture.test/provider-fixture", route => route.fulfill({ contentType: "text/html", body: "<main>Fixture</main>" }));
  await page.route("https://outside-game.test/**", route => route.fulfill({ contentType: "text/html", body: "<main>External game</main>" }));
  await page.evaluate(path => history.pushState({}, "", path), game);
  await waitVisibility(false);
  assert.equal(await shell.isVisible(), false, "Direct casino games hide an open chat");
  await page.keyboard.press("Escape");
  assert.equal(await shell.getAttribute("data-open"), "true", "A game key must not minimize the lobby chat or schedule installation");
  await page.evaluate(() => history.back());
  await waitVisibility(true);
  await page.evaluate(() => document.querySelector("#gateway-chat-backdrop").click());
  await launcher.waitFor({ state: "visible" });

  await page.evaluate(() => {
    history.replaceState({}, "", "/entry");
    const casino = document.createElement("iframe");
    casino.id = "gateway-casino";
    casino.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0";
    document.body.prepend(casino);
    casino.src = "/provider-fixture";
  });
  const casino = page.frameLocator("#gateway-casino");
  await casino.locator("main").waitFor();
  await casino.locator("main").evaluate((_, path) => history.replaceState({}, "", path), home);
  await launcher.waitFor({ state: "visible" });
  await casino.locator("main").evaluate((_, path) => history.pushState({}, "", path), game);
  await launcher.waitFor({ state: "hidden" });
  assert.equal(new URL(page.url()).pathname, "/entry", "Only the embedded provider changed route");
  await casino.locator("main").evaluate(() => history.back());
  await launcher.waitFor({ state: "visible" });
  await casino.locator("main").evaluate(() => history.forward());
  await launcher.waitFor({ state: "hidden" });
  await casino.locator("main").evaluate((_, path) => history.replaceState({}, "", path), home);
  await launcher.waitFor({ state: "visible" });
  await casino.locator("main").evaluate(() => {
    const player = document.createElement("iframe");
    player.setAttribute("allowfullscreen", "");
    player.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0";
    document.body.append(player);
  });
  await launcher.waitFor({ state: "hidden" });
  await casino.locator("main").evaluate(() => document.querySelector("iframe").remove());
  await launcher.waitFor({ state: "visible" });
  await page.locator("#gateway-casino").evaluate(node => { node.src = "https://outside-game.test/fixture"; });
  await casino.locator("main").waitFor();
  await launcher.waitFor({ state: "hidden" });
  await page.locator("#gateway-casino").evaluate(node => { node.src = "/provider-fixture"; });
  await casino.getByText("Fixture", { exact: true }).waitFor();
  await casino.locator("main").evaluate((_, path) => history.replaceState({}, "", path), home);
  await launcher.waitFor({ state: "visible" });
}

async function checkRecoveryWithoutReady(page, frame, mode) {
  const shell = page.locator("#gateway-chat-shell");
  const transition = page.locator("#gateway-entry-transition");
  const frameElement = shell.locator("iframe");
  assert.equal(await frameElement.evaluate(node => node.inert), true, "Wait until the user dismisses the opening state");
  if (mode === "continue-without-ready") {
    await page.clock.fastForward(20_100);
    await page.clock.fastForward(800);
    await page.getByText("No pudimos completar la conexi\u00f3n", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Continuar al chat" }).click();
  } else {
    await page.keyboard.press("Escape");
    assert.equal(await shell.getAttribute("data-open"), "false");
    await page.getByRole("button", { name: "Abrir chat de Atrio" }).click();
  }
  assert.equal(await transition.evaluate(node => node.hidden), true);
  assert.equal(await shell.getAttribute("data-entry-panel"), null);
  assert.equal(await frameElement.evaluate(node => node.inert), false);
  assert.equal(await shell.getAttribute("data-ready"), "true");
  const chatButton = frame.getByTestId("chat-action");
  await chatButton.click({ timeout: 3000 });
  await chatButton.filter({ hasText: "Chat fixture responded" }).waitFor({ timeout: 3000 });
}

for (const [engine, browserType] of [["Chromium", chromium], ["WebKit", webkit]]) {
  const browser = await browserType.launch({ headless: true });
  try {
    for (const [repo, provider] of Object.entries(providers)) {
      const [css, js] = await Promise.all(["gateway-client.css", gatewayScript].map(file => readFile(path.join(workspace, repo, "public", file), "utf8")));
      const recoveryModes = ["continue-without-ready", "close-without-ready", "close-before-load"];
      const modes = recoveryOnly ? recoveryModes : ["visible-entry", "preload", "legacy", ...recoveryModes];
      for (const mode of modes) {
        const initialOpen = mode !== "preload";
        const recovering = recoveryModes.includes(mode);
        const page = await browser.newPage({
          viewport: { width: 390, height: 844 },
          reducedMotion: recovering ? "reduce" : "no-preference",
        });
        const errors = [];
        if (mode === "continue-without-ready") await page.clock.install();
        let releaseChat;
        const chatGate = new Promise(resolve => { releaseChat = resolve; });
        let sdkRequests = 0;
        let releaseRuntime;
        const runtimeGate = new Promise(resolve => { releaseRuntime = resolve; });
        page.on("pageerror", error => errors.push(error.message));
        await page.route("**/*", async route => {
          const url = new URL(route.request().url());
          if (url.origin === "https://chat.test") {
            if (mode === "close-before-load") await chatGate;
            return route.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html><main>Usable chat fixture</main>
            <button data-testid="chat-action" onclick="this.textContent='Chat fixture responded'">Usar chat de prueba</button><script>
            window.fixtureEvents=[];
            window.signalAtrio=data=>parent.postMessage({source:'atrio-widget',...data},'https://fixture.test');
            addEventListener('message',event=>{if(event.source===parent&&event.origin==='https://fixture.test')fixtureEvents.push(event.data)});
            </script>` });
          }
          if (url.origin !== "https://fixture.test") return route.abort();
          if (url.pathname === "/gateway-client.js") {
            await runtimeGate;
            return route.fulfill({ contentType: "application/javascript", body: js });
          }
          if (url.pathname === sdkPath) { sdkRequests++; return route.fulfill({ contentType: "application/javascript", body: "" }); }
          if (url.pathname === "/api/chat/renew" && recovering) return route.fulfill({ status: 503 });
          if (url.pathname.startsWith("/api/")) return route.fulfill({ json: { ok: true } });
          if (url.pathname !== "/" && url.pathname !== gamePaths[provider]) return route.fulfill({ status: 204 });
          return route.fulfill({ contentType: "text/html", body: `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body>
            ${renderGatewayEntryTransition(provider, { active: initialOpen, chatPanel: true })}
            <script src="/gateway-client.js" data-chat-url="https://chat.test/embed?token=fixture" ${initialOpen ? 'data-initial-chat-open="true" data-initial-chat-action="wallet"' : ""}></script>
          </body></html>` });
        });
        await page.goto("https://fixture.test/", {waitUntil: "commit"});
        if (initialOpen) {
          const panel = page.locator("#gateway-chat-shell[data-entry-panel]");
          await panel.getByText("Abriendo tu chat\u2026").waitFor({state: "visible", timeout: 8000});
          assert.equal(await panel.locator("iframe").count(), 0);
          await panel.evaluate(node => { window.initialChatPanel = node; });
        }
        releaseRuntime();
        if (mode === "close-before-load") {
          const shell = page.locator("#gateway-chat-shell");
          await shell.locator("iframe").waitFor({ state: "attached" });
          await page.keyboard.press("Escape");
          assert.equal(await shell.getAttribute("data-open"), "false");
          assert.equal(await shell.getAttribute("data-ready"), "false", "The iframe has yet to load");
          releaseChat();
        }
        await page.waitForLoadState();
        if (initialOpen) {
          assert.equal(await page.locator("#gateway-chat-shell").evaluate(node => window.initialChatPanel === node), true);
        }
        const frame = page.frameLocator("#gateway-chat-shell iframe");
        await frame.locator("main").waitFor({ state: "attached" });
        const signal = data => frame.locator("body").evaluate((_, value) => window.signalAtrio(value), data);
        const events = () => frame.locator("body").evaluate(() => window.fixtureEvents);
        const waitVisibility = open => frame.locator("body").evaluate((_, value) => new Promise((resolve, reject) => {
          const started = Date.now();
          const check = () => {
            const latest = window.fixtureEvents.filter(event => event.type === "gateway.chat.visibility").at(-1);
            if (latest?.open === value) resolve();
            else if (Date.now() - started > 5000) reject(new Error("Visibility did not become " + value));
            else setTimeout(check, 20);
          }; check();
        }), open);
        await waitVisibility(false);
        if (recovering) {
          if (mode === "close-before-load") {
            await page.getByRole("button", { name: "Abrir chat de Atrio" }).click();
            const frameElement = page.locator('#gateway-chat-shell[data-ready="true"] iframe');
            assert.deepEqual(await frameElement.evaluate(node => ({
              inert: node.inert, pointerEvents: getComputedStyle(node).pointerEvents,
            })), { inert: false, pointerEvents: "auto" });
            const chatButton = frame.getByTestId("chat-action");
            await chatButton.press("Enter", { timeout: 3000 });
            await chatButton.filter({ hasText: "Chat fixture responded" }).waitFor({ timeout: 3000 });
          } else {
            await checkRecoveryWithoutReady(page, frame, mode);
          }
          assert.ok(!(await events()).some(event => event.type === "gateway.chat.visibility" && event.open),
            "Releasing the panel does not fake the widget capability handshake");
          await signal({ type: "atrio.widget.ready", visibleEntry: true });
          await waitVisibility(true);
          assert.deepEqual(errors, []);
          results.push({ engine, repo, mode });
          await page.close();
          continue;
        }
        assert.ok(!(await events()).some(event => event.type === "gateway.chat.action"), "Preload never requests wallet before the capability handshake");

        // Neither another origin nor another WindowProxy can release the overlay.
        if (initialOpen) {
          await page.evaluate(() => {
            const iframe = document.querySelector("#gateway-chat-shell iframe");
            const data = { source: "atrio-widget", type: "atrio.widget.ready", visibleEntry: true };
            dispatchEvent(new MessageEvent("message", { origin: "https://evil.test", source: iframe.contentWindow, data }));
            dispatchEvent(new MessageEvent("message", { origin: "https://chat.test", source: window, data }));
          });
          assert.equal(await page.locator("#gateway-entry-transition").evaluate(node => node.hidden), false);
        }
        if (mode === "visible-entry") await page.evaluate(() => {
          // Deterministic tab-visibility API fixture, shared by both engines.
          Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
          document.dispatchEvent(new Event("visibilitychange"));
        });
        await signal({ type: "atrio.widget.ready", presentation: { template: "atrio", primary: "#ffffff", primaryHover: "#eeeeee", accent: "#dddddd", background: "#111111", surface: "#222222", text: "#ffffff", buttonText: "#000000", border: "#555555" }, ...(mode !== "legacy" ? { visibleEntry: true } : {}) });
        if (mode === "visible-entry") await page.locator("#gateway-entry-transition[hidden]").waitFor({ state: "attached" });
        await page.waitForTimeout(650);
        assert.equal(sdkRequests, 0, "Usable UI alone does not start optional app services");
        if (mode !== "legacy") assert.ok(!(await events()).some(event => event.type === "gateway.chat.action"), "Visible-entry capability owns intro, welcome and wallet ordering");
        else {
          assert.ok((await events()).some(event => event.type === "gateway.chat.action" && event.action === "wallet"), "Legacy chat keeps its wallet action");
          assert.equal(await page.locator("#gateway-entry-transition").evaluate(node => node.hidden), false, "Legacy chat keeps its original wallet transition");
          await signal({ type: "atrio.widget.entry-ready", walletReady: true, walletRequestCompleted: true, walletAvailable: true });
          await page.locator("#gateway-entry-transition[hidden]").waitFor({ state: "attached" });
        }
        if (mode === "visible-entry") {
          assert.ok(!(await events()).some(event => event.type === "gateway.chat.visibility" && event.open), "Hidden document cannot open the visible-entry gate");
          await page.evaluate(() => { delete document.visibilityState; document.dispatchEvent(new Event("visibilitychange")); });
        }
        if (mode === "preload") {
          assert.ok(!(await events()).some(event => event.type === "gateway.chat.visibility" && event.open), "Closed preloaded chat stays hidden after ready");
          await page.evaluate(() => document.querySelector("#gateway-chat-button").click());
        }
        await waitVisibility(true);
        if (mode !== "legacy") assert.equal(sdkRequests, 0, "Chat becomes visible before deferred wallet readiness");
        if (mode === "visible-entry") {
          await signal({ type: "atrio.widget.usable", visibleEntry: true });
          await frame.locator("body").evaluate(() => new Promise((resolve, reject) => {
            const expires = Date.now() + 5000;
            const check = () => {
              const event = window.fixtureEvents.find(value => value.type === "gateway.agency.timing");
              if (event) {
                const {gateway_to_panel_ms: panel, gateway_to_chat_ms: usable} = event.durations;
                if (Number.isInteger(panel) && panel >= 0 && panel <= usable) resolve();
                else reject(new Error("The visible panel must be measured before chat usability"));
              } else if (Date.now() >= expires) reject(new Error("Missing entry measurement without a prepared agency timing"));
              else setTimeout(check, 20);
            };
            check();
          }));
        }

        await page.evaluate(() => document.querySelector("#gateway-chat-backdrop").click());
        await waitVisibility(false);
        await page.evaluate(() => {
          document.querySelector("#gateway-chat-button").click();
          document.querySelector("#gateway-chat-backdrop").click();
        });
        await page.waitForTimeout(650);
        await waitVisibility(false);
        await page.evaluate(() => document.querySelector("#gateway-chat-button").click());
        await waitVisibility(true);
        await page.evaluate(() => dispatchEvent(new Event("pagehide")));
        await waitVisibility(false);
        await page.evaluate(() => dispatchEvent(new Event("pageshow")));
        await waitVisibility(true);
        await page.evaluate(() => { document.querySelector("#gateway-entry-transition").hidden = false; });
        await waitVisibility(false);
        await page.evaluate(() => { document.querySelector("#gateway-entry-transition").hidden = true; });
        await waitVisibility(true);
        if (mode === "preload") {
          await checkLobbyOnly(page, provider, waitVisibility);
          await checkDirectGameReturn(page, provider, signal, waitVisibility);
        }
        assert.deepEqual(errors, []);
        results.push({ engine, repo, mode, trustedReady: true, visibleBeforeWallet: true, lifecycleHidden: true, noBusinessRequests: true });
        await page.close();
      }
    }
  } finally { await browser.close(); }
  console.log(JSON.stringify({ engine, passed: results.filter(result => result.engine === engine).length }));
}
console.log(JSON.stringify({ passed: results.length, gateways: 4, engines: 2, tabVisibilitySimulated: true, realMessagesOrConversions: 0 }));
