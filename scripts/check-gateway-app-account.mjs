import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { loadSource, targets } from "./gateway-browser-fixtures.mjs";
import { loadProductPaths } from "./product-worktrees.mjs";

const product = loadProductPaths();
const require = createRequire(product("landing-builder", "frontend/package.json"));
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE_PATH || "playwright");
const origin = "https://fixture.test";
const account = "/api/app-account";
const launch = "/app-launch";
const rooms = {
  rey_de_ases: "/casino/game/fixture", ases_del_norte: "/jugadores/jugar.php",
  ganamos_net: "/slots/mascot/fixture", multi_skin: "/games/play/100/fixture",
};

async function serve(route, response) {
  return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
}

// Headless engines have no OS home screen. Dispatch only the lifecycle signals
// an installed app receives; leave the actual lifecycle handler and requests intact.
async function lifecycle(page, events, { waitForFrame = true } = {}) {
  await page.evaluate(({ sequence, waitForFrame }) => {
    for (const name of sequence) {
      if (name === "hidden" || name === "visible") {
        Object.defineProperty(document, "visibilityState", {configurable:true,value:name});
        document.dispatchEvent(new Event("visibilitychange"));
      } else {
        document.dispatchEvent(new Event(name));
      }
    }
    if (waitForFrame) return new Promise(resolve => requestAnimationFrame(() => resolve()));
  }, { sequence: events, waitForFrame });
}

async function check(browser, engine, target, views, client) {
  const brand = views.gatewayLoginBrands[target.code];
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const issues = [], submissions = [], launches = [];
  let state = "active", offline = false, legacyIcon = false, onLaunchArrived, waitForLaunch;
  const game = rooms[target.code], home = brand.home;
  const doc = '<!doctype html><meta charset="utf-8">';
  const script = '<script charset="utf-8" src="/gateway-client.js"></script>';
  page.setDefaultTimeout(7000);
  page.on("pageerror", error => issues.push(error.message));
  await page.addInitScript(browserName => {
    if (!sessionStorage.getItem("installed")) return;
    if (browserName === "WebKit") Object.defineProperty(navigator, "standalone", {value:true});
    else {
      const original = window.matchMedia.bind(window);
      window.matchMedia = query => query === "(display-mode: standalone)" ? {matches:true} : original(query);
    }
  }, engine);
  await page.context().route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === account && request.method() === "GET") return serve(route, views.appAccountPage(state, home, target.code));
    if (url.pathname === account && request.method() === "POST") {
      const action = new URLSearchParams(request.postData()).get("action");
      submissions.push({ action, origin: (await request.allHeaders()).origin });
      state = action === "leave" ? "paused" : "forgotten";
      if (request.headers().accept === "application/json") return route.fulfill({json:{ok:true}});
      // This fixture serves the resulting page directly for a native form.
      // The real adapter's redirect is covered by its route tests.
      return serve(route, views.appAccountPage(state, home, target.code));
    }
    if (url.pathname === account + "/launch") {
      const body = request.postDataJSON();
      launches.push({ method: request.method(), body });
      if (offline) return route.fulfill({ status: 503, json: { ok: false } });
      if (state === "paused" && !body.ticket) {
        if (onLaunchArrived) { onLaunchArrived(); await waitForLaunch; }
        return route.fulfill({ json: { ticket: "opaque-fixture-ticket" } });
      }
      if (body.ticket && (body.ticket !== "opaque-fixture-ticket" || state !== "paused")) return route.fulfill({status:409});
      const destination = state === "forgotten" ? account : home;
      if (state === "paused") state = "active";
      return route.fulfill({ json: { redirect_url: destination } });
    }
    if (url.pathname === launch) return serve(route, views.appLaunchPage(home, target.code));
    if (url.pathname === "/gateway-client.js") return route.fulfill({contentType:"application/javascript; charset=utf-8",body:client});
    if (url.pathname === "/entry") return route.fulfill({contentType:"text/html; charset=utf-8",body:
      doc + '<script>window.__GATEWAY_ENTRY_SHELL__=true</script><iframe id="gateway-casino" src="' + home + '"></iframe>' + script });
    if (url.pathname === "/other") return route.fulfill({contentType:"text/html",body:'<a href="/app-launch">Abrir</a>'});
    if (target.code === "multi_skin" && url.searchParams.has("unlisted_skin")) return route.fulfill({contentType:"text/html; charset=utf-8",
      body:doc + '<button onclick="this.textContent=\'Salida nativa\'">Cerrar sesión</button><script data-app-account="off" src="/gateway-client.js"></script>'});
    if (url.pathname === home && legacyIcon && state !== "active") return serve(route,
      await views.withLegacyAppLaunch(views.gatewayLoginPage(target.code), home));
    if (url.pathname === home && state === "forgotten") return serve(route, views.gatewayLoginPage(target.code));
    if (url.pathname === home || url.pathname === game) return route.fulfill({contentType:"text/html; charset=utf-8",
      body:doc + '<button onclick="this.textContent=\'Acción del juego\'">Cerrar sesión</button>' + script });
    if (url.pathname.startsWith("/api/")) return route.fulfill({json:{ok:true}});
    return route.fulfill({status:204});
  });

  const goto = path => page.goto(origin + path, {waitUntil:"commit"});
  const at = path => page.waitForURL(origin + path, {waitUntil:"domcontentloaded"});
  try {
    // The lobby lives inside this frame for both the agency and landing shells.
    await goto("/entry");
    await page.frameLocator("#gateway-casino").getByRole("button", {name:"Cerrar sesión"}).click();
    await at(account);
    assert.equal(await page.getByRole("img", {name:brand.name}).count(), 1);
    await page.getByRole("link", {name:"Seguir jugando"}).click();
    await at(home);
    await page.getByRole("button", {name:"Cerrar sesión"}).click();
    await at(account);
    const leave = page.getByRole("button", {name:"Salir del casino"});
    const rect = await leave.boundingBox();
    assert.ok(rect && rect.width > 160 && rect.height >= 44 && rect.x + rect.width <= 391, "mobile leave button");
    await leave.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("heading", {name:"Saliste del casino"}).waitFor();
    assert.deepEqual(submissions, [{action:"leave", origin}]);
    await lifecycle(page, ["hidden", "visible"]);
    assert.equal(launches.length, 0, "backgrounding a regular tab keeps the casino paused");
    await page.reload();
    await page.getByRole("heading", {name:"Saliste del casino"}).waitFor();
    assert.equal(launches.length, 0, "pausing and reloading must not log in");
    await goto(launch);
    await at(home);
    assert.equal(launches.length, 0, "opening an ordinary tab must not restore the app");

    // A physical icon is emulated, but the navigation, redirects, forms and JS run in real engines.
    await page.evaluate(() => sessionStorage.setItem("installed", "1"));
    await goto(launch);
    await at(home);
    assert.deepEqual(launches, [{method:"POST",body:{}}, {method:"POST",body:{ticket:"opaque-fixture-ticket"}}]);
    await goto("/other");
    await page.getByRole("link", {name:"Abrir"}).click();
    await at(home);
    assert.equal(launches.length, 2, "an internal link is not tapping the icon");

    offline = true;
    await goto(launch);
    await page.getByRole("alert").waitFor();
    assert.equal(launches.length, 3);
    await page.reload({waitUntil:"commit"});
    await at(home);
    assert.equal(launches.length, 3, "reload must not initiate another login");
    await goto(launch);
    await page.getByRole("alert").waitFor();
    await goto("/other");
    await page.goBack({waitUntil:"commit"});
    await page.waitForURL(url => url.pathname === home || url.pathname === account);
    assert.equal(launches.length, 4, "history traversal must not initiate another login");
    offline = false;

    await goto(game);
    await page.getByRole("button", {name:"Cerrar sesión"}).click();
    await page.getByRole("button", {name:"Acción del juego"}).waitFor();
    assert.equal(new URL(page.url()).pathname, game, "the in-game control remains the provider's");
    state = "paused";
    await goto(account);
    await page.evaluate(() => {
      localStorage.setItem("gateway:remember:v1", "opaque-existing-backup");
      localStorage.setItem("sample-unrelated-preference", "preserve");
    });
    const oldLobby = await context.newPage();
    await oldLobby.goto(origin + game);
    const other = await page.context().newPage();
    await other.goto(origin + account);
    let releaseLaunch;
    const firstPhase = new Promise(resolve => {onLaunchArrived=resolve});
    waitForLaunch = new Promise(resolve => {releaseLaunch=resolve});
    await page.getByRole("button", {name:"Abrir el casino"}).click();
    await firstPhase;
    await other.getByRole("button", {name:"Olvidar mi cuenta en este dispositivo"}).click();
    // The queued destructive choice waits for both phases of the other tab.
    assert.equal(await other.getByRole("button", {name:"Olvidar mi cuenta en este dispositivo"}).isDisabled(), true);
    assert.equal(submissions.length, 1);
    releaseLaunch();
    await other.getByRole("heading", {name:"Ingresá a tu cuenta"}).waitFor();
    await oldLobby.getByRole("heading", {name:"Ingresá a tu cuenta"}).waitFor();
    assert.deepEqual(await other.evaluate(() => [localStorage.getItem("gateway:remember:v1"),localStorage.getItem("sample-unrelated-preference")]), [null,"preserve"]);
    await oldLobby.close();
    await other.close();
    assert.deepEqual(submissions, [{action:"leave", origin}, {action:"forget", origin}]);
    await goto(launch);
    await at(account);
    assert.equal(state, "forgotten");
    const forgottenLaunchCount = launches.length;
    await lifecycle(page, ["hidden", "visible"]);
    assert.equal(launches.length, forgottenLaunchCount, "an app cannot resume after forgetting");
    await page.getByRole("link", {name:"Ingresar",exact:true}).click();
    await at(home);
    await page.locator("#password").waitFor();
    await page.getByRole("link", {name:"Cuenta guardada en este dispositivo"}).click();
    await at(account);
    await page.addInitScript(() => Object.defineProperty(navigator, "locks", {value:undefined}));
    state = "leave-error";
    await goto(account);
    await page.getByText("El casino no confirmó la salida.", {exact:false}).waitFor();
    await page.getByRole("button", {name:"Salir del casino"}).click();
    await page.getByRole("heading", {name:"Saliste del casino"}).waitFor();
    assert.deepEqual(submissions.at(-1), {action:"leave", origin});
    const pausedLaunchCount = launches.length;
    await lifecycle(page, ["hidden", "freeze", "visible"]);
    assert.equal(launches.length, pausedLaunchCount, "a frozen document must not wake from a stale event");
    // The resumed document navigates away before its next animation frame.
    await lifecycle(page, ["hidden", "visible"], { waitForFrame: false });
    await at(home);
    assert.equal(launches.length, pausedLaunchCount + 2, "foregrounding the installed app reopens the casino");
    legacyIcon = true;
    state = "paused";
    await goto("/other");
    const oldIconLaunchCount = launches.length;
    await goto(home);
    await page.getByRole("button", {name:"Cerrar sesión"}).waitFor();
    assert.equal(launches.length, oldIconLaunchCount + 2, "the old icon restores the saved account");
    state = "forgotten";
    await goto("/other");
    await goto(home);
    await page.locator("#password").waitFor();
    assert.equal(launches.length, oldIconLaunchCount + 3, "a forgotten legacy account stays in the manual form");
    if (target.code === "multi_skin") {
      const login = views.gatewayLoginPage(target.code, { ...brand, logo:"/skins/bet30/logo.webp" });
      assert.doesNotMatch(await login.text(), /Cuenta guardada en este dispositivo/);
      await goto(home + "?unlisted_skin=1");
      await page.getByRole("button", {name:"Cerrar sesión"}).click();
      await page.getByRole("button", {name:"Salida nativa"}).waitFor();
    }
    assert.deepEqual(issues, []);
    console.log(engine + " " + brand.name + " — salida, olvido, reingreso, historial, iframe y juego");
  } catch (error) {
    console.error(engine, brand.name, issues, submissions, launches, await Promise.all(page.frames().map(async f => [f.url(),(await f.locator("body").innerText({timeout:1000}).catch(() => "")).slice(0,600)])));
    throw error;
  } finally {
    await context.close();
  }
}

const fixtures = await Promise.all(targets.map(async target => ({
  target,
  views: await loadSource(product(target.repo), [
    "export * from './src/lib/gateway-app-account-page';",
    "export {gatewayLoginPage,gatewayLoginBrands} from './src/lib/gateway-login-page';",
  ].join("\n")),
  client: await readFile(product(target.repo, "public", "gateway-compat", "gateway-client.js"), "utf8"),
})));
for (const [engine, type] of [["Chromium",chromium],["WebKit",webkit]]) {
  const browser = await type.launch({headless:true});
  try {
    for (const {target,views,client} of fixtures) await check(browser,engine,target,views,client);
  } finally {
    await browser.close();
  }
}
