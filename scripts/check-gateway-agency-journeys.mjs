// Chromium exercises the real agency routes, browser, bookmark cookies, session
// confirmation, casino shell and chat widget. A real Builder template also
// enters through the same signed account and cookie helpers used by /start.
// Private services, landing handoff issuance and casino login use fixtures.
// Run with node scripts/check-gateway-agency-journeys.mjs [provider_code] [--facebook].
// Pass --linked-login to isolate password entry on an already linked account.
// PRODUCT_WORKTREES_FILE can select the Ganamos+ Worker source.
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { loadProductPaths } from "./product-worktrees.mjs";
import { compileWidget, fixtureChatPage, loadGateway, loadSource, targets } from "./gateway-browser-fixtures.mjs";

const product = loadProductPaths();
const require = createRequire(product("landing-builder", "frontend/package.json"));
const { chromium, webkit, devices } = require("playwright");
const origin = "https://gateway.fixture.invalid",
  chat = "https://chat.fixture.invalid";
const secret = "scope-fixture-".repeat(5);
const sessionCookie = "fixture_casino_session";
const cookieOptions = { httpOnly: true, secure: true, sameSite: "lax", path: "/" };
const uuid = (n) => "a0000000-0000-4000-8000-" + String(n).padStart(12, "0");
const html = (body) => ({ contentType: "text/html; charset=utf-8", body });
const messageIdForSend = (n) => uuid(12000 + n);
const frontend = product("landing-builder", "frontend");
const landingOrigin = "https://landing.fixture.invalid";
Object.assign(process.env, {
  GANAMOS_NET_GATEWAY_ORIGIN: origin,
  ASES_DEL_NORTE_GATEWAY_ORIGIN: origin,
  REY_GATEWAY_ORIGIN: origin,
  MULTI_SKIN_GATEWAY_ORIGIN: origin,
  GANAMOS_PLUS_GATEWAY_ORIGIN: origin,
  TEMPLATE7_LANDING_ORIGINS: landingOrigin,
});
const landing = await loadSource(
  frontend,
  [
    "export {renderPublicLandingHtml} from './components/public-landing/renderPublicLandingHtml';",
    "export {buildLandingConfig} from './lib/landing/buildLandingConfig';",
    "export {DEFAULT_CONFIG} from './lib/landing/mocks';",
  ].join("\n"),
);
const widget = await compileWidget(product("internal-chat"));
const deferred = () => Promise.withResolvers();

async function statusTypography(label) {
  await label.waitFor({ state: "visible" });
  return label.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      color: style.color,
      family: style.fontFamily,
      size: style.fontSize,
      weight: style.fontWeight,
      lineHeight: style.lineHeight,
      letterSpacing: style.letterSpacing,
    };
  });
}

async function serveNext(route, response, context, body) {
  // Feed every cookie into the actual browser cookie jar, preserving its
  // scope. Playwright's fulfill headers map cannot express repeated names.
  const headers = Object.fromEntries(response.headers);
  delete headers["set-cookie"];
  delete headers["x-middleware-set-cookie"];
  const values = response.headers.getSetCookie();
  const { ResponseCookies } = require("next/dist/compiled/@edge-runtime/cookies");
  for (const value of values) {
    const header = new Headers({ "set-cookie": value });
    const cookie = new ResponseCookies(header).getAll()[0];
    if (!cookie) continue;
    await context.addCookies([
      {
        name: cookie.name,
        value: cookie.value,
        domain: new URL(route.request().url()).hostname,
        path: cookie.path || "/",
        httpOnly: !!cookie.httpOnly,
        secure: !!cookie.secure,
        sameSite: "Lax",
        ...(cookie.maxAge === 0
          ? { expires: 1 }
          : cookie.expires
            ? { expires: Math.floor(cookie.expires.getTime() / 1000) }
            : {}),
      },
    ]);
  }
  return route.fulfill({ status: response.status, headers, body: body ?? await response.text() });
}

async function run(browser, target, template, mobile = devices["Pixel 7"]) {
  const { host, root, provider } = target;
  const { NextRequest, NextResponse } = createRequire(path.join(root, "package.json"))("next/server");
  const facebook = process.argv.includes("--facebook");
  const iphone = browser.browserType().name() === "webkit";
  const userAgent = mobile.userAgent + (facebook ? iphone ? " [FBAN/FBIOS;FBAV/550.0]" : " [FBAN/FB4A;FBAV/500.0]" : "");
  const context = await browser.newContext({ ...mobile, userAgent, serviceWorkers: "block" });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const accountNumber = String(123450000 + target.platform).padStart(22, "0");
  const promotesGame = target.code === "ganamos_net";
  const fixtureGame = promotesGame ? "/slots/demo/fixture" : "/games/play/fixture";
  let spins = 0;
  const cardCreatedAt = new Date().toISOString();
  const sentMessageByAgency = new Map();
  const uploadedReceipts = new Map(), confirmedReceipts = [];
  function walletMessage(agency) {
    const wallet = {
      id: "pbadmin:" + agency, source: "pbadmin_global", revision: 1,
      accountNumber, holderName: "Titular de prueba", alias: "",
    };
    return {
      id: uuid(9901 + agency), sender: "asesor", type: "texto", content: "Datos para transferir",
      created_at: cardCreatedAt, read_at: null,
      metadata: { source: "gateway_entry_wallet", walletId: wallet.id, wallet },
    };
  }
  const traces = [];
  const errors = [],
    calls = [],
    confirmed = [],
    chats = [],
    sent = [];
  const accounts = new Map(),
    sessions = new Map();
  const config = landing.buildLandingConfig({
    id: uuid(31),
    name: "cruce",
    comment: "",
    pixelId: "",
    postUrl: "",
    landingTag: "TEST",
    config: {
      ...landing.DEFAULT_CONFIG,
      template,
      ctaDestination: "atrio",
      targetProvider: target.code,
      multiSkinCode: "ganamos_plus",
      gatewayEntry: { mode: "credentials", seconds: 15 },
    },
  });
  const form = landing.renderPublicLandingHtml({ slug: "cruce", config });
  const otherLanding = landing.renderPublicLandingHtml({
    slug: "segunda",
    config: { ...config, id: uuid(32), name: "segunda" },
  });
  const identityFor = (agency, device) => ({
    target_provider: target.code,
    device_id: device,
    advisor_id: uuid(100 + agency),
    advisor_slug: "asesor-" + agency,
    player_id: uuid(200 + agency),
    player_provider_account_id: uuid(300 + agency),
    username: "cliente" + agency,
    promo_code: null,
  });
  const waitPolicy = { enabled: true, seconds: 15, continueButtonEnabled: true };
  const returnPolicy = { enabled: false, seconds: 4, continueButtonEnabled: false };
  let landingIssued = false,
    landingCreations = 0,
    landingReturning = false;
  let landingAdvisorAvailable = true;
  let unavailableLookup;
  let login = deferred(),
    recovery = deferred(),
    holdConfirmation = false,
    authCount = 0,
    retryLogin = false;
  const recoveryId = (identity) => ({
    targetProvider: target.code,
    advisorSlug: identity.advisor_slug,
    playerId: identity.player_id,
    playerProviderAccountId: identity.player_provider_account_id,
    username: identity.username,
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), chat + "/api/gateway/agencies");
    assert.equal(init.headers.Authorization, "Bearer " + secret);
    const body = JSON.parse(init.body);
    assert.equal(body.target_provider, target.code);
    assert.equal(body.origin, origin);
    if (target.code === "multi_skin") assert.equal(body.skin_code, "ganamos_plus");
    calls.push({ agency: body.agency_id, action: body.action });
    if (body.agency_id === 313) return Response.json({ error: "destination_unavailable" }, { status: 404 });
    if (body.action === "attempt" && body.username) {
      assert.equal(init.headers["x-gateway-linked-login"], "1");
      assert.equal(body.password, undefined);
      const identity = accounts.get(body.agency_id);
      assert.equal(identity?.username, body.username);
      return Response.json({ linked_login: true, identity });
    }
    if (body.action === "destination" || body.action === "attempt") return Response.json({ available: true });
    const agency = body.agency_id,
      existing = accounts.get(agency);
    if (body.action === "register") {
      const identity = existing ?? identityFor(agency, body.device_id);
      accounts.set(agency, identity);
      return Response.json({ newlyCreated: !existing, identity, password: "clave" + agency });
    }
    assert.equal(body.action, "resume");
    const active =
      !!existing && ["username", "advisor_slug", "player_id", "player_provider_account_id"].every((k) => existing[k] === body[k]);
    return Response.json({ active });
  };
  const handlers = host.createGatewayAgencyHandlers({
    provider: target.code,
    config: () => ({
      gatewayPublicOrigin: origin,
      internalChatEmbedUrl: chat + "/embed",
      internalChatGatewaySecret: secret,
      sessionEncryptionKey: secret,
      defaultSkinCode: target.code === "multi_skin" ? "ganamos_plus" : undefined,
    }),
    authenticate: async (username, password) => {
      assert.equal(password, "clave" + username.replace("cliente", ""));
      authCount++;
      await login.promise;
      if (retryLogin) {
        retryLogin = false;
        throw Error("temporary provider failure");
      }
      return { username };
    },
    establish: async (request, identity, password, auth) => {
      assert.equal(auth.username, identity.username);
      const token = randomUUID();
      sessions.set(token, identity);
      const response = NextResponse.json({ redirect_url: "/entry?gateway_chat=open" });
      response.cookies.set(sessionCookie, token, cookieOptions);
      return { response, token };
    },
    recover: (req, saved, exactToken) =>
      host.recoverAgencySession(
        req,
        saved,
        {
          cookie: sessionCookie,
          secrets: [secret],
          resolve: (token) => sessions.get(token) ?? null,
          identity: recoveryId,
          redirectUrl: "/entry?gateway_chat=open",
          write: (response, session, token) => response.cookies.set(sessionCookie, token, cookieOptions),
        },
        exactToken,
      ),
  });
  page.on("pageerror", (e) => errors.push(e.message));
  let lastResponse, lastProof;
  const returningDestination = deferred();
  const returningPreparation = deferred();
  await context.route("**/*", async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      p = url.pathname;
    traces.push(url.pathname);
    try {
      if (url.origin === landingOrigin) {
        if (request.isNavigationRequest()) return route.fulfill(html(p === "/l/segunda" ? otherLanding : form));
        if (p.startsWith("/public-assets/template-entry/"))
          return route.fulfill({ contentType: "text/javascript", body: await readFile(path.join(frontend, "public", p)) });
        if (p === "/api/template7/destination") {
          const { landing_id, landing_slug } = request.postDataJSON();
          if (landing_slug === "segunda") {
            assert.equal(landing_id, uuid(32));
            return route.fulfill({
              json: { atrioClientId: uuid(2), atrioId: uuid(132), atrioSlug: "asesor-32", preparationReady: false },
            });
          }
          if (landingIssued) await returningDestination.promise;
          if (!landingAdvisorAvailable) {
            if (unavailableLookup) await unavailableLookup.promise;
            return route.fulfill({ json: { entryUnavailable: true } });
          }
          return route.fulfill({
            json: {
              atrioClientId: uuid(2),
              atrioId: uuid(131),
              atrioSlug: "asesor-31",
              preparationReady: landingIssued,
              ...(landingIssued ? { existingName: "Prueba landing", promoCode: "FIXTURE" } : {}),
            },
          });
        }
        if (p === "/api/template7/warm") return route.fulfill({ json: { gateway_origin: origin } });
        if (p === "/api/template7/prepare" || p === "/api/template7/start")
          return route.fulfill({ json: { handoff_url: origin + "/prepare?t=p1.cross" } });
        if (p.startsWith("/api/")) return route.fulfill({ json: { ok: true } });
      }
      if (url.origin === origin) {
        const headers = new Headers(await request.allHeaders());
        // WebKit does not expose the injected cookie header on every fulfilled request.
        if (!headers.has("cookie")) {
          const cookies = await context.cookies(url.href);
          if (cookies.length) headers.set("cookie", cookies.map(cookie => cookie.name + "=" + cookie.value).join("; "));
        }
        const req = new NextRequest(url, {
          method: request.method(),
          headers,
          ...(request.method() === "POST" ? { body: request.postData() } : {}),
        });
        if (p === "/resume") {
          const response = await host.resumeLanding(req);
          assert.equal(response.status, 303);
          const back = new URL(response.headers.get("location"));
          assert.equal(back.origin, landingOrigin);
          return route.fulfill(html("<script>location.replace(" + JSON.stringify(back.href) + ")</script>"));
        }
        if (p === "/prepare")
          return route.fulfill(html(host.renderPreparationPage("p1.cross", host.gatewayPreparationTheme(target.code), "", { browserTransfer: facebook })));
        if (p === "/api/preparations/complete") {
          landingReturning = landingIssued;
          if (landingReturning) await returningPreparation.promise;
          if (!landingIssued) {
            accounts.set(31, identityFor(31, uuid(31)));
            landingIssued = true;
            landingCreations++;
          }
          const identity = accounts.get(31);
          const entry = host.issueEntryIdentity(identity.username, "h1.cross", "c1.cross", secret, origin);
          return route.fulfill({
            json: {
              username: identity.username,
              ...(landingReturning ? { returning_account: true } : { account_created: true, password: "clave31" }),
              entry_wait: landingReturning ? returnPolicy : waitPolicy,
              continuation_token: "c1.cross",
              entry_token: entry,
              handoff_url: origin + "/start?t=h1.cross",
              target_provider: target.code,
            },
          });
        }
        if (p === "/start") {
          // Exactly the account-scoping functions called by all four real
          // /start adapters, after the fixture casino has established a session.
          const identity = accounts.get(31),
            token = randomUUID();
          sessions.set(token, identity);
          const response = NextResponse.json({
            username: identity.username,
            ...(landingReturning ? { returning_account: true } : { password: "clave31" }),
            entry_wait: landingReturning ? returnPolicy : waitPolicy,
            redirect_url: "/entry?gateway_chat=open",
          });
          response.cookies.set(sessionCookie, token, cookieOptions);
          host.rememberAgency(response, req, secret, 31, identity.player_provider_account_id, "atrio", token, sessionCookie);
          return await serveNext(
            route,
            await host.withGatewayEntryIdentity(req, async () => response, sessionCookie, [secret]),
            context,
          );
        }
        if (/^\/(17|23|31|313)$/.test(p)) {
          // This part exercises saved agency accounts. The native 318 CTA is
          // separately exercised with the Facebook UA in the handoff suite.
          headers.set("user-agent", mobile.userAgent);
          return await serveNext(route, await handlers.GET(new NextRequest(url, { headers })), context);
        }
        if (/^\/api\/agency-entry\/(17|23|31)$/.test(p)) {
          const response = await handlers.POST(req);
          const body = await response.text();
          const data = JSON.parse(body);
          lastResponse = {
            action: request.postDataJSON().action,
            status: response.status,
            fields: Object.keys(data),
            error: data.error,
          };
          return await serveNext(route, response, context, body);
        }
        const token = req.cookies.get(sessionCookie)?.value;
        if (p === "/api/session/browser-transfer") {
          const proof = host.confirmEntrySession(request.postDataJSON().entry_confirmation, token || "", [secret], origin);
          assert.equal(proof?.username, "cliente31");
          return route.fulfill({ json: { url: origin + "/browser-transfer#a." + "T".repeat(43), expiresAt: Date.now() + 30000 } });
        }
        if (p === "/api/session/recover") {
          const body = request.postDataJSON();
          if (!body?.entry_confirmation) return route.fulfill({ json: { active: !!token } });
          if (holdConfirmation) await recovery.promise;
          const proof = host.confirmEntrySession(body.entry_confirmation, token || "", [secret], origin);
          assert.ok(proof);
          assert.equal(proof.username, sessions.get(token).username);
          lastProof = token;
          confirmed.push(proof.username);
          return route.fulfill({ json: { active: true, entry_confirmed: true, entry_id: proof.entryId } });
        }
        if (p === "/entry") {
          assert.ok(token && token === lastProof, "must confirm the cookie for this exact session before redirecting");
          const identity = sessions.get(token);
          const embed = host.createChatEmbedUrl({
            appId: target.appId,
            advisorSlug: identity.advisor_slug,
            playerId: identity.player_id,
            playerProviderAccountId: identity.player_provider_account_id,
            targetProvider: target.code,
            parentOrigin: origin,
            baseUrl: chat + "/embed",
            secret,
            initialAction: "wallet",
          });
          return route.fulfill(html(target.casinoHtml(embed)));
        }
        if (p === provider.homePath) return route.fulfill(html(`<!doctype html><title>Casino de prueba</title>
          <a href="${fixtureGame}">Abrir slot de prueba</a>
          <button id="open-overlay">Abrir juego incrustado</button>
          <div id="slot-overlay" style="display:none;position:fixed;inset:0;z-index:10">
            <iframe title="Juego incrustado" allowfullscreen style="width:100%;height:100%;border:0"></iframe>
          </div>
          <script>
            const slotOverlay = document.querySelector('#slot-overlay');
            document.querySelector('#open-overlay').onclick = () => { slotOverlay.style.display = 'block'; };
          </script>`));
        if (p === fixtureGame) {
          assert.equal(sessions.get(token)?.username, "cliente31");
          return route.fulfill(html(`<!doctype html><title>Slot de prueba</title>
            <h1>Tablero de prueba</h1><label for="bet">Apuesta</label><input id="bet" value="10" readonly>
            <button id="raise">Aumentar apuesta</button><button id="spin">Girar</button>
            <output id="result"></output><a href="${provider.homePath}">Volver al inicio</a>
            <script>
              const bet = document.querySelector('#bet');
              document.querySelector('#raise').onclick = () => { bet.value = String(Number(bet.value) + 10); };
              document.querySelector('#spin').onclick = async () => {
                const response = await fetch('/fixture/spin', {
                  method: 'POST', headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({ bet: Number(bet.value) })
                });
                if (response.ok) document.querySelector('#result').textContent = 'Giro confirmado';
              };
            </script>`));
        }
        if (p === "/fixture/spin") {
          assert.equal(request.method(), "POST");
          assert.equal(sessions.get(token)?.username, "cliente31");
          assert.deepEqual(request.postDataJSON(), { bet: 20 });
          spins++;
          return route.fulfill({ json: { ok: true } });
        }
        if (/^\/(?:gateway-compat\/)?gateway-(?:client\.js|app-sdk\.js|client\.css|browser-transfer\.js|pwa-guide\.js)$/.test(p)) {
          const asset = await readFile(path.join(root, "public", p), "utf8");
          return route.fulfill({
            contentType: p.endsWith(".css") ? "text/css" : "text/javascript",
            body: p.endsWith("/gateway-browser-transfer.js") ? asset.replaceAll("location.assign(", "void(") : asset,
          });
        }
        if (p.startsWith("/api/")) return route.fulfill({ json: { active: false, messages: [] } });
      }
      if (url.origin === chat) {
        if (p.startsWith("/storage/v1/object/chat-attachments/")) {
          assert.equal(request.method(), "POST");
          const bytes = request.postDataBuffer();
          assert.ok(bytes?.length);
          const mime = request.headers()["content-type"];
          assert.ok(["image/png", "application/pdf"].includes(mime));
          uploadedReceipts.set(p.split("/").at(-1), { mime, size: bytes.length });
          return route.fulfill({ json: { Key: p } });
        }
        if (p.startsWith("/storage/v1/object/public/chat-attachments/")) return route.fulfill({ status: 204 });
        if (p.startsWith("/embed/")) {
          const [version, data, signature] = url.searchParams.get("token").split(".");
          assert.equal(
            signature,
            createHmac("sha256", secret)
              .update(version + "." + data)
              .digest("base64url"),
          );
          const claims = JSON.parse(Buffer.from(data, "base64url"));
          const [agency, identity] = [...accounts].find(([, account]) => account.player_id === claims.playerId);
          assert.equal(claims.appId, target.appId);
          assert.equal(claims.parentOrigin, origin);
          assert.equal(claims.targetProvider, target.code);
          assert.equal(claims.playerProviderAccountId, identity.player_provider_account_id);
          assert.equal(p, "/embed/" + identity.advisor_slug);
          assert.equal(claims.advisorSlug, identity.advisor_slug);
          chats.push(identity.username);
          const session = {
            advisor_id: identity.advisor_id,
            advisor_name: identity.advisor_slug,
            advisor_status: "disponible",
            advisor_avatar_url: null,
            player_id: identity.player_id,
            conversation_id: identity.player_provider_account_id,
            player_display_name: identity.username,
            player_platform: "desktop",
            app_installed_status: "unknown",
            quick_starters: [],
            whatsapp_url: null,
            telegram_url: null,
          };
          const props = {
            advisorSlug: identity.advisor_slug,
            deviceId: identity.device_id,
            embedded: true,
            embeddedParentOrigin: origin,
            embeddedGatewaySource: target.appId.replaceAll("_", "-"),
            embeddedHasActiveWallet: true,
            conversationSessionToken: "local-" + identity.username,
            widgetTemplate: "atrio",
            initialMessages: [walletMessage(agency)],
            session,
            quickStarters: [],
          };
          return route.fulfill(
            html(
              '<meta charset="utf-8"><style>' +
                widget.css +
                '</style><div id="root"></div><script>window.fixtureProps=' +
                JSON.stringify(props) +
                '</script><script src="/fixture-widget.js"></script>',
            ),
          );
        }
        if (p === "/fixture-widget.js") return route.fulfill({ contentType: "text/javascript", body: widget.js });
        if (p === "/api/gateway/chat") {
          const body = request.method() === "POST" ? request.postDataJSON() : {};
          const entry = [...accounts].find(([, account]) => request.headers().authorization === "Bearer local-" + account.username);
          if (!entry) return route.fulfill({ status: 401 });
          const [agency, identity] = entry;
          const card = walletMessage(agency);
          if (body.action === "wallet_copy_details") {
            if (body.messageId !== card.id) return route.fulfill({ status: 404 });
            return route.fulfill({ json: { messageId: card.id, wallet: card.metadata.wallet } });
          }
          if (body.action === "message") {
            const username = identity.username;
            assert.equal(body.content, "Hola " + username);
            sent.push(username);
            const message = {
              id: messageIdForSend(sent.length),
              sender: "cliente",
              content: body.content,
              type: "texto",
              created_at: new Date().toISOString(),
              read_at: null,
              metadata: {},
            };
            sentMessageByAgency.set(agency, message);
            return route.fulfill({ json: { message } });
          }
          if (body.action === "attachment") {
            assert.equal(agency, 31);
            const stored = uploadedReceipts.get(new URL(body.url).pathname.split("/").at(-1));
            assert.deepEqual(stored, { mime: body.mime, size: body.size });
            assert.equal(body.fromReceiptButton, true);
            assert.ok(!confirmedReceipts.some(receipt => receipt.uploadId === body.uploadId));
            const id = messageIdForSend(100 + confirmedReceipts.length);
            const message = {
              id, sender: "cliente", type: body.attachmentType, content: body.url,
              created_at: cardCreatedAt, read_at: null,
              metadata: { file_name: body.name, mime_type: body.mime, size: body.size },
            };
            confirmedReceipts.push({ agency, message, uploadId: body.uploadId });
            return route.fulfill({ json: { message } });
          }
          if (body.action === "sync_messages") {
            const latest = sentMessageByAgency.get(agency);
            const attachments = confirmedReceipts.filter(receipt => receipt.agency === agency).map(receipt => receipt.message);
            return route.fulfill({ json: fixtureChatPage([card, ...(latest ? [latest] : []), ...attachments], body.known) });
          }
          return route.fulfill({
            json: { messages: [], walletReady: false, walletRequestCompleted: false, entryDiagnostics: [] },
          });
        }
        if (p.startsWith("/api/")) return route.fulfill({ json: { ok: true, profile: {} } });
      }
      return route.fulfill({ status: 204 });
    } catch (error) {
      errors.push(url.pathname + ": " + (error.stack || error.message));
      return route.abort();
    }
  });
  async function send(agency) {
    const frame = page.frameLocator("#gateway-chat-shell iframe"),
      composer = frame.getByPlaceholder("Escribi un mensaje...");
    const clipboard = await composer.evaluate(() => ({
      write: document.featurePolicy?.allowsFeature("clipboard-write"),
      read: document.featurePolicy?.allowsFeature("clipboard-read"),
    }));
    if (clipboard.write !== undefined) {
      assert.deepEqual(clipboard, { write: true, read: false }, "Atrio can copy the CBU in the embedded chat");
    }
    const messageId = messageIdForSend(sent.length + 1);
    await composer.fill("Hola cliente" + agency);
    await composer.press("Enter");
    await frame.locator('[data-chat-message-id="' + messageId + '"]').waitFor();
    if (sent.length === 1) {
      const shell = page.locator("#gateway-chat-shell");
      const size = await shell.boundingBox();
      await frame.getByRole("button", { name: "Mi perfil", exact: true }).click();
      const profile = frame.getByRole("dialog", { name: "Mi perfil", exact: true });
      await profile.waitFor();
      assert.deepEqual(await shell.boundingBox(), size, "Profile must not resize the chat iframe");
      assert.equal(await frame.locator(".client-profile-layer").evaluate(el => getComputedStyle(el).backdropFilter), "blur(7px)");
      assert.ok(await frame.locator('[data-chat-message-id="' + messageId + '"]').isVisible(), "Conversation stays behind the modal");
      await profile.getByRole("button", { name: "Cerrar", exact: true }).click();
      await profile.waitFor({ state: "detached" });
      // Headless shell cannot display a permission prompt. This grant does
      // not override the cross-origin iframe's Permissions Policy.
      if (browser.browserType().name() === "chromium") await context.grantPermissions(["clipboard-write"]);
      await frame.getByRole("button", { name: "Copiar CBU", exact: true }).click();
      await frame.getByRole("button", { name: "CBU copiado", exact: true }).waitFor();
      // Headless shell uses its own in-memory clipboard. Paste into a separate
      // document using a user gesture; the chat never needs clipboard-read.
      if (browser.browserType().name() === "chromium") {
        const transfer = await context.newPage();
        try {
          await transfer.setContent('<label>CBU para la transferencia<input></label>');
          const destination = transfer.getByLabel("CBU para la transferencia");
          await destination.press("ControlOrMeta+v");
          assert.equal(await destination.inputValue(), accountNumber);
        } finally {
          await transfer.close();
        }
      }
    }
  }
  async function continueLanding() {
    await page.locator("#continue").click();
    if (facebook) await page.locator("dialog.gateway-browser-guide").getByRole("button", { name: "Continuar acá", exact: true }).click();
  }
  try {
    if (process.argv.includes("--linked-login")) {
      const existing = identityFor(17, uuid(887));
      accounts.set(17, existing);
      await page.goto(origin + "/17");
      await page.locator("#username").fill(existing.username);
      await page.locator("#password").fill("clave17");
      login.resolve();
      const before = calls.length;
      const confirmation = page.waitForResponse(r => new URL(r.url()).pathname === "/api/session/recover");
      await page.locator("#submit").click();
      await confirmation;
      if (await page.locator("#agency-continue").isVisible()) await page.locator("#agency-continue").click();
      await page.waitForURL("**/entry?gateway_chat=open");
      await page.frameLocator("#gateway-chat-shell iframe").getByPlaceholder("Escribi un mensaje...").waitFor();
      assert.deepEqual(calls.slice(before), [{ agency: 17, action: "attempt" }]);
      assert.equal(authCount, 1);
      assert.equal(sessions.size, 1);
      assert.deepEqual(sessions.get(lastProof), existing);
      assert.deepEqual(errors, []);
      console.log(browser.browserType().name(), target.code, "linked login PASS");
      return;
    }
    for (const agency of [17, 23]) {
      login = deferred();
      await page.goto(origin + "/" + agency);
      await page.locator("#toggle").click();
      assert.equal(await page.locator("#error").innerText(), "");
      await page.locator("#name").fill("Prueba " + agency);
      await page.locator("#submit").evaluate((el) => {
        el.click();
        el.click();
      });
      const next = page.locator("#agency-continue");
      await next.waitFor();
      assert.equal(await page.locator("#agency-account-username").innerText(), "cliente" + agency);
      assert.equal(await page.locator("#agency-account-password").innerText(), "clave" + agency);
      assert.equal(await next.textContent(), "Continuar a mi cuenta");
      assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes("clave")), false);
      if (agency === 17) {
        retryLogin = true;
        // A newly created account ignores accidental second taps for 400 ms.
        // Simulate a deliberate press after that guard and hold the login below.
        await page.waitForTimeout(425);
        await next.evaluate((el) => {
          el.click();
          el.click();
        });
        assert.equal(await next.innerText(), "Ingresando a tu cuenta…");
        assert.equal(await next.getAttribute("aria-busy"), "true");
        assert.equal(await page.getByRole("progressbar").count(), 0);
        assert.equal(new URL(page.url()).pathname, "/17");
        login.resolve();
        await page.locator("#agency-account-login").waitFor();
        assert.equal(await next.isEnabled(), true);
        assert.equal(await next.textContent(), "Continuar a mi cuenta");
        await next.click();
      } else {
        const done = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/session/recover");
        login.resolve();
        await done;
        await page.waitForTimeout(425); // Same double-tap guard on a fast confirmation.
        assert.equal(new URL(page.url()).pathname, "/23");
        await next.click();
      }
      await send(agency);
    }
    // The most recently active account is 23. Both saved destinations
    // must continue to resolve independently on repeated visits.
    for (const agency of [17, 23]) {
      recovery = deferred();
      holdConfirmation = true;
      await page.goto(origin + "/" + agency);
      const next = page.locator("#agency-continue");
      await next.waitFor();
      assert.equal(await page.locator("#agency-account-title").innerText(), "¡Hola de nuevo, cliente" + agency + "!");
      assert.equal(await page.locator("#agency-account-password").isVisible(), false);
      assert.equal(await next.textContent(), "Acceder a mi cuenta");
      if (agency === 17) {
        await next.click();
        assert.equal(await next.innerText(), "Ingresando a tu cuenta…");
        assert.equal(await next.getAttribute("aria-busy"), "true");
        assert.equal(await page.getByRole("progressbar").count(), 0);
        assert.equal(new URL(page.url()).pathname, "/17");
        recovery.resolve();
      } else {
        const done = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/session/recover");
        recovery.resolve();
        await done;
        await next.click();
      }
      holdConfirmation = false;
      await send(agency);
    }
    const order = ["cliente17", "cliente23", "cliente17", "cliente23"];
    assert.deepEqual(chats, order);
    assert.deepEqual(sent, order);
    assert.deepEqual(confirmed, ["cliente17", "cliente23", "cliente23", "cliente17", "cliente23", "cliente23"]);
    assert.equal(authCount, 3);
    assert.equal(calls.filter((x) => x.action === "register").length, 2);
    assert.equal(accounts.size, 2);
    assert.deepEqual(errors, []);
    // Start a third account from a real template. Then use the agency's
    // independently scoped cookies in the same browser, switch to a different
    // account and reopen the original template with its existing binding.
    await page.goto(landingOrigin + "/l/cruce", { waitUntil: "commit" });
    await page.locator("[data-template7-name]").fill("Prueba landing");
    await page.locator("[data-public-landing-cta]").click();
    await page.locator("#continue").waitFor();
    assert.equal(await page.locator("#username").innerText(), "cliente31");
    assert.equal(await page.locator("#password").innerText(), "clave31");
    await continueLanding();
    await send(31);
    const receiptFrame = page.frameLocator("#gateway-chat-shell iframe");
    const receiptInput = receiptFrame.getByLabel("Elegir comprobante de transferencia");
    const receipts = [
      { name: "comprobante.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aKXcAAAAASUVORK5CYII=", "base64") },
      { name: "comprobante.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n") },
    ];
    for (const receipt of receipts) {
      const confirmed = page.waitForResponse(response => new URL(response.url()).pathname === "/api/gateway/chat" &&
        response.request().method() === "POST" && response.request().postDataJSON()?.action === "attachment");
      await receiptInput.setInputFiles(receipt);
      const response = await confirmed;
      assert.equal(response.status(), 200);
      const { message } = await response.json();
      await receiptFrame.locator('[data-chat-message-id="' + message.id + '"]').waitFor();
    }
    assert.equal(uploadedReceipts.size, 2);
    assert.equal(confirmedReceipts.length, 2);
    const casino = page.frameLocator("#gateway-casino");
    // Minimizing chat can legitimately offer installation while the player is choosing a game.
    const closeSelector = '[role="dialog"][data-pwa-guide="install"] button.ig-btn[data-action="close"]';
    await page.addLocatorHandler(page.locator(closeSelector), () => page.evaluate(selector => {
      // Entering a game can dismiss the guide between the actionability check and this callback.
      document.querySelector(selector)?.click();
    }, closeSelector));
    await page.locator("#gateway-chat-backdrop").click({ position: { x: 5, y: 5 } });
    const bubble = page.locator("#gateway-chat-button");
    await bubble.waitFor({ state: "visible" });
    await casino.getByRole("button", { name: "Abrir juego incrustado" }).click();
    await bubble.waitFor({ state: "hidden" });
    // A failed launch may fade out its player without removing the iframe or changing the lobby URL.
    await casino.locator("#slot-overlay").evaluate((overlay) => {
      overlay.style.opacity = "0";
      overlay.style.pointerEvents = "none";
    });
    await bubble.waitFor({ state: "visible" });
    await casino.getByRole("link", { name: "Abrir slot de prueba" }).click();
    const game = promotesGame ? page : casino;
    await game.getByRole("heading", { name: "Tablero de prueba" }).waitFor();
    if (promotesGame) assert.equal(new URL(page.url()).pathname, fixtureGame);
    await bubble.waitFor({ state: "hidden" });
    assert.equal(await page.locator("#gateway-chat-shell").isVisible(), false);
    const bet = game.getByLabel("Apuesta", { exact: true });
    assert.equal(await bet.inputValue(), "10");
    await game.getByRole("button", { name: "Aumentar apuesta" }).click();
    assert.equal(await bet.inputValue(), "20");
    assert.equal(spins, 0);
    await game.getByRole("button", { name: "Girar" }).click();
    await game.getByText("Giro confirmado").waitFor();
    assert.equal(spins, 1);
    if (promotesGame) {
      const beforeBack = chats.length;
      await page.goBack();
      await bubble.click();
      await page.frameLocator("#gateway-chat-shell iframe").getByPlaceholder("Escribi un mensaje...").waitFor();
      const restored = chats.splice(beforeBack);
      assert.ok(restored.every(username => username === "cliente31"));
    } else {
      await casino.getByRole("link", { name: "Volver al inicio" }).click();
      await bubble.waitFor({ state: "visible" });
    }
    for (const agency of [31, 17]) {
      await page.goto(origin + "/" + agency);
      await page.locator("#agency-continue").waitFor();
      assert.equal(await page.locator("#agency-account-title").innerText(), "¡Hola de nuevo, cliente" + agency + "!");
      await page.locator("#agency-continue").click();
      await send(agency);
    }
    // A paused agency link must not disturb the account and chat saved by the landing.
    const paused = await page.goto(origin + "/313");
    assert.equal(paused.status(), 404);
    assert.equal(await page.locator("#username").isVisible(), false);
    // A different landing on the same host can have the same casino and device
    // but no existing account. Its visitor must be able to fill in their name.
    const otherDestination = page.waitForResponse((response) =>
      new URL(response.url()).pathname === "/api/template7/destination"
      && response.request().postDataJSON()?.landing_slug === "segunda",
    );
    await page.goto(landingOrigin + "/l/segunda");
    await otherDestination;
    const otherName = page.locator("[data-template7-name]");
    await otherName.fill("Prueba segunda landing");
    assert.equal(await otherName.isVisible(), true);
    assert.equal(await page.locator("[data-public-landing-cta]").isEnabled(), true);
    assert.equal(await page.getByText(/¡Hola de nuevo/).isVisible(), false);
    assert.equal(new URL(page.url()).pathname, "/l/segunda");
    assert.equal(landingCreations, 1);
    await page.goto(landingOrigin + "/l/cruce", { waitUntil: "commit" });
    // Hold the real return in the same browser after an earlier confirmed signup.
    const returningScreen = page.locator("#gateway-entry-transition");
    const verificationText = "Verificando tu cuenta…";
    const landingStyle = await statusTypography(returningScreen.getByText(verificationText, { exact: true }));
    assert.equal(await returningScreen.locator("[data-entry-progress]").isVisible(), false);
    assert.equal(await page.locator("[data-template7-name]").isVisible(), false);
    returningDestination.resolve();
    const gatewayStyle = await statusTypography(page.locator("#entry-stage").filter({ hasText: verificationText }));
    assert.deepEqual(gatewayStyle, landingStyle, target.code + ": verification style across domains");
    assert.equal(gatewayStyle.color, "rgb(255, 255, 255)");
    returningPreparation.resolve();
    await page.locator("#continue").waitFor();
    assert.equal(await page.locator("#account-title").innerText(), "¡Hola de nuevo, cliente31!");
    await continueLanding();
    await send(31);
    assert.deepEqual(chats.slice(-4), ["cliente31", "cliente31", "cliente17", "cliente31"]);
    assert.deepEqual(sent, chats);
    // If this device's own advisor disappears, never fall through to a new
    // signup, the casino's last session, or another advisor.
    landingAdvisorAvailable = false;
    const beforeUnavailable = traces.length;
    await page.goto(landingOrigin + "/l/cruce");
    await page.getByText(/Tu acceso está temporalmente fuera de servicio/i).first().waitFor();
    assert.equal(await page.locator("[data-template7-name]").isVisible(), false);
    assert.equal(await page.locator("[data-public-landing-cta]").isVisible(), false);
    assert.equal(new URL(page.url()).origin, landingOrigin);
    assert.ok(!traces.slice(beforeUnavailable).some((p) => ["/api/template7/start", "/api/template7/prepare"].includes(p)));
    // A legacy browser can still have its binding with no recent presentation
    // hint. Even submitting before the lookup finishes must respect the result.
    unavailableLookup = deferred();
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator("[data-template7-name]").fill("Prueba landing");
    await page.locator("[data-public-landing-cta]").click();
    unavailableLookup.resolve();
    await page.getByText(/Tu acceso está temporalmente fuera de servicio/i).first().waitFor();
    assert.equal(await page.locator("[data-public-landing-cta]").isVisible(), false);
    assert.ok(!traces.slice(beforeUnavailable).some((p) => ["/api/template7/start", "/api/template7/prepare"].includes(p)));
    assert.equal(landingCreations, 1);
    assert.equal(calls.filter((x) => x.action === "register").length, 2);
    assert.deepEqual(errors, []);
    console.log(
      browser.browserType().name() + " " + target.code + " " + template +
        " PASS: same account and chat, CBU, PNG and PDF, playable fixture slot, early/late CTA, retry",
    );
  } catch (error) {
    console.error(error.message, JSON.stringify({ url: page.url(), traces: traces.slice(-50), errors }));
    throw new Error(
      JSON.stringify({ provider: target.code, url: page.url(), lastResponse, errors, calls, confirmed, chats, sent }),
      { cause: error },
    );
  } finally {
    unavailableLookup?.resolve();
    returningDestination.resolve();
    returningPreparation.resolve();
    login.resolve();
    recovery.resolve();
    globalThis.fetch = originalFetch;
    await context.close();
  }
}

for (const [engine, mobile] of [[chromium, devices["Pixel 7"]], [webkit, devices["iPhone 13"]]]) {
  const browser = await engine.launch({ headless: true });
  try {
    const selection = process.argv.slice(2).find(arg => !arg.startsWith("-"));
    const selected = targets.filter(target => !selection || target.code === selection);
    assert.ok(selected.length, "Unknown gateway provider");
    for (const spec of selected) {
      const gateway = await loadGateway(spec);
      await run(browser, gateway, "template9", mobile);
      if (!process.argv.includes("--linked-login") && spec.code === "ganamos_net" && engine === chromium) await run(browser, gateway, "template7", mobile);
    }
  } finally {
    await browser.close();
  }
}
