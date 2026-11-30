import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { qaUrl, checkJourney } from "./smoke-published-t9.mjs";
const { chromium } = createRequire(new URL("../frontend/package.json", import.meta.url))("playwright");
assert.throws(() => qaUrl("https://mkt.panelbotadmin.com/l/denis"));
assert.throws(() => qaUrl("https://example.com/l/qa-mobile?token=1"));
const target = qaUrl("https://landing.fixture.invalid/l/qa-smoke");
const browser = await chromium.launch();
try {
  for (const mode of ["manual","direct"]) {
    const fixture = { async newContext(options) {
      const ctx = await browser.newContext(options);
      await ctx.route("**/*", async route => {
        const path = new URL(route.request().url()).pathname;
        const chat = '<div id="gateway-chat-shell"><iframe src="/chat"></iframe></div>';
        const body = path === "/chat" ? '<textarea></textarea><button data-entry-copy-account>Copiar CBU</button>'
          : path === "/gateway" ? chat
          : path === "/credentials" ? '<button id="continue" onclick="location.assign(\'/gateway\')">Continuar</button>'
          : `<form action="/${mode === "manual" ? "credentials" : "gateway"}"><input data-template7-name><button>Crear</button></form>`;
        await route.fulfill({ contentType:"text/html",body });
      });
      return ctx;
    }};
    const result = await checkJourney(fixture, target);
    assert.ok(result.copy_ready_ms >= result.submit_ms && result.chat_ms <= result.copy_ready_ms);
    assert.equal(result.credentials_ms !== null,mode === "manual");
  }
  console.log("PASS published T9 smoke browser logic: dedicated URL, manual and direct routes.");
} finally { await browser.close(); }
