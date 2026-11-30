import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { performance } from "node:perf_hooks";
import { randomBytes } from "node:crypto";

const require = createRequire(new URL("../frontend/package.json", import.meta.url));

export function qaUrl(input) {
  const url = new URL(input);
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash ||
      !/^\/(?:l\/)?qa-[a-z0-9-]+\/?$/.test(url.pathname)) {
    throw new Error("Se necesita la URL HTTPS de una landing dedicada con slug qa-.");
  }
  return url;
}

export async function checkJourney(browser, target) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  const t0 = performance.now();
  const elapsed = () => Math.round(performance.now() - t0);
  try {
    await page.goto(target.href, { waitUntil: "domcontentloaded", timeout: 45000 });
    const actual = new URL(page.url());
    if (actual.origin !== target.origin || actual.pathname.replace(/\/$/, "") !== target.pathname.replace(/\/$/, "")) {
      throw new Error("La URL de prueba redirigió fuera de la landing QA.");
    }
    const field = page.locator("[data-template7-name]");
    await field.waitFor({ state: "visible" });
    const form = elapsed();
    await field.fill("Qa" + randomBytes(4).toString("hex").replace(/\d/g, "k"));
    await field.press("Enter");
    const submitted = elapsed();
    const frame = page.frameLocator("#gateway-chat-shell iframe");
    const composer = frame.getByRole("textbox").last();
    const copy = frame.locator("button[data-entry-copy-account], button[aria-label='Copiar CBU']").or(frame.getByRole("button", { name: /copiar (?:cbu|cvu)/i })).first();
    const next = page.locator("#continue");
    // Direct and automatic access can reach the chat without a credentials button.
    const first = await Promise.any([
      next.waitFor({ state: "visible" }).then(() => "continue"),
      composer.waitFor({ state: "visible" }).then(() => "chat"),
    ]);
    let credentials = null;
    if (first === "continue" && await next.isVisible()) {
      credentials = elapsed();
      await next.click().catch(async error => { if (!(await composer.isVisible())) throw error; });
    }
    await composer.waitFor({ state: "visible" });
    // A real edit validates interactivity. The text is removed before leaving the browser.
    await composer.fill("qa");
    await composer.fill("");
    const chat = elapsed();
    await copy.waitFor({ state: "visible" });
    await copy.click({ trial: true });
    return { form_ms: form, submit_ms: submitted, credentials_ms: credentials, chat_ms: chat, copy_ready_ms: elapsed() };
  } finally { await context.close(); }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const target = qaUrl(process.argv[2] || "");
  const { chromium } = require("playwright");
  const browser = await chromium.launch();
  try { console.log(JSON.stringify(await checkJourney(browser, target))); }
  finally { await browser.close(); }
}
