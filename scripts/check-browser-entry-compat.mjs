import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { loadProductPaths } from "./product-worktrees.mjs";
import { loadSource } from "./gateway-browser-fixtures.mjs";

const require = createRequire(new URL("../frontend/package.json", import.meta.url));
const { parse } = require("acorn");
const productPath = loadProductPaths();
const read = (product, ...segments) => readFile(productPath(product, ...segments), "utf8");
const json = async file => JSON.parse(await read("landing-builder", "frontend", "components", "public-landing", file));
const assets = Object.values(await json("template7RuntimeNames.generated.json"));
assets.push(await json("publicLandingRuntimeAsset.generated.json"));

function check(source, label, sourceType = "script") {
  try {
    // Chrome 79 has dynamic import. Optional chaining and nullish coalescing
    // are parsed by Acorn's ES2020 grammar but appeared in Chrome 80.
    const ast = parse(source, { ecmaVersion: 2020, sourceType });
    JSON.stringify(ast, (_key, node) => {
      if (node?.type === "ChainExpression" || (node?.type === "LogicalExpression" && node.operator === "??")) {
        throw new Error(`Unsupported syntax at offset ${node.start}`);
      }
      return node;
    });
  } catch (error) { throw new Error(`${label}: ${error.message}`, { cause: error }); }
}

for (const { name } of assets) {
  check(await read("landing-builder", "frontend", "public", "public-assets", "template-entry", name), name);
  check(await read("landing-prueba-1", "public", "public-assets", "template-entry", name), `Clásica/${name}`);
}
const bootstrap = await read("landing-builder", "frontend", "components", "public-landing", "template7RuntimeAsset.ts");
const earlyForm = /const EARLY_FORM = `([\s\S]*?)`;/.exec(bootstrap)?.[1];
if (!earlyForm) throw new Error("Missing early landing form bootstrap");
check(earlyForm.replace("${ENTRY_FORM_BUSY_SCRIPT}", ""), "Early form bootstrap");

for (const gateway of ["landing-autologuin", "ases-gateway", "ganamos-gateway", "multi-skin-gateway"]) {
  for (const name of ["gateway-client.js", "gateway-browser-transfer.js", "gateway-app-sdk.js"]) {
    check(await read(gateway, "public", "gateway-compat", name), `${gateway}/${name}`);
  }
  check(await read(gateway, "public", "gateway-compat", "gateway-share-client.js"), `${gateway}/gateway-share-client.js`, "module");
  const { renderPreparationPage, renderGatewayEntryShell } = await loadSource(productPath(gateway), [
    'export { renderPreparationPage } from "./src/lib/preparation-page";',
    'export { renderGatewayEntryShell } from "./src/lib/gateway-entry-shell";',
  ].join("\n"));
  const theme = { logo: "/fixture.webp", logoAlt: "Test" };
  const pages = [
    renderPreparationPage("p1.test", theme, "ef.test", { browserTransfer: true, offerExternalBeforeCasino: true }),
    renderPreparationPage("classic-pass", theme, "ef.test", { browserTransfer: true }),
    renderGatewayEntryShell("/home", "#111", "Test"),
  ];
  for (const [i, page] of pages.entries()) {
    const scripts = [...page.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)];
    if (!scripts.length) throw new Error(`Missing inline scripts in ${gateway}, page ${i}`);
    scripts.forEach((script, index) => check(script[1], `${gateway}/page-${i}/inline-${index}`));
  }
}
console.log("Landing, Clásica y los cuatro gateways: sintaxis de entrada comprobada para Chrome 79.");
