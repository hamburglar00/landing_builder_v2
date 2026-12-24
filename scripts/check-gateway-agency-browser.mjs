import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile, mkdir, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {loadSource} from "./gateway-browser-fixtures.mjs";
import {loadProductPaths} from "./product-worktrees.mjs";

const require = createRequire(new URL("../frontend/package.json", import.meta.url));
let playwright;
try { playwright = require(path.join(process.env.APPDATA, "npm/node_modules/playwright")); }
catch { playwright = require("playwright"); }
const productPath = loadProductPaths();
const output = fileURLToPath(new URL("../.local/gateway-agency-resume-20261112", import.meta.url));
await mkdir(output, { recursive: true });
const providers = { rey_de_ases: "landing-autologuin", ases_del_norte: "ases-gateway", ganamos_net: "ganamos-gateway", multi_skin: "multi-skin-gateway" };
const agencyFrame = { card: ".auth-card", logo: ".brand img" };
function geometry(page, selectors) {
  return page.evaluate(selectors => Object.fromEntries(Object.entries(selectors).map(([name, selector]) => {
    const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
    return [name, { x, y, width, height }];
  })), selectors);
}
function assertGeometry(actual, reference, state) {
  for (const [element, box] of Object.entries(actual)) {
    for (const [dimension, value] of Object.entries(box)) {
      assert.ok(Math.abs(value - reference[element][dimension]) <= 1,
        `${state} ${element}.${dimension}: ${value} vs ${reference[element][dimension]}\n${JSON.stringify({ actual, reference })}`);
    }
  }
}
async function assertCompactCopyButton(button, state) {
  const { hitHeight, outlineHeight, outlineStyle } = await button.evaluate(node => {
    const outline = getComputedStyle(node, "::before");
    const hitHeight = node.getBoundingClientRect().height;
    return {
      hitHeight,
      outlineHeight: hitHeight - parseFloat(outline.top) - parseFloat(outline.bottom),
      outlineStyle: outline.borderTopStyle,
    };
  });
  assert.ok(hitHeight >= 44, `${state}: Copiar retains a 44 px touch area`);
  assert.equal(outlineStyle, "solid", `${state}: Copiar has a visible outline`);
  assert.ok(outlineHeight >= 27 && outlineHeight <= 29, `${state}: Copiar keeps a compact outline (${outlineHeight}px)`);
}

const pages = new Map();
const referralPages = new Map();
const referral = { code: "fixture-referral", offer: "un bono del 10%" };
for (const [provider,repo] of Object.entries(providers)) {
  const {gatewayAgencyPage} = await loadSource(productPath(repo),"export {gatewayAgencyPage} from './src/lib/gateway-agency-page';");
  const origin = "https://gateway.example";
  const previewBrand = provider === "multi_skin" ? "ganamos_plus" : provider;
  const html = await gatewayAgencyPage(provider,17,undefined,undefined,undefined,false,undefined,origin).text();
  assert.ok(html.includes(`property="og:image" content="${origin}/social-preview/${previewBrand}.png"`));
  if (provider === "multi_skin") {
    const bet30 = await gatewayAgencyPage(provider,17,undefined,"bet30",undefined,false,undefined,origin).text();
    assert.ok(bet30.includes(`property="og:image" content="${origin}/social-preview/bet30.png"`));
  }
  const brandCodes = [previewBrand];
  if (provider === "multi_skin") {
    const skins = await readdir(productPath(repo,"public","skins"), {withFileTypes:true});
    brandCodes.push(...skins.filter(skin => skin.isDirectory() && skin.name !== previewBrand).map(skin => skin.name));
  }
  const packageScripts = JSON.parse(await readFile(productPath(repo,"package.json"),"utf8")).scripts;
  assert.ok(!Object.values(packageScripts).some(command => command.includes("build-gateway-social-previews")),
    "Ordinary gateway builds must not depend on the manual preview generator");
  for (const code of brandCodes) {
    const image = await readFile(productPath(repo,"public","social-preview",code+".png"));
    assert.equal(image.subarray(0,8).toString("hex"), "89504e470d0a1a0a");
    assert.equal(image.readUInt32BE(16), 1200);
    assert.equal(image.readUInt32BE(20), 630);
  }
  pages.set(provider,html);
  referralPages.set(provider, await gatewayAgencyPage(provider,17,undefined,undefined,undefined,false,referral,origin).text());
}
let checks = 0;
for (const [engineName, engine] of [["Chromium", playwright.chromium], ["WebKit", playwright.webkit]]) {
  const browser = await engine.launch({ headless: true });
  try {
    for (const [provider, repo] of Object.entries(providers)) for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 667, height: 375 }, { width: 1365, height: 768 }]) {
      const context = await browser.newContext({ viewport });
      let page = await context.newPage();const calls = [], errors = [];
      let reject = true, recovery = "missing", confirmed = true, repair = "none";
      let heldRequest;
      function holdNext(action) {
        const started = Promise.withResolvers(), release = Promise.withResolvers();
        heldRequest = { action, started, release };
        return { started: started.promise, release: release.resolve };
      }
      async function waitIfHeld(action) {
        if (heldRequest?.action !== action) return;
        const gate = heldRequest;
        heldRequest = undefined;
        gate.started.resolve();
        await gate.release.promise;
      }
      async function assertEntering(selector, label = "Ingresando a tu cuenta…") {
        const button = page.locator(selector);
        assert.equal(await button.textContent(), label);
        assert.equal(await button.innerText(), label);
        assert.equal(await button.getAttribute("aria-busy"), "true");
        assert.equal(await button.isDisabled(), true);
        assert.equal(await page.getByRole("button", { name: label, exact: true }).count(), 1);
        assert.equal(await page.getByRole("progressbar").count(), 0);
        assert.equal(await page.locator("#agency-feedback").textContent(), "");
        assert.equal(await button.evaluate(el => getComputedStyle(el, "::before").animationName), "spin");
        await page.emulateMedia({ reducedMotion: "reduce" });
        assert.equal(await button.evaluate(el => getComputedStyle(el, "::before").animationName), "none");
        await page.emulateMedia({ reducedMotion: "no-preference" });
      }
      const returningName = "cliente<prueba>";
      const session = { entry_confirmation: "ge1.fixture", recovery_token: "encrypted-fixture", redirect_url: "/home?gateway_chat=open" };
      const html = pages.get(provider);
      page.on("pageerror", e => errors.push(e.message));
      await context.route("**/*", async route => {
        const url = new URL(route.request().url());
        assert.equal(url.origin, "https://gateway.example");
        if (url.pathname === "/17") return route.fulfill({ contentType: "text/html", body: url.searchParams.has("ref") ? referralPages.get(provider) : html });
        if (/\.(webp|png|svg)$/.test(url.pathname)) {
          const asset = path.join(productPath(repo), "public", url.pathname);
          return route.fulfill({ contentType: url.pathname.endsWith("webp") ? "image/webp" : "image/png", body: await readFile(asset) });
        }
        if (url.pathname === "/api/agency-entry/17") {
          const input=route.request().postDataJSON();calls.push(input);
          await waitIfHeld(input.action);
          if(input.action==='resume') {
            if(recovery==='network')return route.abort();
            return route.fulfill({contentType:'application/json',body:JSON.stringify(recovery==='active'?
              {active:true,username:returningName,...session}:
              {active:false,...(recovery==='different'?{different_account:true}:{})})});
          }
          if (input.action === "register" && !reject) return route.fulfill({ json: { account_created: true, username: "cliente", password: "fixture-password", continuation: "fixture-continuation" } });
          if (input.action === "prepare_created") return route.fulfill({ json: { username: "cliente", ...session } });
          return route.fulfill({ status: reject ? 401 : 200, contentType: "application/json", body: JSON.stringify(reject ? { error: "Revisá tus datos." } : { username:"cliente",entry_confirmation: "ge1.fixture", recovery_token: "encrypted-fixture", redirect_url: "/home?gateway_chat=open" }) });
        }
        if (url.pathname === "/api/session/recover") {
          await waitIfHeld("confirm");
          const proof = route.request().postDataJSON();
          if (repair !== "none" && proof.recovery_token) return route.fulfill({ json: { active: true, entry_repaired: true } });
          const exact = confirmed && repair !== "blocked" && proof.entry_confirmation === "ge1.fixture";
          return route.fulfill({ json: { active: exact, entry_confirmed: exact } });
        }
        if(url.pathname === "/manifest.webmanifest") return route.fulfill({json:{name:"Fixture",icons:[]}});
        if (route.request().resourceType() === "image" && url.pathname.endsWith(".ico")) return route.fulfill({ status: 204 });
        if (/^\/(?:gateway-assets\/[a-f0-9]{16}\/|gateway-compat\/)?gateway-client\.(js|css)$/.test(url.pathname)) {
          return route.fulfill({ contentType: url.pathname.endsWith(".js") ? "application/javascript" : "text/css", body: "" });
        }
        assert.ok(["/home", "/entry"].includes(url.pathname), "Unexpected agency fixture request: " + url.pathname);
        return route.fulfill({ contentType: "text/html", body: "<main>Casino y chat</main>" });
      });
      await page.goto("https://gateway.example/17");
      await page.locator('#username').waitFor({state:'visible'});
      assert.equal(await page.locator("#agency-creating").isVisible(), false);
      const layoutCase = `${engineName} ${provider} ${viewport.width}x${viewport.height}`;
      const loginBoxes = { ...agencyFrame, title: "#title", action: "#agency-form .agency-action-slot", first: "#username", second: "#password" };
      const login = await geometry(page, loginBoxes);
      assert.equal(calls.length,1);assert.equal(calls[0].action,'resume');
      assert.equal(await page.locator('#name').isVisible(),false);
      assert.equal(await page.locator("#submit").evaluate(el=>getComputedStyle(el).color), "rgb(255, 255, 255)");
      assert.equal(await page.locator("#toggle").evaluate(el=>getComputedStyle(el).color), "rgb(255, 255, 255)");
      assert.notEqual(await page.locator("html").evaluate(el=>getComputedStyle(el).backgroundColor), "rgb(7, 7, 10)");
      if(engineName==='Chromium')await page.screenshot({path:path.join(output,`${provider}-${viewport.width}-register.png`),fullPage:true});
      assert.equal(await page.locator("img").evaluate(img => img.complete && img.naturalWidth > 0), true);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      assert.ok((await page.locator("img").boundingBox()).width >= 200);
      if (engineName === "Chromium" && (viewport.width === 390 || provider === "ganamos_net")) await page.screenshot({ path: path.join(output, `${provider}-${viewport.width}.png`), fullPage: true });
      await page.locator("#username").fill("cliente"); await page.locator("#password").fill("fixture-password");
      await page.locator("#show-password").click(); assert.equal(await page.locator("#password").getAttribute("type"), "text");
      const manualLogin = holdNext("login");
      await page.locator("#submit").click(); await manualLogin.started;
      assertGeometry(await geometry(page, loginBoxes), login, layoutCase + " verifying login");
      await assertEntering("#submit", "Verificando tu cuenta…"); manualLogin.release();
      await page.locator("#error").filter({ hasText: "Revisá tus datos." }).waitFor();
      assert.equal(await page.locator("#submit").textContent(), "Ingresar");
      assert.equal(await page.locator("#submit").getAttribute("aria-busy"), "false");
      assert.equal(await page.locator("#submit").isEnabled(), true); checks++;
      reject = false;
      const manualConfirmation = holdNext("confirm");
      await page.locator("#submit").click(); await manualConfirmation.started;
      await assertEntering("#submit"); manualConfirmation.release();
      await page.waitForURL("**/home?gateway_chat=open");
      assert.equal(await page.evaluate(() => JSON.parse(sessionStorage.getItem("gateway:agency-entry-timing"))?.entrySource), "agency");
      assert.deepEqual(calls.at(-1), { agency_id: 17, action: "login", username: "cliente", password: "fixture-password" });
      assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes("fixture-password")), false); checks++;
      recovery="active";await page.close();page=await context.newPage();page.on("pageerror",e=>errors.push(e.message));
      const returningConfirmation = holdNext("confirm");
      await page.goto("https://gateway.example/17"); await returningConfirmation.started;
      assert.equal(await page.locator("#agency-continue").textContent(), "Acceder a mi cuenta");
      await page.locator("#agency-continue").click(); await assertEntering("#agency-continue");
      returningConfirmation.release(); await page.waitForURL("**/home?gateway_chat=open");
      assert.equal(calls.at(-1).action,"resume");checks++;recovery="missing";
      await page.goto("https://gateway.example/17"); await page.locator('#username').waitFor({state:'visible'});await page.locator("#toggle").click();await page.locator("#name").waitFor({state:"visible"});
      const signupBoxes = { ...agencyFrame, title: "#title", action: "#agency-form .agency-action-slot", first: "#name" };
      assertGeometry(await geometry(page, signupBoxes), login, layoutCase + " signup");
      const creating = holdNext("register");
      await page.locator("#name").fill("Nombre Cliente"); await page.locator("#submit").click(); await creating.started;
      assert.equal(await page.getByRole("progressbar", { name: "Creando tu cuenta" }).count(), 1);
      assert.equal(await page.locator("#agency-creating").innerText(), "Creando tu cuenta…");
      assert.equal(await page.locator("#title").isVisible(), false);
      assert.equal(await page.locator(".entry-progress-stops").isVisible(), false);
      assert.equal(await page.locator("#submit").isVisible(), false);
      assert.equal(await page.locator("#name").isEditable(), false);
      assertGeometry(await geometry(page, { ...signupBoxes, title: "#agency-creating" }), login, layoutCase + " creating");
      assert.deepEqual(calls.at(-1), { agency_id: 17, action: "register", name: "Nombre Cliente", present_account:true });
      const preparingCreated = holdNext("prepare_created");
      await page.evaluate(() => { performance.now = () => 0; });
      creating.release(); await preparingCreated.started;
      await page.locator("#agency-created-title").waitFor(); assert.equal(await page.locator("#agency-account-password").innerText(), "fixture-password");
      assert.equal(await page.locator("#agency-creating").isVisible(), false);
      const credentialsBoxes = { ...agencyFrame, title: "#agency-account-title", action: "#agency-account .agency-action-slot",
        first: ".agency-value:has(#agency-account-username)", second: ".agency-value:has(#agency-account-password)" };
      assertGeometry(await geometry(page, credentialsBoxes), login, layoutCase + " credentials");
      assert.equal(await page.locator(".agency-success-check").isVisible(), true);
      assert.match(await page.locator("#agency-continue").evaluate(node => getComputedStyle(node).backgroundImage), /rgb\(24, 131, 71\)/);
      const title = page.locator("#agency-account-title");
      assert.equal(await title.evaluate(el => document.activeElement === el && getComputedStyle(el).outlineStyle === "none"), true);
      const copyUser = page.getByRole("button", {name:"Copiar usuario"});
      const copyPassword = page.getByRole("button", {name:"Copiar clave"});
      const continueButton = page.locator("#agency-continue");
      await assertCompactCopyButton(copyUser, layoutCase + " username copy");
      await assertCompactCopyButton(copyPassword, layoutCase + " password copy");
      await continueButton.evaluate(button => button.click());
      assert.equal(await continueButton.isEnabled(), true);
      await page.evaluate(() => { performance.now = () => 400; });
      await page.evaluate(() => Object.defineProperty(navigator, "clipboard", {configurable:true,
        value:{writeText: async value => {window.fixtureCopied = value;}}}));
      await page.keyboard.press("Tab");
      assert.equal(await copyUser.evaluate(el => el.matches(":focus-visible") && getComputedStyle(el).outlineStyle !== "none"), true);
      await copyUser.click();
      assert.equal(await copyUser.innerText(), "Copiado");
      await assertCompactCopyButton(copyUser, layoutCase + " username copied");
      assert.equal(await page.evaluate(() => window.fixtureCopied), await page.locator("#agency-account-username").innerText());
      await copyPassword.click();
      assert.equal(await page.locator("#agency-copy-feedback").textContent(), "Clave copiada.");
      assert.equal(await page.locator("#agency-continue").textContent(), "Continuar a mi cuenta");
      await page.locator("#agency-continue").click(); await assertEntering("#agency-continue");
      assertGeometry(await geometry(page, credentialsBoxes), login, layoutCase + " continuing");
      confirmed=false; preparingCreated.release();
      await page.locator("#agency-feedback").filter({hasText:"No pudimos confirmar"}).waitFor();
      assert.equal(await page.locator("#agency-continue").textContent(), "Continuar a mi cuenta");
      assert.equal(await page.locator("#agency-continue").getAttribute("aria-busy"), "false");
      confirmed=true;
      // Move off the button after its error message shifts the centered card.
      await page.mouse.move(0, 0);
      await page.locator("#agency-continue").click();
      await page.waitForURL("**/entry?gateway_chat=open&gateway_action=wallet");
      assert.equal(calls.at(-1).action, "prepare_created"); checks++;
      for(const state of ['active','different','network']) {
        recovery=state;const before=calls.length;await page.goto('https://gateway.example/17');
        if(state==='active'){await page.locator('#agency-continue').click();await page.waitForURL('**/home?gateway_chat=open');}
        else {await page.locator('#username').waitFor({state:'visible'});assert.equal(Boolean(await page.locator('#error').textContent()),state==='network');}
        if(state==='network') {
          assert.equal(await page.locator('#retry-recovery').count(),0);
          assert.equal(await page.locator('#username').isVisible(),true);
        }
        assert.equal(calls.length,before+1);assert.equal(calls.at(-1).action,'resume');checks++;
      }
      recovery='active';confirmed=false;const before=calls.length;await page.goto('https://gateway.example/17');
      await page.locator('#agency-feedback').filter({hasText:'No pudimos confirmar'}).waitFor();
      assert.equal(new URL(page.url()).pathname,'/17');assert.equal(calls.length,before+1);checks++;
      confirmed=true;
      for (const state of ["accepted","blocked"]) {
        repair=state;
        await page.goto("https://gateway.example/17");
        if (state==="accepted"){await page.locator("#agency-continue").click();await page.waitForURL("**/home?gateway_chat=open");}
        else {
          await page.locator("#agency-feedback").filter({hasText:"No pudimos confirmar"}).waitFor();
          assert.equal(new URL(page.url()).pathname, "/17");
        }
        checks++;
      }
      repair="none";
      if (viewport.width === 390) {
        // Model engines that discard any selector list containing :has().
        recovery = "missing"; reject = true;
        await page.goto("https://gateway.example/17");
        await page.locator("#username").waitFor();
        await page.evaluate(() => {
          for (const sheet of document.styleSheets) {
            for (let index = sheet.cssRules.length - 1; index >= 0; index--) {
              if (sheet.cssRules[index].selectorText?.includes(":has(")) sheet.deleteRule(index);
            }
          }
        });
        assert.equal(await page.locator("#agency-creating").isVisible(), false);
        await page.locator("#toggle").click();
        const failedSignup = holdNext("register");
        await page.locator("#name").fill("Nombre Cliente");
        await page.locator("#submit").click(); await failedSignup.started;
        assert.equal(await page.locator("#agency-creating").isVisible(), true);
        assert.equal(await page.locator("#title").isVisible(), false);
        failedSignup.release();
        await page.locator("#error").filter({ hasText: "Revisá tus datos." }).waitFor();
        assert.equal(await page.locator("#title").isVisible(), true);
        assert.equal(await page.locator("#agency-creating").isVisible(), false);
        checks++;
      }
      recovery="active";
      const start = new Date("2026-11-19T12:00:00Z");
      await page.clock.install({ time: start });
      await page.clock.pauseAt(new Date(start.getTime() + 1000));
      await page.goto("https://gateway.example/17");
      await page.locator("#agency-returning-title").waitFor();
      assert.equal(await page.locator("#agency-recovering").textContent(), "");
      const greeting = page.locator("#agency-account-title");
      assert.equal(await greeting.innerText(), "¡Hola de nuevo, " + returningName + "!");
      assert.equal(await greeting.evaluate(el => document.activeElement === el && getComputedStyle(el).outlineStyle === "none"), true);
      assert.equal(await page.locator("#agency-returning-name > *").count(), 0);
      const colors = await page.evaluate(() => ({
        greeting: getComputedStyle(document.getElementById("agency-returning-title")).color,
        username: getComputedStyle(document.getElementById("agency-returning-name")).color,
        accent: getComputedStyle(document.documentElement).getPropertyValue("--returning-accent").trim(),
      }));
      assert.equal(colors.greeting, "rgb(255, 255, 255)");
      const accentRgb = colors.accent.slice(1).match(/../g).map(pair => parseInt(pair, 16)).join(", ");
      assert.equal(colors.username, "rgb(" + accentRgb + ")");
      assert.equal(await page.getByRole("progressbar").count(), 0);
      const slowReturn = holdNext("resume");
      await page.goto("https://gateway.example/17"); await slowReturn.started;
      const logo = page.locator(".brand img"), initialLogo = await logo.boundingBox();
      assertGeometry(await geometry(page, agencyFrame), login, layoutCase + " checking remembered account");
      await page.clock.runFor(299);
      assert.equal(await page.locator("#agency-recovering").innerText(), "");
      await page.clock.runFor(1);
      assert.equal(await page.locator("#agency-recovering").innerText(), "Verificando tu cuenta…");
      assert.deepEqual(await logo.boundingBox(), initialLogo);
      assert.equal(await page.getByRole("progressbar").count(), 0);
      const manualAccess = page.locator("#agency-manual-access");
      await page.clock.runFor(1199);
      assert.equal(await manualAccess.isVisible(), false);
      await page.clock.runFor(1);
      assert.equal(await manualAccess.isVisible(), true);
      assert.deepEqual(await logo.boundingBox(), initialLogo);
      slowReturn.release(); await page.locator("#agency-returning-title").waitFor();
      assert.equal(await manualAccess.isVisible(), false);
      await page.clock.resume();
      assertGeometry(await geometry(page, { ...agencyFrame, action: "#agency-account .agency-action-slot" }), login, layoutCase + " returning");
      const stalled = holdNext("resume");
      await page.goto("https://gateway.example/17"); await stalled.started;
      await page.clock.fastForward(1500);
      const atChoice = calls.length;
      await manualAccess.click();
      assert.equal(await page.locator("#username").evaluate(el => document.activeElement === el), true);
      if(viewport.width===390){
        const keyboard = await page.evaluate(async()=>{
          const input=document.getElementById("username"),action=document.getElementById("submit");
          input.focus();
          const visual=window.visualViewport;
          const calls=[];
          action.scrollIntoView=options=>calls.push(options.block);
          const resize=async height=>{
            Object.defineProperty(visual,"height",{configurable:true,value:height});
            visual.dispatchEvent(new Event("resize"));
            await new Promise(resolve=>setTimeout(resolve,280));
          };
          try {
            await resize(100); // The focused field would disappear.
            await resize(400);
            return calls;
          }finally{
            delete action.scrollIntoView;delete visual.height;
          }
        });
        assert.deepEqual(keyboard,["end"],layoutCase+" shows submit above keyboard when both controls fit");checks++;
      }
      await page.locator("#username").fill("otro_usuario");
      stalled.release();
      await page.clock.fastForward(12500);
      assert.equal(await page.locator("#username").inputValue(), "otro_usuario");
      assert.equal(await page.locator("#username").isVisible(), true);
      assert.equal(await page.locator("#agency-account").isVisible(), false);
      assert.equal(await page.locator("#error").innerText(), "");
      assert.equal(calls.length, atChoice, "Choosing manual login never sends credentials or creates an account");
      checks+=3;
      if (viewport.width === 320) {
        await page.goto("https://gateway.example/17?ref=" + referral.code);
        assert.equal(await page.locator("#referral-code").inputValue(), referral.code);
        const formFrame = { ...agencyFrame, action: "#agency-form .agency-action-slot" };
        const original = await geometry(page, formFrame);
        reject = false;
        const referralSignup = holdNext("register");
        await page.locator("#name").fill("Nombre Cliente");
        await page.locator("#referral-phone").fill("5491101234567");
        await page.locator("#submit").click(); await referralSignup.started;
        assert.deepEqual(calls.at(-1), { agency_id: 17, action: "register", name: "Nombre Cliente",
          present_account: true, ref_code: referral.code, phone: "5491101234567" });
        await page.locator("#agency-creating").waitFor();
        assertGeometry(await geometry(page, formFrame), original, layoutCase + " referral waiting");
        referralSignup.release();
        await page.locator("#agency-created-title").waitFor();
        const credentials = await geometry(page, { ...agencyFrame, action: "#agency-account .agency-action-slot" });
        assertGeometry(credentials, original, layoutCase + " referral credentials");
        assert.ok(credentials.action.y >= 0 && credentials.action.y + credentials.action.height <= viewport.height);
        await assertCompactCopyButton(page.getByRole("button", { name: "Copiar clave" }), layoutCase + " referral password copy");
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        checks++;
      }
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }
    const withoutJs = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
    try {
      await withoutJs.route("**/*", route => route.request().isNavigationRequest()
        ? route.fulfill({ contentType: "text/html", body: pages.get("rey_de_ases") })
        : route.abort());
      const page = await withoutJs.newPage();
      await page.goto("https://gateway.example/17");
      assert.equal(await page.locator(".agency-stage").evaluate(stage => stage.getBoundingClientRect().height), 0);
      const notice = page.locator("noscript p");
      assert.equal(await notice.isVisible(), true);
      assert.equal(await notice.textContent(), "Activá JavaScript para ingresar.");
      checks++;
    } finally { await withoutJs.close(); }
  } finally { await browser.close(); }
}
console.log(`${checks} browser scenarios passed: 4 providers, Chromium/WebKit, mobile/desktop; isolated HTTP only.`);
