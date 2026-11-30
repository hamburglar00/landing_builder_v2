// Exercise the shipped browser factory against collectors on both sides of a rolling release.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { withTestBrowser } from "../../internal-chat/tests/helpers/browser-session.mjs";

const require = createRequire(new URL("../frontend/package.json", import.meta.url));
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE_PATH || path.join(process.env.APPDATA, "npm/node_modules/playwright"));
const build = await require("esbuild").build({
  absWorkingDir: import.meta.dirname, entryPoints: ["../frontend/lib/landing/entryFunnel.client.ts"],
  bundle: true, platform: "node", format: "esm", target: "es2022", write: false,
});
const module = await import("data:text/javascript;base64," + Buffer.from(build.outputFiles[0].text).toString("base64"));
const factory = module.buildEntryFunnelFactoryScript();
const phases = ["manager_lookup", "provider_configuration", "manager_authentication", "player_create"];
const landing = "f0000000-0000-4000-8000-000000000001";
for (const engine of [chromium, webkit]) await withTestBrowser(engine, async browser => {
  for (const collector of ["updated", "old-api", "old-db"]) {
    const page = await browser.newPage();
    const calls = [];
    try {
      await page.route("**/*", async route => {
        if (new URL(route.request().url()).pathname !== "/api/entry-funnel") {
          return route.fulfill({contentType:"text/html",body:"<main>Fixture</main>"});
        }
        const { events } = route.request().postDataJSON();
        calls.push(events);
        const hasDetail = events.some(e => phases.includes(e.phase));
        if (collector !== "updated" && hasDetail) {
          const api = collector === "old-api";
          return route.fulfill({status:api ? 400 : 422, json:{accepted:false, reason:api ? "invalid_batch" : "collector_rejected"}});
        }
        return route.fulfill({json:{accepted:true, event_ids:events.map(e => e.id)}});
      });
      await page.goto("https://mkt.panelbotadmin.com/fixture");
      await page.evaluate(({factory, phases, landing}) => {
        const api = (0,eval)(factory)({landingId:landing,template:9,targetProvider:"ganamos_net"});
        api.emit("cta_clicked");
        api.timings('t7-account;dur=1000;desc="created", atrio_provider_create;dur=800, ' +
          phases.map((name,i) => 'atrio_' + name + ';dur=' + i).join(", "));
        api.emit("chat_usable");
        api.flush();
      },{factory,phases,landing});
      // Drain using the normal acknowledged path, including details rejected by an older peer.
      await page.waitForFunction(({landing,phases}) => {
        const pending = JSON.parse(sessionStorage.getItem("entry-funnel:v1:" + landing + ":pending"));
        if (!pending) return false;
        if (!pending.events.some(e => phases.includes(e.phase) || e.name === "chat_usable")) return true;
        window.__entryFunnel.flush();
        return false;
      },{landing,phases},{timeout:10000,polling:60});
      const details = calls.filter(batch => batch.some(e => phases.includes(e.phase)));
      assert.equal(details.length, 1, "each detail batch has exactly one attempt");
      assert.deepEqual(details[0].map(e => [e.phase, e.duration_ms]), phases.map((p,i) => [p,i]));
      assert.ok(calls.flat().some(e => e.name === "chat_usable"));
      assert.ok(calls.flat().some(e => e.phase === "provider_create" && e.duration_ms === 800));
      assert.ok(calls.flat().some(e => e.name === "casino_account_ready" && e.account_kind === "new"));
      console.log(engine.name(), collector, "preserved both the cold-account and usable-chat milestones");
    } finally { await page.close(); }
  }
});
