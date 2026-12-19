// Browser-owned installation APIs are simulated; no accounts or app installs.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const workspace = fileURLToPath(new URL("../../", import.meta.url));
const require = createRequire(
  new URL("../frontend/package.json", import.meta.url),
);
const { chromium, webkit } = require("playwright");
const baseline = process.argv.includes("--baseline");
const publicCheck = process.argv.includes("--public");
const output = fileURLToPath(
  new URL("../.local/native-client-install/", import.meta.url),
);
await mkdir(output, { recursive: true });
const results = [];
const repos = [
  "landing-autologuin",
  "ases-gateway",
  "ganamos-gateway",
  "multi-skin-gateway",
];
const domains = [
  "https://reydeases-gateway.vercel.app",
  "https://ases-del-norte-gateway.vercel.app",
  "https://ganamos-net-gateway.vercel.app",
  "https://ganamosnet.global",
];
const targets = repos.map((repo, index) => ({ repo, origin: domains[index] }));
if (publicCheck)
  targets.push({
    repo: "multi-skin-gateway",
    origin: "https://multi-skin-gateway.vercel.app",
  });
const hash = (text) =>
  createHash("sha256").update(text.replaceAll("\r\n", "\n")).digest("hex");
async function source(repo, file, origin) {
  if (baseline)
    return execFileSync("git", ["show", `HEAD:${file}`], {
      cwd: path.join(workspace, repo),
      encoding: "utf8",
    });
  const local = await readFile(path.join(workspace, repo, file), "utf8");
  if (!publicCheck) return local;
  const response = await fetch(origin + "/" + file.slice("public/".length), {
    signal: AbortSignal.timeout(15000),
  });
  assert.equal(response.status, 200);
  const published = await response.text();
  assert.equal(
    hash(published),
    hash(local),
    `Published source differs: ${origin} ${file}`,
  );
  return published;
}
const engines = [["chromium", chromium], ["webkit", webkit]];
async function checkAutomaticSuggestion(page, repo) {
  const suggestion = page.locator("#gateway-install-prompt");
  const chat = page.locator("#gateway-chat-button");
  const lobby = page.frameLocator("#gateway-casino");
  const enter = lobby.getByRole("button", { name: "Abrir juego" });
  const minimize = () => page.evaluate(() => document.querySelector("#gateway-chat-backdrop").click());
  const repeat = async () => {
    await page.clock.fastForward(30 * 60 * 1000);
    await page.evaluate(() => document.querySelector("#gateway-chat-button").click());
    await minimize();
    await page.clock.runFor(4500);
    await suggestion.waitFor();
  };
  await enter.waitFor();
  await minimize();
  await page.evaluate(() => window.dispatchEvent(new Event("gateway:game-launch")));
  await page.clock.runFor(5000);
  assert.equal(await suggestion.count(), 0, "A game launch cancels the invitation even if navigation is slow");
  await page.evaluate(() => document.querySelector("#gateway-chat-button").click());
  await minimize();
  await page.evaluate(() => {
    // A mobile toolbar resize changes the viewport. The footer height must be
    // rechecked without reading every game card or unhiding native support.
    const cards = document.createElement("section");
    cards.hidden = true;
    cards.innerHTML = "<div></div>".repeat(100) + "<aside><span class='crisp-client'></span></aside>";
    window.cardReads = 0;
    for (const card of cards.querySelectorAll("div")) {
      card.getBoundingClientRect = () => { window.cardReads++; return new DOMRect(); };
    }
    document.body.append(cards);
    document.querySelector("nav").style.height = "124px";
    window.dispatchEvent(new Event("resize"));
  });
  if (repo === "ganamos-gateway" || repo === "ases-gateway") {
    const widget = page.locator("aside:has(.crisp-client)");
    await widget.evaluate(node => node.style.setProperty("display", "block", "important"));
    assert.equal(await widget.evaluate(node => node.style.display), "none", "A reactivated native widget stays hidden");
  }
  await page.clock.runFor(2900);
  assert.equal(await page.evaluate(() => window.cardReads), 0, "No catalog-wide layout reads");
  await lobby.locator("main").evaluate(node => {
    node.scrollTop = 12;
    node.dispatchEvent(new Event("scroll"));
  });
  await page.clock.runFor(2300);
  assert.equal(await suggestion.count(), 0, "Scroll in the casino frame restarts the four quiet seconds");
  await page.clock.runFor(2300);
  await suggestion.waitFor();
  assert.equal(await page.locator("[data-pwa-guide=install]").count(), 0);
  assert.equal(await page.evaluate(() => window.promptCount), 0);
  const box = await suggestion.boundingBox();
  const launcher = await chat.boundingBox();
  assert.ok(box.x > 0 && box.x + box.width < launcher.x, "The suggestion leaves room for the launcher");
  const footer = await page.locator("nav").boundingBox();
  assert.ok(box.y + box.height < footer.y, "The suggestion leaves the footer clear");
  assert.ok(launcher.y + launcher.height < footer.y, "The chat button leaves the footer clear");
  await enter.tap({ timeout: 2500 });
  assert.equal(await enter.getAttribute("data-clicked"), "yes", "The first tap reached the game");
  assert.equal(await suggestion.count(), 0, "The suggestion goes away when interacting with the casino");
  await page.evaluate(() => document.querySelector("#gateway-chat-button").click());
  await minimize();
  await page.clock.runFor(4500);
  assert.equal(await suggestion.count(), 0, "The cooldown applies even without opening the guide");
  await repeat();
  await suggestion.getByRole("button", { name: "Descartar invitación de instalación" }).tap();
  assert.equal(await suggestion.count(), 0);
  assert.equal(await page.locator("[data-pwa-guide=install]").count(), 0);
  await repeat();
  await suggestion.getByRole("button", { name: "Instalar app" }).tap();
  assert.equal(await suggestion.count(), 0);
}
const selectedEngine = process.argv.includes("--quick") ? "chromium" : process.argv.includes("--webkit") ? "webkit" : null;
for (const [engine, launcher] of engines.filter(([name]) => !selectedEngine || name === selectedEngine)) {
  const browser = await launcher.launch();
  try {
    for (const { repo, origin } of targets) {
      const sdk = await source(repo, "public/gateway-app-sdk.js", origin);
      const client = await source(repo, "public/gateway-client.js", origin);
      const css = await source(repo, "public/gateway-client.css", origin);
      if (publicCheck) {
        await source(repo, "public/atrio-push-delivery.js", origin);
        await source(repo, "public/gateway-sw.js", origin);
      }
      const guide = await source(repo, "public/gateway-pwa-guide.js", origin);
      const currentOrigin = "https://install.fixture.test";
      const chatOrigin = "https://chat.fixture.test";
      for (const mode of ["automatic", "accepted", "dismissed", "error", "late", "ios", "replaced", "installed-first"]) {
        const ios = mode === "ios";
        const automatic = mode === "automatic";
        const context = await browser.newContext({
          hasTouch: automatic,
          viewport: { width: 360, height: 740 }, reducedMotion: "reduce", serviceWorkers: "block",
          userAgent: ios
            ? "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/605.1"
            : "Mozilla/5.0 (Linux; Android 13) Chrome/130.0 Mobile Safari/537.36",
        });
        const page = await context.newPage();
        const errors = [], unexpectedOrigins = [];
        try {
          page.setDefaultTimeout(8000);
          if (automatic) await page.clock.install();
          page.on("pageerror", error => errors.push(error.message));
          await context.route("**/*", route => {
            const { origin: requestOrigin, pathname } = new URL(route.request().url());
            if (requestOrigin !== currentOrigin && requestOrigin !== chatOrigin) {
              unexpectedOrigins.push(requestOrigin);
              return route.abort();
            }
            if (pathname === "/home") return route.fulfill({ contentType: "text/html; charset=utf-8", body:
              '<main style="overflow:auto;height:90vh"><div style="height:200vh;padding-top:40vh"><button onclick="this.dataset.clicked=\'yes\'">Abrir juego</button></div></main>' });
            if (pathname === "/") return route.fulfill({ contentType: "text/html; charset=utf-8", body:
              '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/gateway-client.css"><body>' +
              (automatic ? '<iframe id="gateway-casino" src="/home" style="position:fixed;inset:0;width:100%;height:100%;border:0"></iframe>' +
                '<nav style="position:fixed;inset:auto 0 0;height:112px;background:#152840">Menú</nav>' : '') +
              '<script src="/gateway-app-sdk.js"></script><script src="/gateway-client.js" data-chat-url="' + chatOrigin + '/embed" data-initial-chat-open="true"></script>' });
            if (pathname === "/embed") return route.fulfill({ contentType: "text/html", body: '<body>Fixture</body>' });
            if (pathname === "/gateway-app-sdk.js") return route.fulfill({ contentType: "text/javascript; charset=utf-8", body: sdk });
            if (pathname === "/gateway-client.js") return route.fulfill({ contentType: "text/javascript; charset=utf-8", body: client });
            if (pathname === "/gateway-pwa-guide.js") return route.fulfill({ contentType: "text/javascript; charset=utf-8", body: guide });
            if (pathname === "/gateway-client.css") return route.fulfill({ contentType: "text/css", body: css });
            return route.fulfill({ json: { ok: true, showHow: true } });
          });
          await context.addInitScript(() => {
            window.promptCount = 0;
            window.offerNative = fail => {
              const event = new Event("beforeinstallprompt", { cancelable: true });
              event.prompt = () => {
                window.promptCount++;
                window.hadGesture = navigator.userActivation?.isActive;
                if (fail) throw Error("fixture: browser did not open");
              };
              event.userChoice = new Promise(resolve => { window.choose = outcome => resolve({ outcome }); });
              window.dispatchEvent(event);
            };
            Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: {
              register: async () => null, ready: Promise.resolve(null), getRegistration: async () => null,
            } });
          });
          await page.goto(currentOrigin);
          await page.waitForFunction(() => Boolean(window.GatewayApp));
          if (mode !== "late") await page.evaluate(fail => window.offerNative(fail), mode === "error");
          await page.frameLocator("#gateway-chat-shell iframe").getByText("Fixture").waitFor({ state: "attached" });
          const chat = page.frame({ url: chatOrigin + "/embed" });
          assert.ok(chat);
          const requestGuide = () => chat.evaluate(target => parent.postMessage({
            source: "atrio-widget", type: "atrio.widget.request-install", fromMessage: true,
          }, target), currentOrigin);
          if (automatic) await checkAutomaticSuggestion(page, repo);
          else await requestGuide();
          const dialog = page.locator("[data-pwa-guide=install]");
          const sheet = dialog.locator(".ig-sheet");
          await sheet.waitFor();
          const box = await sheet.boundingBox();
          assert.equal(await page.evaluate(() => window.promptCount), 0);
          if (ios) {
            assert.ok(box.y + box.height / 2 > 410, "Safari guide keeps its bottom position");
            assert.match(await sheet.innerText(), /Compartir/);
            await sheet.getByRole("button", { name: "Ver cómo" }).waitFor();
            await sheet.getByRole("button", { name: "Ahora no" }).click();
          } else {
            assert.ok(Math.abs(box.y + box.height / 2 - 370) <= 15, "Android guide is centered");
            if (mode === "late") {
              assert.match(await sheet.innerText(), /tres puntos.*barra de direcciones/s);
              assert.match(await sheet.innerText(), /Agregar a la pantalla principal/);
              assert.doesNotMatch(await sheet.innerText(), /Compartir/);
              await page.evaluate(() => window.offerNative(false));
            }
            await sheet.getByRole("button", { name: "Instalar", exact: true }).click();
            assert.equal(await page.evaluate(() => window.promptCount), 1);
            if (engine === "chromium") assert.equal(await page.evaluate(() => window.hadGesture), true);
            if (mode === "error") {
              await sheet.getByText("La instalación directa no está disponible.", { exact: false }).waitFor();
              assert.match(await sheet.innerText(), /Agregar a la pantalla principal/);
            } else {
              assert.equal(await sheet.isVisible(), false, "browser confirmation is the only visible dialog");
              assert.equal(await dialog.locator(".ig-steps").count(), 0, "consuming the event cannot redraw the manual guide");
              if (mode === "replaced") {
                await requestGuide();
                await page.waitForTimeout(30);
                assert.equal(await sheet.isVisible(), false, "a second invitation cannot cover the native prompt");
                assert.equal(await page.evaluate(() => window.promptCount), 1);
              }
              if (mode === "installed-first") await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
              const outcome = mode === "dismissed" ? "dismissed" : "accepted";
              await page.evaluate(choice => window.choose(choice), outcome);
              if (mode === "dismissed") {
                await sheet.getByText("Podés instalarla más tarde", { exact: false }).waitFor();
                assert.match(await sheet.innerText(), /Agregar a la pantalla principal/);
              } else if (mode !== "installed-first") {
                await sheet.getByText("Instalación solicitada").waitFor();
                assert.equal(await dialog.locator(".ig-steps").count(), 0);
                assert.equal(await page.evaluate(() => localStorage.getItem("gateway:installed")), null);
                await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
              }
              if (outcome === "accepted") {
                await sheet.waitFor({ state: "detached" });
                assert.equal(await page.evaluate(() => localStorage.getItem("gateway:installed")), "1");
                assert.equal(await page.evaluate(() => window.GatewayApp.canInstall()), false);
              }
            }
          }
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
          assert.deepEqual(errors, []);
          assert.deepEqual(unexpectedOrigins, []);
          results.push({ repo, engine, mode, ...(publicCheck ? { origin } : {}) });
          console.log("PASS native install", repo, engine, mode);
        } catch (cause) {
          const sheet = await page.locator("[data-pwa-guide=install] .ig-sheet").allTextContents();
          throw new Error(`${repo} ${engine} ${mode}: ${JSON.stringify({ sheet, errors, unexpectedOrigins })}`, { cause });
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
}
await writeFile(
  path.join(output, publicCheck ? "public-results.json" : "results.json"),
  JSON.stringify(
    { simulatedBrowserApi: true, realInstalls: 0, results },
    null,
    2,
  ),
);
