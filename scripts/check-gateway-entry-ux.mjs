// Actual gateway renderers/assets with local fixtures; no accounts or financial requests.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
const root = fileURLToPath(new URL("../../", import.meta.url));
const require = createRequire(new URL("../frontend/package.json", import.meta.url));
const { build } = require("esbuild");
let playwright;
try { playwright = require(path.join(process.env.APPDATA, "npm/node_modules/playwright")); }
catch { playwright = require("playwright"); }
const artifact = fileURLToPath(new URL("../.vercel/validation-entry-ux/", import.meta.url));
await mkdir(artifact, { recursive: true });
const repos = ["landing-autologuin", "ases-gateway", "ganamos-gateway", "multi-skin-gateway"];
const assets = await Promise.all(repos.map(async repo => {
  const gateway = path.join(root, repo);
  const compiled = await build({ absWorkingDir: gateway, stdin: { resolveDir: gateway, loader: "ts", contents: 'export{renderPreparationPage}from"./src/lib/preparation-page";export{applyGatewayBrowserAppearance}from"./src/lib/gateway-browser-appearance";' }, bundle: true, write: false, platform: "node", format: "cjs" });
  const module = { exports: {} }; new Function("module", "exports", compiled.outputFiles[0].text)(module, module.exports);
  return { repo, ...module.exports, css: await readFile(path.join(gateway, "public/gateway-client.css"), "utf8"), js: await readFile(path.join(gateway, "public/gateway-client.js"), "utf8") };
}));
const theme = { title: "Fixture", canvasColor: "#0b0b0f", logo: "/logo.webp", logoAlt: "Fixture", background: "#0b0b0f", accent: "#f6c84b", accentText: "#171105", text: "#ffffff", muted: "#dddddd", panel: "#17140d", panelBorder: "#725b20", spinnerTrack: "#5b481b", shadow: "none" };
const checks = [];
for (const [engine, browserType] of [["Chromium", playwright.chromium], ["WebKit", playwright.webkit]]) {
  const browser = await browserType.launch({ headless: true });
  try {
    for (const asset of assets) {
      for (const classic of [false, true]) {
        const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
        let release, cookieRequested = false, starts = 0, accounts = 0, confirmations = 0;
        const cookieGate = new Promise(resolve => { release = resolve; });
        await page.route("https://fixture.test/**", async route => {
          const url = new URL(route.request().url());
          if (url.pathname === "/api/preparations/complete") { accounts++; return route.fulfill({ json: { username: "fixtureplayer", continuation_token: "c1.fixture", entry_token: "ge1.fixture", handoff_url: "https://fixture.test/start?t=fixture" } }); }
          if (url.pathname === "/start") { starts++; assert.equal(route.request().headers().accept, "application/json"); return route.fulfill({ json: { username: "fixtureplayer", password: "fixture-password", entry_confirmation: "ge1.confirmed", entry_id: "fixture-entry", redirect_url: "https://fixture.test/home", entry_wait: { enabled: true, seconds: 60, continueButtonEnabled: true } } }); }
          if (url.pathname === "/api/session/recover") {
            if (route.request().postDataJSON().check_only !== true) {
              confirmations++; cookieRequested = true; await cookieGate;
            }
            return route.fulfill({ json: { active: true, entry_confirmed: true, entry_id: "fixture-entry" } });
          }
          if (url.pathname === "/api/session/credentials") throw Error("Entry must reuse /start credentials");
          if (url.pathname === "/home") return route.fulfill({ contentType: "text/html", body: "<p>Ingreso confirmado</p>" });
          if (url.pathname === "/logo.webp") return route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="180" viewBox="0 0 240 180"><circle cx="120" cy="90" r="64" fill="none" stroke="#f6c84b" stroke-width="3"/><text x="120" y="100" fill="#f6c84b" font-size="24" text-anchor="middle">Fixture</text></svg>' });
          return route.fulfill({ contentType: "text/html", body: asset.renderPreparationPage(classic ? "classic-fixture" : "p1.fixture", theme) });
        });
        await page.goto("https://fixture.test/prepare");
        await page.getByRole("button", { name: "Continuar a mi cuenta", exact: true }).waitFor();
        await page.locator("#password").filter({hasText:"fixture-password"}).waitFor();
        assert.equal(await page.getByRole("button", {name:"Copiar clave",exact:true}).isEnabled(), true);
        const next = page.locator("#continue");
        try { await next.click({ timeout: 5000 }); }
        catch (error) { await page.screenshot({ path: path.join(artifact, engine + "-" + asset.repo + "-continue-error.png") }); console.log(JSON.stringify({ engine, repo: asset.repo, classic, html: await page.locator("main").innerHTML() })); throw error; }
        assert.equal(await next.isDisabled(), true);
        assert.equal(await next.getAttribute("aria-busy"), "true");
        assert.equal(await next.textContent(), "Abriendo tu cuenta…");
        assert.notEqual(await next.evaluate(el => getComputedStyle(el, "::before").animationName), "none");
        assert.equal(new URL(page.url()).pathname, "/prepare");
        await next.evaluate(el => el.click());
        for (let n = 0; n < 50 && !cookieRequested; n++) await page.waitForTimeout(10);
        assert.equal(cookieRequested, true);
        if (asset.repo === repos[0] && !classic) await page.screenshot({ path: path.join(artifact, engine + "-continue-pending.png") });
        release(); await page.waitForURL("https://fixture.test/home");
        assert.equal(starts, 1); assert.equal(confirmations, 1); assert.equal(accounts, classic ? 0 : 1);
        checks.push({ repo: asset.repo, engine, landingEngine: classic ? "classic" : "constructor", busyFeedbackBeforeConfirmation: true, duplicateClickIgnored: true, starts, confirmations, fixtureAccountCalls: accounts });
        await page.close();
      }
      for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1366, height: 768 }]) {
        const page = await browser.newPage({ viewport, hasTouch: viewport.width <= 844 });
        const errors = []; page.on("pageerror", error => errors.push(String(error)));
        let frameNavigations = 0, sdkRequests = 0;
        const palette = { "landing-autologuin": "#141414", "ases-gateway": "#101114", "ganamos-gateway": "#11001f", "multi-skin-gateway": "#121212" }[asset.repo];
        const paletteRgb = "rgb(" + [1,3,5].map(index => parseInt(palette.slice(index,index+2),16)).join(", ") + ")";
        const html = asset.applyGatewayBrowserAppearance(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>${asset.css}</style></head><body><button id="provider" style="position:fixed;inset:0;background:${palette};color:white" onclick="window.providerClicks=(window.providerClicks||0)+1">Casino de prueba</button><script src="/gateway-client.js" data-chat-url="https://chat.test/embed"></script></body></html>`, palette);
        await page.route("https://fixture.test/**", route => {
          const url = new URL(route.request().url());
          if (url.pathname === "/gateway-client.js") return route.fulfill({ contentType: "application/javascript", body: asset.js });
          if (url.pathname === "/gateway-app-sdk.js") sdkRequests++;
          if (url.pathname.startsWith("/api/")) return route.fulfill({ json: { ok: true } });
          return route.fulfill({ contentType: "text/html", body: html });
        });
        await page.route("https://chat.test/**", route => {
          frameNavigations++;
          return route.fulfill({ contentType: "text/html", body: `<html style="height:100%"><body style="margin:0;height:100%;display:flex;flex-direction:column;background:#efe7e1;color:#161616;font-family:system-ui"><header style="padding:20px;background:#08786b;color:white">Tu asesor <button id="close" onclick="parent.postMessage({source:'atrio-widget',type:'atrio.widget.close'},'https://fixture.test')">Cerrar chat</button></header><main style="flex:1;min-height:0;overflow:auto">${Array.from({length:100},(_,i)=>`<p style="margin:6px 16px;padding:12px;border-radius:16px;background:white">Mensaje de prueba ${i+1}. Conversación con varias burbujas para comprobar el movimiento.</p>`).join("")}</main><footer style="padding:20px;background:white">Escribí un mensaje…</footer><script>parent.postMessage({source:'atrio-widget',type:'atrio.widget.bootstrap',presentation:{template:'whatsapp',primary:'#00cc66',primaryHover:'#00dd77',accent:'#08786b',background:'#efe7e1',surface:'#ffffff',text:'#161616',buttonText:'#ffffff',border:'#00cc66'}},'https://fixture.test');parent.postMessage({source:'atrio-widget',type:'atrio.widget.ready'},'https://fixture.test');</script></body></html>` });
        });
        await page.goto("https://fixture.test/");
        const launcher = page.locator("#gateway-chat-button"), shell = page.locator("#gateway-chat-shell");
        await launcher.waitFor();
        await page.evaluate(() => {
          const shell = document.querySelector("#gateway-chat-shell");
          window.chatMotionSamples = {};
          window.chatResizeContinuity = [];
          let resizeBefore;
          window.addEventListener("message", event => {
            if (event.data?.type === "atrio.widget.maximize") resizeBefore = shell.getBoundingClientRect();
          }, true);
          function capture() {
            const phase = shell.dataset.open === "true" ? "opening" : "closing";
            const samples = window.chatMotionSamples[phase] = [];
            const started = performance.now();
            function sample() {
              if (shell.dataset.motion !== "animating") return;
              samples.push({ width: shell.offsetWidth, height: shell.offsetHeight,
                visibleWidth: shell.getBoundingClientRect().width,
                elapsed: performance.now() - started, opacity: Number(getComputedStyle(shell).opacity),
                duration: getComputedStyle(shell).transitionDuration.split(",")[0],
                heightAnimation: shell.getAnimations().some(animation => animation.effect.getKeyframes().some(frame => "height" in frame)) });
              requestAnimationFrame(sample);
            }
            requestAnimationFrame(sample);
          }
          document.querySelector("#gateway-chat-button").addEventListener("click", capture);
          window.addEventListener("message", event => {
            if (event.data?.type === "atrio.widget.close") capture();
            if (event.data?.type !== "atrio.widget.maximize" || shell.dataset.motion !== "resizing") return;
            const after = shell.getBoundingClientRect();
            window.chatResizeContinuity.push(Math.abs(after.height - resizeBefore.height));
            const phase = event.data.maximized ? "maximizing" : "restoring";
            const samples = window.chatMotionSamples[phase] = [];
            function sample() {
              if (shell.dataset.motion !== "resizing") return;
              const box = shell.getBoundingClientRect();
              samples.push({height:shell.querySelector("iframe").offsetHeight,visibleHeight:box.height,bottom:box.bottom,
                heightAnimation:shell.getAnimations().some(animation=>animation.effect.getKeyframes().some(frame=>"height" in frame))});
              requestAnimationFrame(sample);
            }
            requestAnimationFrame(sample);
          });
        });
        const stableMotionLayout = async phase => {
          const samples = await page.evaluate(phase => window.chatMotionSamples[phase], phase);
          assert.ok(samples.length >= 2, `${phase}: motion has intermediate frames`);
          assert.ok(Math.max(...samples.map(s => s.height)) - Math.min(...samples.map(s => s.height)) <= 1, `${phase}: iframe height stays fixed while scaling`);
          assert.equal(samples.some(s => s.heightAnimation), false, `${phase}: opening/closing never relayouts the iframe through a height animation`);
          assert.ok(new Set(samples.map(s => Math.round(s.visibleWidth))).size > 1, `${phase}: visible size changes continuously`);
          if (phase === "closing") {
            assert.ok(samples.some(s => s.elapsed >= 80 && s.elapsed <= 300 && s.opacity > .95), "Content remains visible during the measured contraction");
            assert.equal(samples[0].duration, "0.52s", "Compression keeps the 520ms duration");
          }
        };
        const resizeChat = async maximized => {
          await page.frameLocator("#gateway-chat-shell iframe").locator("body").evaluate((_,maximized) => parent.postMessage({source:"atrio-widget",type:"atrio.widget.maximize",maximized},"https://fixture.test"),maximized);
          await page.waitForFunction(maximized => {
            const shell=document.querySelector("#gateway-chat-shell");
            return shell.dataset.maximized===String(maximized)&&shell.dataset.motion==="open";
          },maximized);
        };
        const stableResizeLayout = async phase => {
          const samples=await page.evaluate(phase=>window.chatMotionSamples[phase],phase);
          assert.ok(samples.length>=2,`${phase}: intermediate frames with 100 fixture messages`);
          assert.ok(Math.max(...samples.map(s=>s.height))-Math.min(...samples.map(s=>s.height))<=1,`${phase}: iframe layout stays fixed during visual resizing`);
          assert.equal(samples.some(s=>s.heightAnimation),false,`${phase}: no frame-by-frame height layout`);
          assert.ok(new Set(samples.map(s=>Math.round(s.visibleHeight))).size>1,`${phase}: visible height changes continuously`);
          assert.ok(Math.max(...samples.map(s=>s.bottom))-Math.min(...samples.map(s=>s.bottom))<=1,`${phase}: bottom edge stays anchored`);
        };
        const canvas = async () => page.locator("#gateway-browser-edge").evaluate(el => ({ background: getComputedStyle(el).backgroundColor, opacity: getComputedStyle(el).opacity, bottom: el.getBoundingClientRect().bottom, height: el.getBoundingClientRect().height, viewport: innerHeight, hitTarget: document.elementFromPoint(innerWidth / 2, innerHeight - 2)?.id }));
        for (let cycle = 0; cycle < 2; cycle++) {
          const before = await canvas(); assert.equal(before.background, paletteRgb); assert.equal(before.opacity, "1"); assert.equal(before.bottom, before.viewport); assert.ok(before.height >= 8); assert.notEqual(before.hitTarget, "gateway-browser-edge");
          assert.equal(await page.locator("body").evaluate(el => getComputedStyle(el).backgroundColor), paletteRgb);
          await launcher.click();
          const opening = await shell.evaluate(el => ({ width: el.getBoundingClientRect().width, layoutWidth: el.offsetWidth, opacity: Number(getComputedStyle(el).opacity), inert: el.inert }));
          assert.ok(opening.width > 0); assert.ok(opening.width < opening.layoutWidth); assert.equal(opening.inert, false);
          await page.waitForFunction(() => document.querySelector("#gateway-chat-shell").dataset.motion === "open");
          await stableMotionLayout("opening");
          const normalBox = await shell.boundingBox();
          // Reject requests from the provider window, even if it claims to be Atrio.
          await page.evaluate(() => window.postMessage({source:"atrio-widget",type:"atrio.widget.maximize",maximized:true},location.origin));
          assert.notEqual(await shell.getAttribute("data-maximized"), "true");
          await resizeChat(true);
          await stableResizeLayout("maximizing");
          const expandedBox = await shell.boundingBox();
          assert.ok(Math.abs(normalBox.width-expandedBox.width)<1,"Maximize preserves width");
          assert.ok(expandedBox.height>=normalBox.height,"Maximize cannot reduce the chat");
          assert.ok(expandedBox.y>=0&&expandedBox.y<80,"Maximize leaves room near the header");
          if (viewport.width <= 640) {
            assert.ok(Math.abs(expandedBox.y - 8) <= 1,"Maximized chat uses the keyboard's 8px top gap");
            // Model the mobile visual viewport; no real keyboard or player session.
            await page.evaluate(height => {
              window.originalChatVisualViewport = window.visualViewport;
              Object.defineProperty(window, "visualViewport", { configurable: true, value: Object.assign(new EventTarget(), { height, offsetTop: 0 }) });
              window.dispatchEvent(new Event("resize"));
            }, viewport.height - 300);
            await page.waitForFunction(() => document.documentElement.dataset.gatewayKeyboard === "true");
            await page.waitForTimeout(360);
            const keyboardBox = await shell.boundingBox();
            assert.ok(Math.abs(keyboardBox.y - expandedBox.y) <= 1,"Maximized and keyboard layouts reach the same top edge");
            assert.ok(keyboardBox.y + keyboardBox.height <= viewport.height - 300 + 1,"Keyboard layout stays inside the visible viewport");
            await page.evaluate(() => {
              Object.defineProperty(window, "visualViewport", { configurable: true, value: window.originalChatVisualViewport });
              window.dispatchEvent(new Event("resize"));
            });
            await page.waitForFunction(() => document.documentElement.dataset.gatewayKeyboard === "false");
            await page.waitForTimeout(360);
          }
          assert.ok(expandedBox.y+expandedBox.height<=viewport.height,"Maximize stays inside the viewport");
          await resizeChat(false);
          await stableResizeLayout("restoring");
          assert.ok(Math.abs((await shell.boundingBox()).height-normalBox.height)<1,"Restore returns to original height");
          const openCanvas = await canvas(); assert.equal(openCanvas.background, before.background);
          await page.frameLocator("#gateway-chat-shell iframe").getByRole("button", { name: "Cerrar chat" }).click();
          await page.waitForFunction(() => document.querySelector("#gateway-chat-shell").dataset.open === "false");
          const closing = await shell.evaluate(el => ({ width: el.offsetWidth, inert: el.inert })); assert.ok(closing.width > 0); assert.equal(closing.inert, true);
          // Even during contraction, the closed frame/backdrop must pass touches through.
          await page.mouse.click(20, viewport.height - 40);
          await page.waitForFunction(() => document.querySelector("#gateway-chat-shell").dataset.motion === "closed");
          await stableMotionLayout("closing");
          const closedLayout = await shell.evaluate(el => ({
            width: el.offsetWidth,
            height: el.querySelector("iframe").offsetHeight,
            desktop: matchMedia("(min-width: 641px) and (hover: hover) and (pointer: fine)").matches,
            hidden: getComputedStyle(el).visibility === "hidden",
            hitTarget: document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.id,
            backdropFilter: getComputedStyle(document.querySelector("#gateway-chat-backdrop")).backdropFilter,
          }));
          assert.equal(closedLayout.hidden, true, "Closed chat remains invisible");
          assert.notEqual(closedLayout.hitTarget, "gateway-chat-shell", "Closed desktop chat never captures provider clicks");
          if (closedLayout.desktop) {
            assert.ok(Math.abs(closedLayout.width-normalBox.width)<1,"Desktop keeps the hidden iframe width stable");
            assert.ok(Math.abs(closedLayout.height-(normalBox.height-2))<1,"Desktop keeps the hidden iframe height stable");
            assert.equal(closedLayout.backdropFilter,"none","Desktop overlay avoids a fullscreen backdrop filter");
          } else {
            assert.equal(closedLayout.width,0,"Touch and compact viewports retain the zero-size closed surface");
            assert.equal(closedLayout.backdropFilter, "none", "Closing the chat removes the receipt guide blur on touch devices");
          }
        }
        assert.equal(frameNavigations, 1); assert.equal(sdkRequests, 0); assert.equal(await page.evaluate(() => window.providerClicks), 2); assert.deepEqual(errors, []);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        // Reverse resizing from its current visible pose, then close mid-resize.
        await launcher.click(); await page.waitForFunction(() => document.querySelector("#gateway-chat-shell").dataset.motion === "open");
        await page.frameLocator("#gateway-chat-shell iframe").locator("body").evaluate(async () => {
          parent.postMessage({source:"atrio-widget",type:"atrio.widget.maximize",maximized:true},"https://fixture.test");
          await new Promise(resolve=>setTimeout(resolve,120));
          parent.postMessage({source:"atrio-widget",type:"atrio.widget.maximize",maximized:false},"https://fixture.test");
        });
        await page.waitForFunction(() => {const shell=document.querySelector("#gateway-chat-shell");return shell.dataset.maximized==="false"&&shell.dataset.motion==="open"});
        assert.ok((await page.evaluate(()=>window.chatResizeContinuity)).every(delta=>delta<=1),"Resizing/reversing begins at the visible pose without a snap");
        await page.frameLocator("#gateway-chat-shell iframe").locator("body").evaluate(async () => {
          parent.postMessage({source:"atrio-widget",type:"atrio.widget.maximize",maximized:true},"https://fixture.test");
          await new Promise(resolve=>setTimeout(resolve,120));
          parent.postMessage({source:"atrio-widget",type:"atrio.widget.close"},"https://fixture.test");
        });
        await page.waitForFunction(() => document.querySelector("#gateway-chat-shell").dataset.motion === "closed");
        const closedAfterResize = await shell.evaluate(el => {
          const box=el.getBoundingClientRect(),button=document.querySelector("#gateway-chat-button").getBoundingClientRect();
          return {desktop:matchMedia("(min-width: 641px) and (hover: hover) and (pointer: fine)").matches,
            height:el.offsetHeight,visible:getComputedStyle(el).visibility,widthDelta:Math.abs(box.width-button.width),heightDelta:Math.abs(box.height-button.height)};
        });
        assert.equal(closedAfterResize.visible,"hidden","Closing during resize hides the chat");
        if (closedAfterResize.desktop) {
          assert.ok(closedAfterResize.widthDelta<=1&&closedAfterResize.heightDelta<=1,"Desktop contraction reaches the launcher without collapsing its iframe");
        } else assert.equal(closedAfterResize.height,0,"Touch contraction still collapses its iframe");
        await launcher.click(); await page.waitForFunction(() => document.querySelector("#gateway-chat-shell").dataset.motion === "open");
        await resizeChat(false);
        // A viewport change must not retain the scale for an obsolete geometry.
        await page.frameLocator("#gateway-chat-shell iframe").locator("body").evaluate(() => parent.postMessage({source:"atrio-widget",type:"atrio.widget.maximize",maximized:true},"https://fixture.test"));
        await page.waitForFunction(() => document.querySelector("#gateway-chat-shell").dataset.maximized === "true");
        await page.setViewportSize({width:viewport.width,height:viewport.height+40});
        await page.waitForFunction(() => document.querySelector("#gateway-chat-shell").dataset.motion === "open");
        assert.equal(await shell.evaluate(el=>getComputedStyle(el).transform),"matrix(1, 0, 0, 1, 0, 0)");
        await page.setViewportSize(viewport); await resizeChat(false);
        await page.keyboard.press("Escape"); await page.waitForFunction(() => document.querySelector("#gateway-chat-shell").dataset.motion === "closed");
        // Reverse a closing animation before it finishes; stale timers must not collapse an open chat.
        await launcher.click(); await page.waitForFunction(() => document.querySelector("#gateway-chat-shell").dataset.motion === "open");
        await page.keyboard.press("Escape"); await launcher.evaluate(el => el.click());
        await page.waitForFunction(() => document.querySelector("#gateway-chat-shell").dataset.motion === "open");
        assert.equal(await shell.getAttribute("data-open"), "true"); assert.ok(await shell.evaluate(el => el.offsetWidth) > 0);
        if (asset.repo === repos[0] && viewport.width === 390) await page.screenshot({ path: path.join(artifact, engine + "-chat-open.png") });
        await page.emulateMedia({ reducedMotion: "reduce" });
        await resizeChat(true); await resizeChat(false);
        assert.equal(await shell.evaluate(el=>el.getAnimations().length),0,"Reduced motion skips size animations");
        await page.keyboard.press("Escape");
        await page.waitForFunction(() => document.querySelector("#gateway-chat-shell").dataset.motion === "closed");
        assert.equal(await shell.getAttribute("data-motion"), "closed");
        // Promotion dialogs belong to the gateway; the profile form opens inside the chat.
        await page.frameLocator("#gateway-chat-shell iframe").locator("body").evaluate(() => parent.postMessage({source:"atrio-widget",type:"atrio.widget.invitation",invitation:{id:"fixture-promo-20261027",action:"promotion",title:"PROMOCIÓN",body:"Hay una promoción disponible."}},"https://fixture.test"));
        await page.getByRole("dialog").waitFor();
        const brand = await page.locator(".gateway-app-notice-brand").evaluate(el => {
          const box=el.getBoundingClientRect(), mark=el.querySelector(".gateway-app-notice-mark").getBoundingClientRect();
          return {center:box.x+box.width/2,logoCenter:mark.x+mark.width/2};
        });
        assert.ok(Math.abs(brand.center-brand.logoCenter)<1,"Invitation logo is centered");
        checks.push({ repo: asset.repo, engine, viewport, opensFromLauncher: true, contractsBeforeCollapsing: true, noProviderTouchBlock: true, rapidReversal: true, smoothMaximizeRestore: true, fixedIframeLayoutWith100Messages: true, resizeReversal: true, closeDuringResize: true, viewportDuringResize: true, reducedMotion: true, darkEdgeInAllStates: true, frameNavigations, sdkRequests });
        await page.close();
      }
      console.log(JSON.stringify({ engine, repo: asset.repo, passed: checks.filter(check => check.engine === engine && check.repo === asset.repo).length }));
    }
  } finally { await browser.close(); }
}
await writeFile(path.join(artifact, "report.json"), JSON.stringify({ fixtureOnly: true, physicalSafariToolbarVerified: false, productionWrites: 0, checks }, null, 2));
console.log(JSON.stringify({ passed: checks.length, gateways: 4, engines: ["Chromium", "WebKit"], productionWrites: 0, physicalSafariToolbarVerified: false }));
