// Local fixtures only. Exercise the actual rewritten provider document and
// /entry shell, including nested navigation and the Ganamos+ ticket handoff.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { loadGateway, loadSource, targets } from "./gateway-browser-fixtures.mjs";

const require = createRequire(new URL("../frontend/package.json", import.meta.url));
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE_PATH || "playwright");
const games = {
  rey_de_ases: "/casino/game/pragmatic/vs5joker",
  ganamos_net: "/slots/pragmatic/vs5joker",
  multi_skin: "/games/play/102/vs5joker",
  ases_del_norte: "/jugadores/jugar.php",
};

function lobby({ host, provider, code, appId }, game, delayed) {
  const card = '<a id="game" href="' + game + '?ticket=unused">Juego</a>';
  const markup = '<!doctype html><html><head><meta charset="utf-8"></head><body>' +
    // The first copy can itself reach the requested Y, long before the
    // actual card mounts. It must not be mistaken for the final row.
    '<main style="height:460px;overflow:auto"><div style="box-sizing:border-box;padding-top:360px;height:' + (delayed ? 940 : 840) + 'px"><a href="' + game + '">Duplicado</a></div>' +
    (delayed ? '<script>setTimeout(()=>document.querySelector("main").firstChild.after(document.createRange().createContextualFragment(' + JSON.stringify(card) + ')),1000)</script>' : card) +
    '<div style="height:650px"></div></main></body></html>';
  const options = { provider, appId, displayName: provider.displayName, skin: provider, accessToken: "fixture", user: {} };
  return code === "rey_de_ases" ? host.rewrite(markup, { gatewayClient: options }).html : host.rewrite(markup, options);
}

// Use the same mobile document for both SPA returns. A banner higher than
// half of the scroller appears above a single card and then disappears.
async function checkBannerReturn(card, code) {
  const times = await card.evaluate(async link => {
    const list = link.parentElement;
    const banner = list.firstElementChild;
    banner.querySelector("a").remove();
    const elapsed = [];
    for (const change of [300, -300]) {
      window.dispatchEvent(new Event("touchstart"));
      list.scrollTop = banner.offsetHeight - 210;
      const y = link.getBoundingClientRect().top;
      window.addEventListener("click", event => {
        event.preventDefault();
        history.pushState({}, "", link.href);
      }, { capture: true, once: true });
      link.click();
      banner.style.height = banner.offsetHeight + change + "px";
      list.scrollTop = 0;
      const start = await new Promise(resolve => {
        window.addEventListener("popstate", () => resolve(performance.now()), { once: true });
        history.back();
      });
      while (Math.abs(link.getBoundingClientRect().top - y) > 2) {
        if (performance.now() - start > 5200) throw Error("Shifted card was not restored");
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
      elapsed.push(Math.round(performance.now() - start));
    }
    return elapsed;
  });
  console.log(code, "banner +300/-300 px, popstate to restored card (ms)", times);
  assert.ok(times.every(ms => ms < 1000), "A banner shift should not trigger the duplicate wait");
}

// Use the actual list and return handler. These synthetic popstate events
// isolate scroll correction from BFCache and casino navigation time.
async function checkUnanchoredReturn(card, code) {
  const times = await card.evaluate(async link => {
    const list = link.parentElement;
    const banner = list.firstElementChild;
    const footer = list.lastElementChild;
    const results = {};
    for (const variant of ["legacy", "footer", "transient", "repeated"]) {
      window.dispatchEvent(new Event("touchstart"));
      list.scrollTop = banner.offsetHeight - 210;
      const y = link.getBoundingClientRect().top;
      const mark = { lobby: location.pathname, game: link.pathname, y, scroll: list.scrollTop, at: Date.now() };
      if (variant === "repeated") mark.repeated = true;
      else if (variant !== "legacy") mark.remaining = list.scrollHeight - list.scrollTop;
      parent.history.replaceState({ ...parent.history.state, gatewayCatalog: mark }, "");
      const before = banner.offsetHeight;
      const after = footer.offsetHeight;
      banner.style.height = before + 300 + "px";
      if (variant === "footer") footer.style.height = after + 140 + "px";
      list.scrollTop = 0;
      const start = performance.now();
      window.dispatchEvent(new PopStateEvent("popstate"));
      if (variant === "transient" || variant === "repeated") {
        // A promotion can appear to be the only game until the original row
        // returns. The first two height measurements can match by accident.
        await new Promise(resolve => setTimeout(resolve, variant === "transient" ? 150 : 2050));
        if (Math.abs(list.scrollTop - mark.scroll) > 2) throw Error(variant + " promotion took over");
        banner.style.height = before + "px";
      }
      while (Math.abs(link.getBoundingClientRect().top - y) > 2) {
        if (performance.now() - start > 6500) throw Error(variant + " card was not restored");
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
      results[variant] = Math.round(performance.now() - start);
      banner.style.height = before + "px";
      footer.style.height = after + "px";
    }
    window.dispatchEvent(new Event("touchstart"));
    return results;
  });
  console.log(code, "local correction time (ms)", times);
  assert.ok(times.footer < 3200, "A known single link with a changed footer uses the shorter wait");
  assert.ok(times.legacy >= 3200, "An ambiguous legacy mark keeps the duplicate wait");
}

// The previous runtime only recorded remaining for unique links. Its duplicate
// marks have neither remaining nor repeated, including those restored from a tab.
async function checkLegacyDuplicate(card, code) {
  const positions = await card.evaluate(async link => {
    const list = link.parentElement;
    const banner = list.firstElementChild;
    window.dispatchEvent(new Event("touchstart"));
    banner.style.height = "840px";
    list.scrollTop = 630;
    const mark = { lobby: location.pathname, game: link.pathname,
      scroll: list.scrollTop, y: link.getBoundingClientRect().top, at: Date.now() };
    parent.history.replaceState({ ...parent.history.state, gatewayCatalog: mark }, "");
    const promotion = link.cloneNode(true);
    promotion.removeAttribute("id");
    banner.append(promotion);
    link.remove();
    list.scrollTop = 0;
    window.dispatchEvent(new PopStateEvent("popstate"));
    await new Promise(resolve => setTimeout(resolve, 2050));
    const provisional = list.scrollTop;
    // The original row comes back 100px lower while the promotion remains.
    banner.style.height = "940px";
    banner.after(link);
    const start = performance.now();
    while (Math.abs(link.getBoundingClientRect().top - mark.y) > 2 && performance.now() - start < 3000) {
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
    window.dispatchEvent(new Event("touchstart"));
    const final = list.scrollTop;
    promotion.remove();
    return { provisional, final };
  });
  assert.equal(positions.provisional, 630, code + " jumped to a promotion before the original game mounted");
  assert.ok(Math.abs(positions.final - 730) <= 2, code + " did not follow the original after it moved");
}

async function run(browser, fixture, mode) {
  const { host, provider, code } = fixture;
  const page = await browser.newPage({ viewport: { width: 390, height: 740 }, hasTouch: true, userAgent: "Android" });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const native = mode === "native";
  const returnScript = native ? (await loadSource(fixture.root, 'export { GANAMOS_ENTRY_RETURN_HTML } from "./src/lib/ganamos-entry-return"')).GANAMOS_ENTRY_RETURN_HTML : "";
  const shell = host.renderGatewayEntryShell(provider.homePath, provider.backgroundColor, "Test", {
    topLevelSlots: code === "ganamos_net", startCasinoImmediately: true,
  }).replace("</head>", () => returnScript + "</head>");
  const game = native ? "/slots/mascot/fixture" : games[code];
  let homes = 0;
  let clicks = 0;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  // Use a real local 303. Playwright's request interception only sees
  // the initial request in a redirect chain.
  const server = createServer(async (req, res) => {
    const { pathname, searchParams } = new URL(req.url, gateway);
    const html = body => res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(body);
    if (native && pathname === "/entry" && searchParams.get("gateway_return") === "home") {
      return res.writeHead(303, { location: "/home" }).end();
    }
    if (pathname === "/entry") return html(shell);
    if (pathname === provider.homePath) return html(lobby(fixture, game, ++homes > 1));
    if (pathname === game) {
      clicks++;
      await gate;
      return html("<h1>Juego abierto</h1>");
    }
    res.writeHead(204).end();
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const gateway = "http://127.0.0.1:" + server.address().port;
  try {
    await page.route("**/*", route => new URL(route.request().url()).origin === gateway ? route.continue() : route.abort());
    const isDirect = mode === "direct";
    await page.goto(gateway + (isDirect ? provider.homePath : "/entry"));
    const view = isDirect ? page : page.frameLocator("#gateway-casino");
    const card = view.locator("#game");
    await card.waitFor();
    await page.evaluate(() => history.replaceState({ gatewayChatMinimized: true, other: 5 }, ""));
    const canceled = await card.evaluate(async link => {
      const list = link.parentElement;
      list.scrollTop = 610;
      // The site opens a dialog instead of leaving. Its handler runs after
      // the catalog capture listener but before any game handoff.
      window.addEventListener("click", event => event.preventDefault(), { capture: true, once: true });
      link.click();
      const armed = Boolean(parent.history.state.gatewayCatalog);
      window.dispatchEvent(new Event("touchstart"));
      list.scrollTop = 250;
      const saved = parent.history.state;
      const fallback = sessionStorage.getItem("gateway:ganamos-net:catalog-return");
      window.dispatchEvent(new PopStateEvent("popstate"));
      await new Promise(resolve => setTimeout(resolve, 100));
      return { armed, saved, fallback, scroll: list.scrollTop };
    });
    assert.deepEqual(canceled, {
      armed: true, saved: { gatewayChatMinimized: true, other: 5 }, fallback: null, scroll: 250,
    }, "A canceled launch must not move the catalog after the player continues browsing");
    const quiet = await card.evaluate(link => {
      let launches = 0;
      window.parent.addEventListener("gateway:game-launch", () => {
        sessionStorage.setItem("fixture-launches", String(++launches));
      });
      const cancel = event => event.preventDefault();
      window.addEventListener("click", cancel, true);
      link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true }));
      const other = link.cloneNode(true);
      other.removeAttribute("id");
      link.after(other);
      other.target = "_blank";
      other.click();
      other.target = "";
      other.href = "https://unrelated.invalid" + link.pathname;
      other.click();
      other.remove();
      window.removeEventListener("click", cancel, true);
      return launches === 0 && !parent.history.state.gatewayCatalog;
    });
    assert.ok(quiet, "Ignore new tabs, modified clicks and external games");
    const y = await card.evaluate(link => {
      link.parentElement.scrollTop = 610;
      // Simulate a provider resetting its scroll on entry to the game.
      window.addEventListener("pagehide", () => { link.parentElement.scrollTop = 0; });
      return link.getBoundingClientRect().top;
    });
    if (mode === "spa") {
      await card.evaluate(link => {
        link.addEventListener("click", e => {
          e.preventDefault();
          history.pushState({}, "", link.href);
          link.parentElement.scrollTop = 0;
        });
      });
      await card.click();
      assert.equal(await card.evaluate(link => {
        // WebKit exposes the parent's original state only after Back.
        // Check actual restoration below after a gesture inside this game.
        window.dispatchEvent(new Event("touchstart"));
        return location.pathname === link.pathname;
      }), true, "Gesture occurs inside the game, not in the catalog");
    } else {
      // The game request is in flight and the old lobby can still receive
      // touches until the server responds. Back must keep its original row.
      const pending = await card.evaluate(async link => {
        link.click();
        const notice = document.querySelector("#ganamos-plus-return-hint");
        const hint = notice?.role === "status" && notice.textContent.includes("Atrás") && notice.offsetHeight > 0;
        // A second locator would wait for the blocked navigation in Chromium.
        await new Promise(resolve => setTimeout(resolve, 200));
        window.dispatchEvent(new Event("touchstart"));
        return {
          hint,
          game: parent.history.state?.gatewayCatalog?.game,
          fallback: JSON.parse(sessionStorage.getItem("gateway:ganamos-net:catalog-return"))?.game,
        };
      });
      assert.equal(clicks, 1, "The server is holding the game response");
      release();
      assert.equal(pending.game, game, "A slow game navigation must keep its return marker");
      if (native) assert.equal(pending.fallback, game, "Keep the NET fallback until the 303 return");
      if (code === "multi_skin") assert.equal(pending.hint, true, "Visible return guidance before handoff");
    }
    if (mode !== "spa") {
      const target = !isDirect && ["rey_de_ases", "ases_del_norte"].includes(code) ? view : page;
      await target.getByText("Juego abierto").waitFor();
      assert.equal(clicks, 1);
    }
    assert.equal(await page.evaluate(() => sessionStorage.getItem("fixture-launches")), "1");
    if (mode === "spa") await card.evaluate(() => history.back());
    else if (native) {
      await page.evaluate(() => history.back());
      await page.waitForURL(url => ["/entry", "/home"].includes(url.pathname), { waitUntil: "commit" });
    } else await page.goBack({ waitUntil: "commit" });
    const returned = native && new URL(page.url()).pathname === "/home" ? page : view;
    await returned.locator("#game").waitFor();
    const restored = await returned.locator("#game").evaluate((link, top) => new Promise(resolve => {
      let attempts = 0;
      function check() {
        if (Math.abs(link.getBoundingClientRect().top - top) < 2) return resolve(true);
        if (++attempts > 45) return resolve(false);
        setTimeout(check, 60);
      }
      check();
    }), y);
    assert.equal(restored, true, code + " " + mode + " did not restore the same card");
    if (mode === "shell") {
      await checkBannerReturn(returned.locator("#game"), code);
      await checkLegacyDuplicate(returned.locator("#game"), code);
      await checkUnanchoredReturn(returned.locator("#game"), code);
    }
    if (mode === "spa") {
      // Once the player starts to move, delayed cards cannot snap back.
      assert.equal(await card.evaluate(async link => {
        const list = link.parentElement;
        const root = window.parent;
        const mark = { lobby: location.pathname, game: link.pathname, y: 100, scroll: list.scrollTop, at: Date.now() };
        root.history.replaceState({ ...root.history.state, gatewayCatalog: mark }, "");
        window.dispatchEvent(new PopStateEvent("popstate"));
        window.dispatchEvent(new Event("touchstart"));
        list.scrollTop = 50;
        await new Promise(resolve => setTimeout(resolve, 450));
        return list.scrollTop;
      }), 50);
    }
    assert.equal(await returned.locator("#ganamos-plus-return-hint").count(), 0);
    if (native && returned === page) {
      assert.equal(await page.evaluate(() => sessionStorage.getItem("gateway:ganamos-net:catalog-return")), null);
    } else {
      assert.deepEqual(await page.evaluate(() => history.state), { gatewayChatMinimized: true, other: 5 });
    }
    assert.ok(homes <= 2, "At most one lobby request per navigation");
    assert.deepEqual(errors, []);
  } catch (error) {
    console.error({ code, mode, url: page.url(), homes, clicks, errors });
    throw error;
  } finally {
    release();
    await page.close();
    server.close();
  }
}

const fixtures = await Promise.all(targets.map(loadGateway));
for (const [engine, type] of [["Chromium", chromium], ["WebKit", webkit]]) {
  const browser = await type.launch();
  try {
    for (const fixture of fixtures) {
      const { code } = fixture;
      const modes = code === "rey_de_ases" ? ["shell", "spa"] : code === "ganamos_net" ? ["shell", "direct", "native"] : ["shell"];
      for (const mode of modes) {
        await run(browser, fixture, mode);
        console.log(engine, code, mode, "PASS");
      }
    }
  } finally {
    await browser.close();
  }
}
