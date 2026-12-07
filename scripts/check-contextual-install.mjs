// Actual chat + gateway scripts, fixture HTTP only. No accounts or financial actions.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadProductPaths } from "./product-worktrees.mjs";
const productPath = loadProductPaths();
const historyAndPush = process.argv.includes("--history-and-push");
const product = process.argv.includes("--nexobet") ? "NexoBet" : "internal-chat";
const atrio = productPath(product);
const require = createRequire(new URL("../frontend/package.json", import.meta.url));
const { build } = require("esbuild");
const appRequire = createRequire(path.join(atrio, "package.json"));
const { chromium, webkit } = require(path.join(process.env.APPDATA, "npm/node_modules/playwright"));
const output = fileURLToPath(new URL(`../.vercel/validation-contextual-install-${product}${historyAndPush ? "-history-push" : ""}/`, import.meta.url));
await mkdir(output, { recursive: true });
const cssFile = path.join(atrio, "src/app/globals.css");
let chatCss = (await appRequire("postcss")([appRequire("@tailwindcss/postcss")({ base: atrio })]).process(await readFile(cssFile, "utf8"), { from: cssFile })).css;
const bundle = await build({ absWorkingDir: atrio, stdin: { resolveDir: atrio, loader: "tsx", contents: 'import React from "react";import{createRoot}from"react-dom/client";import{ClientChatShell}from"./src/components/client-chat-shell";createRoot(document.getElementById("root")).render(<ClientChatShell {...window.fixtureProps}/>);' }, bundle: true, write: false, outfile: "chat.js", platform: "browser", format: "iife", jsx: "automatic", define: { "process.env": "{}", "process.env.NODE_ENV": '"production"' }, plugins: [{ name: "no-database", setup(b) {
  b.onResolve({ filter: /^@\/lib\/supabase\/anon$/ }, () => ({ path: "anon", namespace: "fixture" }));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: 'export function createAnonSupabaseClient(){return {}}' }));
} }] });
chatCss += bundle.outputFiles.find(file => file.path.endsWith(".css"))?.text || "";
const configs = [["landing-autologuin", "reydeases-gateway"], ["ases-gateway", "ases-del-norte-gateway"], ["ganamos-gateway", "ganamos-net-gateway"], ["multi-skin-gateway", "multi-skin-gateway"]];
const checks = [];
for (const [engine, type] of (process.argv.includes("--quick") ? [["Chromium", chromium]] : (process.argv.includes("--webkit") ? [["WebKit", webkit]] : [["Chromium", chromium], ["WebKit", webkit]]))) {
  const browser = await type.launch({ headless: true });
  try {
    for (const [repo, source] of (process.argv.includes("--quick") ? configs.slice(0, 1) : configs)) {
      const root = productPath(repo);
      const js = await readFile(path.join(root, "public/gateway-client.js"), "utf8");
      const css = await readFile(path.join(root, "public/gateway-client.css"), "utf8");
      const sdk = await readFile(path.join(root, "public/gateway-app-sdk.js"), "utf8");
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile" });
      // Keep installation/reminder HTTP fixtures independent of OS service workers.
      // The separate deferred-app checker verifies worker registration and push.
      await context.addInitScript(active => {
        if (active) {
          window.observedReminderStates = [];
          window.addEventListener("message", event => {
            if (event.data?.type === "gateway.widget.install-state") window.observedReminderStates.push(event.data.pushActive);
          });
        }
        if (active) {
          const original = window.matchMedia.bind(window);
          window.matchMedia = q => q.includes("display-mode") ? {matches: true, addEventListener() {}, removeEventListener() {}} : original(q);
        }
        if (active) Object.defineProperty(window, "Notification", { configurable: true, value: { permission: "granted" } });
        const worker = { pushManager: { getSubscription: async () => active ? { toJSON: () => ({endpoint: "https://push.test/example",keys:{}}) } : null } };
        Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: {
          register: async () => worker, ready: Promise.resolve(worker), controller: null,
          getRegistration: async () => worker, addEventListener() {}, removeEventListener() {}
        } });
      }, historyAndPush);
      const page = await context.newPage(), errors = [];
      page.setDefaultTimeout(15000);
      page.on("pageerror", error => errors.push(error.message));
      let serial = 0;
      const historyTime = Date.parse("2026-11-18T16:56:00Z");
      const profile = {};
      if (historyAndPush) await page.clock.setFixedTime(historyTime);
      const msg = (sender, content, metadata = {}) => ({ id: `fixture-message-${++serial}`, sender, type: "texto", content, metadata, created_at: new Date((historyAndPush ? historyTime : Date.now()) + serial).toISOString(), read_at: null });
      const wallet = msg("asesor", "Cuenta de prueba", { wallet: { accountNumber: "0000000000000000000000", alias: "fixture", holderName: "Fixture" } });
      let messages = [msg("asesor", "Bienvenida", { source: "auto_welcome" }), wallet];
      if (historyAndPush) {
        const old = { ...msg("asesor", "Comprobante de ayer"), created_at: "2026-11-17T18:38:00Z" };
        const hello = msg("cliente", "Hola");
        const confirmation = msg("asesor", "Carga confirmada. Tocá la *X* de arriba para volver al casino.");
        const notification = { ...msg("asesor", "Activá las notificaciones", { source: "push_activation_invite" }), type: "instrucciones_instalacion" };
        messages = [old, hello, confirmation, notification];
      }
      const props = { advisorSlug: "fixture", deviceId: "fixture-device-1234", embedded: true, embeddedParentOrigin: "https://gateway.test", embeddedGatewaySource: source, embeddedHasActiveWallet: false, conversationSessionToken: "fixture-token", widgetTemplate: "whatsapp", quickStarters: [], session: { advisor_id: "fixture-advisor", advisor_name: "Asesor de prueba", advisor_avatar_url: null, advisor_status: "disponible", player_id: "fixture-player", conversation_id: "fixture-conversation", player_display_name: "Prueba", player_platform: "ios", app_installed_status: historyAndPush ? "installed" : "unknown", whatsapp_url: null, telegram_url: null } };
      await context.route("**/*", async route => {
        const url = new URL(route.request().url());
        if (url.hostname === "gateway.test") {
          if (url.pathname === "/gateway-pwa-guide.js") return route.fulfill({ contentType: "text/javascript; charset=utf-8", body: await readFile(path.join(root, "public/gateway-pwa-guide.js"), "utf8") });
          if (url.pathname === "/gateway-client.js") return route.fulfill({ contentType: "text/javascript; charset=utf-8", body: js });
          if (url.pathname === "/gateway-app-sdk.js") return route.fulfill({ contentType: "text/javascript; charset=utf-8", body: sdk });
          if (url.pathname === "/") return route.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{background:#11001f}${css}</style></head><body><script src="/gateway-client.js" data-chat-url="https://chat.test/embed" data-initial-chat-open="true"></script></body></html>` });
          return route.fulfill({ json: { ok: true, active: false } });
        }
        if (url.hostname === "chat.test") {
          if (url.pathname === "/embed") return route.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${chatCss}</style></head><body><div id="root"></div><script>window.fixtureProps=${JSON.stringify({ ...props, initialMessages: messages })}</script><script src="/chat.js"></script></body></html>` });
          if (url.pathname === "/chat.js") return route.fulfill({ contentType: "text/javascript; charset=utf-8", body: bundle.outputFiles[0].text });
          if (url.pathname === "/api/gateway/chat" && route.request().method() === "POST") {
            const body = route.request().postDataJSON();
            if (body.action === "sync_messages") return route.fulfill({status: 501, json: {}});
            if (["app_invitation", "installation_help"].includes(body.action)) {
              const message = { ...msg("asesor", "Instrucciones de instalación", { source: body.action === "app_invitation" ? "automatic_install_invite" : "client_install_help" }), type: "instrucciones_instalacion" };
              messages.push(message);
              return route.fulfill({ json: { message } });
            }
            if (body.action === "visible_entry") return route.fulfill({ json: { messages, walletReady: true, walletRequestCompleted: true, entryDiagnostics: [] } });
            if (body.action === "message") { const message = msg("cliente", body.content); messages.push(message); return route.fulfill({ json: { message } }); }
          }
          return route.fulfill({ json: { ok: true, messages, profile } });
        }
        return route.fulfill({ status: 204 });
      });
      await page.goto("https://gateway.test/");
      const chat = page.frameLocator("#gateway-chat-shell iframe");
      if (historyAndPush) {
        await chat.getByText("Ayer", { exact: true }).waitFor();
        await chat.getByText("Hoy", { exact: true }).waitFor().catch(async error => {
          throw new Error("Missing day divider. Visible history: " + await chat.locator("body").innerText({ timeout: 1000 }).catch(() => "widget unavailable") + "; " + errors.join(", "), { cause: error });
        });
        const thread = chat.locator(".chat-message-thread");
        const lines = await thread.innerText();
        assert.match(lines, /ayer[\s\S]*Comprobante de ayer[\s\S]*hoy[\s\S]*Hola/i);
        assert.equal(await thread.locator("strong").filter({ hasText: /^X$/ }).count(), 1);
        // Minimizing initializes the host SDK even when the restored chat has no new entry to process.
        await chat.getByRole("button", {name: "Cerrar chat", exact: true}).click();
        await page.getByRole("button", {name: "Abrir chat de Atrio"}).click();
        await chat.getByRole("button", { name: "Activadas", exact: true }).waitFor().catch(async error => {
          const states = await chat.locator("body").evaluate(() => window.observedReminderStates);
          throw new Error("Subscription result: " + JSON.stringify(states) + "; history: " + await chat.locator("body").innerText({timeout:1000}).catch(() => "widget unavailable") + "; " + errors.join(", "), { cause: error });
        });
        assert.equal(await chat.getByRole("button", { name: "Activadas", exact: true }).isDisabled(), true);
        assert.equal(await page.getByRole("dialog").count(), 0);
        assert.deepEqual(errors, []);
        checks.push({ engine, repo, dayDividers: true, boldClose: true, alreadySubscribed: true });
        await context.close();
        continue;
      }
      const offer = chat.locator('[data-chat-invitation-action="install_app"]');
      await chat.getByPlaceholder("Escribi un mensaje...").waitFor();
      for(const name of ["Mi perfil","Cerrar chat"]){
        const button=chat.getByRole("button",{name,exact:true});
        assert.equal(await button.evaluate(el=>getComputedStyle(el).borderTopColor),"rgb(255, 255, 255)");
        assert.equal(await button.locator("svg").first().evaluate(el=>getComputedStyle(el).color),"rgb(255, 255, 255)");
      }
      await page.waitForTimeout(1800);
      assert.equal(await offer.count(), 0);
      assert.equal(await page.getByRole("dialog").count(), 0, "No automatic install modal at entry");
      await chat.getByRole("button", { name: "Cerrar chat", exact: true }).click();
      await page.waitForTimeout(700);
      assert.equal(await page.getByRole("dialog").count(), 0, "Closing chat must not open install modal");
      await page.getByRole("button", { name: "Abrir chat de Atrio" }).click();
      await chat.getByPlaceholder("Escribi un mensaje...").fill("Hola, quiero consultar");
      await chat.getByPlaceholder("Escribi un mensaje...").press("Enter");
      await page.waitForTimeout(300);
      assert.equal(await offer.count(), 0);
      messages.push(msg("asesor", "Bienvenida tardía", { source: "auto_welcome" }), { ...wallet, id: "another-wallet" });
      await page.waitForTimeout(1200); assert.equal(await offer.count(), 0);
      messages.push(msg("asesor", "Hola, te ayudo"));
      await chat.getByText("Hola, te ayudo", {exact: true}).waitFor();
      assert.equal(await offer.count(), 0, "An advisor reply alone does not confirm a payment");
      const progress = msg("asesor", "Validando la carga", {api2_reply: {version: 1, category: "load_status", event: "fixture", status: "processing"}});
      messages.push(progress);
      await page.waitForTimeout(1200);
      assert.equal(await offer.count(), 0, "No invitation during a pending load");

      // The chat offers installation after a confirmed operation and keeps the invitation in history (Atrio UX-016).
      const confirmation = msg("asesor", "Carga acreditada");
      confirmation.metadata.operation_notice = {version: 1, id: "load:fixture-1", kind: "load", occurredAt: confirmation.created_at};
      messages.push(confirmation);
      const success = chat.getByRole("dialog", {name: "¡Fichas cargadas!"});
      await success.getByRole("button", {name: "ENTENDIDO", exact: true}).click();
      const install = offer.getByRole("button", {name: "Instalar app", exact: true});
      await install.waitFor();
      assert.equal(await offer.count(), 1);
      await page.screenshot({path: path.join(output, `${engine}-${repo}-offer.png`)});
      await install.click();
      const guide = page.getByRole("dialog");
      await guide.waitFor();
      await guide.getByRole("button", {name: "Cerrar guía"}).click();
      await guide.waitFor({state: "detached"});
      assert.equal(await install.isEnabled(), true, "Dismissing the guide is not installation");

      await page.reload();
      await install.waitFor();
      assert.equal(await offer.count(), 1, "The original invitation survives a reload");
      assert.equal(await guide.count(), 0, "A persisted invitation does not reopen the guide");
      const manual = {...msg("asesor", "Instalación enviada por el asesor", {source: "install_instructions_rpc"}), type: "instrucciones_instalacion"};
      messages.push(manual);
      await offer.nth(1).waitFor();
      assert.equal(await guide.count(), 0, "Receiving an invitation leaves the conversation available");
      await offer.nth(1).getByRole("button", {name: "Instalar app", exact: true}).click();
      await guide.waitFor();
      await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
      await guide.waitFor({state: "detached"});
      await offer.first().getByRole("button", {name: "Instalada", exact: true}).waitFor();
      assert.equal(await offer.last().getByRole("button", {name: "Instalada", exact: true}).isDisabled(), true);
      // A completed profile and an already installed app keep their history without prompting again.
      Object.assign(profile, { whatsapp: "fixture-phone", email: "fixture@example.invalid" });
      messages.push(msg("asesor", "Completá tu perfil", {source: "profile_completion_invite"}));
      await chat.getByRole("button", {name: "Perfil completo", exact: true}).waitFor();
      assert.equal(await guide.count(), 0);
      await page.addInitScript(() => {
        const matchMedia = window.matchMedia.bind(window);
        window.matchMedia = query => query.includes("display-mode")
          ? {matches: true, addEventListener() {}, removeEventListener() {}}
          : matchMedia(query);
      });
      await page.reload();
      await offer.first().getByRole("button", {name: "Instalada", exact: true}).waitFor();
      assert.equal(await chat.getByRole("button", {name: "Instalar app", exact: true}).count(), 0);
      assert.equal(await guide.count(), 0);
      assert.deepEqual(errors, []);
      checks.push({engine, repo, headerActions: true, pendingLoadDeferred: true, verifiedLoadInvitation: true, persisted: true, manualInvitation: true, installCompletion: true, profileCompletion: true, noStandaloneOffer: true});
      console.log(JSON.stringify({ engine, repo, passed: true }));
      await context.close();
    }
  } finally { await browser.close(); }
  console.log(JSON.stringify({ engine, passed: checks.filter(check => check.engine === engine).length }));
}
await writeFile(path.join(output, "report.json"), JSON.stringify({ checks, fixtureOnly: true, productionWrites: 0 }, null, 2));
console.log(JSON.stringify({ passed: checks.length, productionWrites: 0 }));
