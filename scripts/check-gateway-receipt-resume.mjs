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
  const makeStorage = () => {
    const storage = new Map();
    return {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    };
  };
  const localStorage = makeStorage(), tabStorage = makeStorage();
  let clock = 100;
  function loadTab(sessionStorage = tabStorage, hidden = false) {
    const document = { hidden, addEventListener: (name, fn) => { document[name] = fn; } };
    const context = createContext({ document, Date: { now: () => clock }, localStorage, sessionStorage });
    runInContext(source.replace("export function", "function"), context);
    const bridge = context.createReceiptBridge({
      chatOrigin,
      frame: { contentWindow: { postMessage: (message, origin) => events.push({ ...message, origin }) } },
      shell: {}, openChat: () => events.push("chat"), source: "gateway", canReceiveShares: () => false,
    });
    return { bridge, document };
  }
  let { bridge, document } = loadTab();
  function restoreTab(storage, hidden) {
    ({ bridge, document } = loadTab(storage, hidden));
  }
  const ready = conversationId => bridge.receive({ type: "atrio.widget.ready", conversationId });
  const intent = (conversationId, pending) => bridge.receive({ type: "atrio.widget.receipt-intent", conversationId, pending });
  const shown = (conversationId, resumeId) => bridge.receive({ type: "atrio.widget.receipt-guide", open: true, conversationId, resumeId });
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
  assert.deepEqual(events, ["chat", { type: "gateway.chat.receipt-resume", source: "gateway", conversationId: first, resumeId: 1, hiddenAt: 100, origin: chatOrigin }]);
  clock += 50;
  departureAndReturn();
  assert.equal(countGuides(), 2, "An attempt ignored while the picker or an upload is active can be offered again");
  assert.equal(events.at(-1).resumeId, 1);
  assert.equal(events.at(-1).hiddenAt, 150);
  await shown(first, 1);
  departureAndReturn();
  assert.equal(countGuides(), 2, "The guide stops being offered once the widget confirms it opened");
  await intent(first, true);
  await shown(first, 1);
  await shown(second, 2);
  departureAndReturn();
  assert.equal(countGuides(), 3, "Older or unrelated acknowledgements do not consume a new copy");
  assert.equal(events.at(-1).resumeId, 2);
  await intent(first, false);
  departureAndReturn();
  assert.equal(countGuides(), 3, "A completed attachment or dismissal clears the guide intent");
  await intent(first, true);
  await ready(second);
  departureAndReturn();
  assert.equal(countGuides(), 3, "The guide is scoped to the conversation that copied");
  await intent(second, true);
  clock += 30 * 60 * 1000 + 1;
  departureAndReturn();
  assert.equal(countGuides(), 3, "An expired intent cannot reopen the guide");

  await intent(second, true);
  restoreTab();
  await ready(second);
  assert.equal(countGuides(), 3, "Reloading straight after copying still needs a departure");
  await intent(second, true);
  visibility(true);
  const awayAt = clock;
  clock += 1000;
  restoreTab(makeStorage());
  await ready(second);
  assert.equal(countGuides(), 3, "Another tab cannot show this tab's guide");
  restoreTab();
  await ready(first);
  assert.equal(countGuides(), 3, "Restoration still requires the same conversation");
  restoreTab();
  await ready(second);
  assert.equal(countGuides(), 4, "A tab restored from the background can show the pending guide");
  assert.equal(events.at(-1).hiddenAt, awayAt);
  const recoveredId = events.at(-1).resumeId;
  await shown(second, recoveredId);
  restoreTab();
  await ready(second);
  assert.equal(countGuides(), 4, "A reload cannot show an acknowledged guide again");
  await intent(second, true);
  visibility(true);
  restoreTab(undefined, true);
  await ready(second);
  assert.equal(countGuides(), 4, "Restoration while still hidden does not show the guide");
  visibility(false);
  assert.equal(countGuides(), 5, "The restored tab offers the guide when it next becomes visible");
}
console.log("Receipt return verified for all four gateways");
