import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { MULTI_SKIN_CODES } from "../lib/multi-skin-catalog";
import { renderPublicLandingHtml, renderClassicTemplate7InlineHtml } from "../components/public-landing/renderPublicLandingHtml";
import type { PublicLandingConfig } from "../components/public-landing/types";

const compiledModules = new Map<string, string>();
const name = "golden-e2e-bet30";
const published = (template = 7): PublicLandingConfig => ({
  schemaVersion: 1, updatedAt: "2026-10-31", id: "a0000000-0000-4000-8000-000000000001", name, comment: "",
  layout: { template, ctaPosition: "bottom" },
  tracking: { pixelId: "", postUrl: "", landingTag: "TEST", target_provider: "multi_skin", skin_code: "bet30" },
  content: { logoUrl: "https://example.invalid/bet30.webp", title: ["Bet30"], subtitle: [], ctaText: "Continuar" },
});

async function requestConfig(raw: Record<string, unknown>, saved: unknown = null, passwordRollout?: string) {
  let serve!: (request: Request) => Promise<Response>;
  const row = {
    id: published().id, name, user_id: "fixture-owner", workspace_currency: "ARS",
    post_url: "https://example.invalid/functions/v1/conversions?name=fixture",
    config: raw, landing_config: saved,
  };
  const database = {
    from(table: string) { assert.equal(table, "landings"); return this; },
    select() { return this; },
    eq(column: string, value: string) { assert.equal(column, "name"); assert.equal(value, name); return this; },
    async maybeSingle() { return { data: row, error: null }; },
  };
  const modules = new Map<string, object>();
  const load = (url: URL): object => {
    if (modules.has(url.href)) return modules.get(url.href)!;
    let compiled = compiledModules.get(url.href);
    if (!compiled) {
      compiled = ts.transpileModule(readFileSync(url, "utf8"), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      }).outputText;
      compiledModules.set(url.href, compiled);
    }
    const exports = {};
    modules.set(url.href, exports);
    runInNewContext(compiled, {
      exports,
      require: (specifier: string) => {
        if (specifier === "https://esm.sh/@supabase/supabase-js@2") return { createClient: () => database };
        assert.ok(specifier.startsWith("."), "Only local function dependencies are loaded");
        return load(new URL(specifier, url));
      },
      Deno: { env: { get: (key: string) => key === "TEMPLATE9_PLAYER_PASSWORD_ENABLED" ? passwordRollout : "fixture" }, serve: (handler: typeof serve) => { serve = handler; } },
      URL, Request, Response, console: { error() {} },
    });
    return exports;
  };
  load(new URL("../../supabase/functions/builder-config/index.ts", import.meta.url));
  return serve(new Request(`https://example.invalid/functions/v1/builder-config?name=${name}`));
}

function renderBoth(config: PublicLandingConfig) {
  return [
    renderPublicLandingHtml({ slug: name, config }),
    renderClassicTemplate7InlineHtml({ slug: name, config }, ""),
  ];
}

function runtimeConfig(html: string) {
  const source = html.match(/window\.__PUBLIC_LANDING_RUNTIME_CONFIG__=(\{.*?\});/)?.[1];
  assert.ok(source, "The public HTML must contain the actual runtime configuration");
  return JSON.parse(source);
}

test("Atrio keeps Purchase delivery rules out of the public Builder and Classic configuration", async () => {
  const metaMatrix = { purchaseOptions: { pixelId: "12345001", purchase_capi_min_amount: 1234.56 } };
  for (const template of [7, 8, 9]) {
    const base = published(template);
    const saved = { ...base, tracking: { ...base.tracking, pixelId: "12345001", metaMatrix } };
    for (const config of [saved, null]) {
      const response = await requestConfig({ template: "template" + template, metaMatrix }, config);
      assert.equal(response.status, 200);
      const result = await response.json();
      assert.equal(result.tracking.ctaDestination, "atrio");
      assert.doesNotMatch(JSON.stringify(result), /metaMatrix|purchaseOptions|purchase_capi_min_amount/);
    }
  }
});

test("a landing configured as T6 keeps that layout when the published layout is missing", async () => {
  const draft = { template: "template6" };
  const savedWithoutTemplate = { ...published(6), layout: { ctaPosition: "bottom" } };
  for (const saved of [null, savedWithoutTemplate]) {
    const response = await requestConfig(draft, saved);
    assert.equal(response.status, 200);
    const config = await response.json() as PublicLandingConfig;
    assert.equal(config.layout.template, 6);
    for (const engine of ["constructor", "classic"] as const) {
      assert.match(renderPublicLandingHtml({ slug: name, config, engine }), /class="public-landing template6\b/);
    }
  }
});

test("the public Edge Function preserves every saved T7 skin into both renderers", async () => {
  for (const skin of MULTI_SKIN_CODES) {
    const base = { template: "template7", targetProvider: "multi_skin", multiSkinCode: skin };
    const active = { ...base, multiSkinCode: skin === "ganamos_plus" ? "bet30" : "ganamos_plus", templateConfigs: { template7: { multiSkinCode: skin } } };
    for (const saved of [null, published()]) for (const raw of [base, active]) {
      const response = await requestConfig(raw, saved);
      assert.equal(response.status, 200);
      const payload = await response.json() as PublicLandingConfig;
      assert.equal(payload.tracking.skin_code, skin);
      for (const html of renderBoth(payload)) {
        assert.equal(runtimeConfig(html).skinCode, skin);
        assert.equal(runtimeConfig(html).targetProvider, "multi_skin");
      }
    }
  }
});

test("T7 keeps a published skin for missing legacy config and uses the active template draft", async () => {
  const raw = { template: "template7", targetProvider: "multi_skin" };
  assert.equal((await (await requestConfig(raw, published())).json()).tracking.skin_code, "bet30");
  assert.equal((await (await requestConfig(raw)).json()).tracking.skin_code, "ganamos_plus");
  const active = { ...raw, multiSkinCode: "jugamos", templateConfigs: { template7: { multiSkinCode: "bet30" } } };
  assert.equal((await (await requestConfig(active, published())).json()).tracking.skin_code, "bet30");
});

test("Template 10 publishes the selected visual brand with the WhatsApp options", async () => {
  const raw = {
    template: "template10", ctaDestination: "atrio", targetProvider: "multi_skin", multiSkinCode: "bet30",
    interactionsEnabled: true, whatsappPrefillText: "Hola", emailCaptureEnabled: true,
    leadCapture: { enabled: true },
  };
  const stale = published(9);
  stale.tracking.target_provider = "rey_de_ases";
  stale.tracking.skin_code = "jugamos";
  for (const saved of [null, stale]) {
    const response = await requestConfig(raw, saved);
    assert.equal(response.status, 200);
    const payload = await response.json() as PublicLandingConfig;
    assert.equal(payload.layout.template, 10);
    assert.equal(payload.tracking.ctaDestination, "whatsapp");
    assert.equal(payload.tracking.target_provider, "multi_skin");
    assert.equal(payload.tracking.skin_code, "bet30");
    assert.deepEqual(payload.interactions, { enabled: true, whatsappPrefillText: "Hola" });
    assert.equal(payload.leadCapture?.enabled, false);
    assert.equal(payload.emailCapture?.enabled, true);
  }
  const singleBrand = await requestConfig({ ...raw, targetProvider: "ganamos_net" }, stale);
  const singleBrandPayload = await singleBrand.json() as PublicLandingConfig;
  assert.equal(singleBrandPayload.tracking.target_provider, "ganamos_net");
  assert.equal(singleBrandPayload.tracking.skin_code, undefined);
  const invalid = await requestConfig({ ...raw, multiSkinCode: "unknown" }, stale);
  assert.equal(invalid.status, 500);
});

test("an already published Template 10 stays public independently of its owner's editor permission", async () => {
  // The public configuration reader has access to the published landing only in this fixture.
  const response = await requestConfig({ template: "template10", targetProvider: "multi_skin", multiSkinCode: "bet30" }, published(10));
  assert.equal(response.status, 200);
  const payload = await response.json() as PublicLandingConfig;
  assert.equal(payload.layout.template, 10);
  assert.equal(payload.tracking.ctaDestination, "whatsapp");
  assert.equal(payload.tracking.skin_code, "bet30");
});

test("only the canonical theme field can select the private template", async () => {
  for (const layoutTemplate of [10, "10", "10.0", " 10", "1e1", "0xA", [10]]) {
    const saved = { ...published(2), layout: { ctaPosition: "bottom", template: layoutTemplate } };
    const response = await requestConfig({ template: "template2" }, saved);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).layout.template, 2);
  }
  for (const saved of [null, published(10)]) {
    const response = await requestConfig({ template: " template10 " }, saved);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).layout.template, 1);
  }
});

test("both public T8 payload branches keep each card's skin independently of the T7 skin", async () => {
  const template8Cover = {
    cardCount: 3, headerText: "Elegí", footerText: "", cards: [
      { targetProvider: "multi_skin", multiSkinCode: "bet30", text: "Bet30" },
      { targetProvider: "multi_skin", multiSkinCode: "jugamos", text: "Jugamos" },
      { targetProvider: "multi_skin", text: "Ganamos+" },
    ],
  };
  const raw = { template: "template8", targetProvider: "multi_skin", multiSkinCode: "casino_zeus", template8Cover };
  for (const saved of [null, published(8)]) {
    const response = await requestConfig(raw, saved);
    assert.equal(response.status, 200);
    const payload = await response.json() as PublicLandingConfig;
    assert.deepEqual(payload.content?.template8?.cards.map(card => card.multiSkinCode), ["bet30", "jugamos", "ganamos_plus"]);
    for (const html of renderBoth(payload)) {
      for (const skin of ["bet30", "jugamos", "ganamos_plus"]) assert.ok(html.includes(`"multiSkinCode":"${skin}"`));
    }
  }
  const saved = { ...published(8), content: { ...published(8).content, template8: template8Cover } };
  const response = await requestConfig({ template: "template8", targetProvider: "multi_skin" }, saved);
  assert.equal((await response.json()).content.template8.cards[0].multiSkinCode, "bet30");
});

test("every T8 skin survives the Edge Function and both renderers without borrowing the global or adjacent skin", async () => {
  for (const skin of MULTI_SKIN_CODES) {
    const otherSkin = skin === "ganamos_plus" ? "bet30" : "ganamos_plus";
    const template8Cover = { cardCount: 2, cards: [
      { targetProvider: "multi_skin", multiSkinCode: skin, text: skin },
      { targetProvider: "multi_skin", multiSkinCode: otherSkin, text: otherSkin },
    ] };
    const base = { template: "template8", targetProvider: "multi_skin", multiSkinCode: otherSkin, template8Cover };
    const active = { ...base, template8Cover: { cardCount: 1, cards: [{ targetProvider: "multi_skin", multiSkinCode: otherSkin }] }, templateConfigs: { template8: { template8Cover } } };
    for (const saved of [null, published(8)]) for (const raw of [base, active]) {
      const response = await requestConfig(raw, saved);
      assert.equal(response.status, 200);
      const payload = await response.json() as PublicLandingConfig;
      assert.deepEqual(payload.content?.template8?.cards.map(card => card.multiSkinCode), [skin, otherSkin]);
      for (const html of renderBoth(payload)) {
        const cards = runtimeConfig(html).template8Cards;
        assert.deepEqual(cards.map((card: { multiSkinCode: string }) => card.multiSkinCode), [skin, otherSkin]);
        assert.notEqual(cards[0].transitionLogo, cards[1].transitionLogo);
      }
    }
  }
});

test("explicit invalid T7 or T8 skins fail closed instead of routing to Ganamos+", async () => {
  for (const invalid of [null, "", "foreign-domain", "https://bet30e.lat", "__proto__"]) {
    for (const saved of [null, published()]) {
      const response = await requestConfig({ template: "template7", targetProvider: "multi_skin", multiSkinCode: invalid }, saved);
      assert.equal(response.status, 500);
      assert.equal((await response.json()).tracking, undefined);
    }
    for (const saved of [null, published(8)]) {
      const response = await requestConfig({ template: "template8", targetProvider: "multi_skin", template8Cover: {
        cardCount: 1, cards: [{ targetProvider: "multi_skin", multiSkinCode: invalid }],
      } }, saved);
      assert.equal(response.status, 500);
    }
  }
});

test("non Multi Skin providers keep their existing route without requiring a skin", async () => {
  for (const provider of ["rey_de_ases", "ases_del_norte", "ganamos_net"]) {
    const response = await requestConfig({ template: "template7", targetProvider: provider, multiSkinCode: null });
    assert.equal(response.status, 200);
    const payload = await response.json() as PublicLandingConfig;
    assert.equal(payload.tracking.target_provider, provider);
    assert.equal(payload.tracking.skin_code, undefined);
  }
});

test("a saved T9 preference cannot enable the field without the Edge rollout", async () => {
  for (const saved of [null, { ...published(9), template7Capture: { playerPassword: true } }]) {
    for (const rollout of [undefined, "false", "1"]) {
      const response = await requestConfig({ template: "template9", template9PlayerPasswordEnabled: true }, saved, rollout);
      assert.equal(response.status, 200);
      const config = await response.json() as PublicLandingConfig;
      assert.equal(config.template7Capture?.playerPassword, undefined);
      for (const html of renderBoth(config)) assert.doesNotMatch(html, /<input[^>]*data-template9-password/);
    }
  }
});

test("both Edge payload paths expose the password field only for the saved T9 opt-in", async () => {
  for (const saved of [null, published(9)]) {
    for (const template of ["template7", "template9", "template10"]) {
      const response = await requestConfig({ template, template9PlayerPasswordEnabled: true }, saved, "true");
      assert.equal(response.status, 200);
      const payload = await response.json() as PublicLandingConfig;
      assert.equal(Boolean(payload.template7Capture?.playerPassword), template === "template9");
      for (const html of renderBoth(payload)) {
        assert.equal(/data-template9-password type="password"/.test(html), template === "template9");
      }
    }
  }
});

test("both Edge payload paths publish Template 9 with its active platform, skin and Atrio entry", async () => {
  for (const provider of ["rey_de_ases", "ases_del_norte", "ganamos_net", "multi_skin"]) {
    for (const saved of [null, published(7)]) {
      const raw = { template: "template9", targetProvider: provider, multiSkinCode: "jugamos", templateConfigs: { template9: { multiSkinCode: "bet30" } } };
      const response = await requestConfig(raw, saved);
      assert.equal(response.status, 200);
      const payload = await response.json() as PublicLandingConfig;
      assert.equal(payload.layout.template, 9);
      assert.equal(payload.tracking.ctaDestination, "atrio");
      assert.equal(payload.tracking.target_provider, provider);
      if (provider === "multi_skin") assert.equal(payload.tracking.skin_code, "bet30");
      assert.equal(payload.template7Capture?.playerPassword, undefined);
      for (const html of renderBoth(payload)) {
        assert.doesNotMatch(html, /<input\b[^>]*\bdata-template9-password\b/);
        assert.equal(runtimeConfig(html).entryTemplate, 9);
        assert.equal(runtimeConfig(html).template, 7);
        assert.equal(runtimeConfig(html).targetProvider, provider);
        assert.match(html, /class="public-landing template9\b/);
      }
    }
  }
});
