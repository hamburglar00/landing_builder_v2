import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createContext, runInContext } from "node:vm";
import { loadProductPaths } from "./product-worktrees.mjs";

const products = loadProductPaths();
const gateways = ["landing-autologuin", "ases-gateway", "ganamos-gateway", "multi-skin-gateway"];
const first = "11111111-1111-4111-8111-111111111111";
const second = "22222222-2222-4222-8222-222222222222";
const chatOrigin = "https://chat.example";

for (const gateway of gateways) {
  const source = await readFile(products(gateway, "public", "gateway-share-client.js"), "utf8");
  const events = [];
  const storage = new Map();
  const document = { hidden: false, addEventListener: (name, fn) => { document[name] = fn; } };
  let clock = 100;
  const context = createContext({
    document, Date: { now: () => clock },
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    },
  });
  runInContext(source.replace("export function", "function"), context);
  const bridge = context.createReceiptBridge({
    chatOrigin,
    frame: { contentWindow: { postMessage: (message, origin) => events.push({ ...message, origin }) } },
    shell: {}, openChat: () => events.push("chat"), source: "gateway", canReceiveShares: () => false,
  });
  const ready = conversationId => bridge.receive({ type: "atrio.widget.ready", conversationId });
  const intent = (conversationId, pending) => bridge.receive({ type: "atrio.widget.receipt-intent", conversationId, pending });
  function visibility(hidden) {
    document.hidden = hidden;
    document.visibilitychange();
  }
  function departureAndReturn() {
    visibility(true);
    visibility(false);
  }
  const countGuides = () => events.filter(event => event.type === "gateway.chat.receipt-resume").length;

  await ready(first);
  departureAndReturn();
  assert.deepEqual(events, []);
  await intent(first, true);
  visibility(false);
  assert.deepEqual(events, [], "Copy itself keeps the chat unobstructed");
  departureAndReturn();
  assert.deepEqual(events, ["chat", { type: "gateway.chat.receipt-resume", source: "gateway", conversationId: first, origin: chatOrigin }]);
  departureAndReturn();
  assert.equal(countGuides(), 1, "The automatic guide is offered just once per copy");
  await intent(first, true);
  await intent(first, false);
  departureAndReturn();
  assert.equal(countGuides(), 1, "A completed attachment or dismissal clears the guide intent");
  await intent(first, true);
  await ready(second);
  departureAndReturn();
  assert.equal(countGuides(), 1, "The guide is scoped to the conversation that copied");
  await intent(second, true);
  clock += 30 * 60 * 1000 + 1;
  departureAndReturn();
  assert.equal(countGuides(), 1, "An expired intent cannot reopen the guide");
}
console.log("Receipt return verified for all four gateways");
