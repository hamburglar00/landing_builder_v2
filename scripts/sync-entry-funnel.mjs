import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { loadProductPaths } from "./product-worktrees.mjs";
const productPath = loadProductPaths();
const root = productPath("landing-builder");
for (const relative of ["lib/landing/entryFunnel.ts", "lib/landing/entryFunnel.server.ts", "lib/landing/entryFunnel.client.ts", "lib/landing/entryFunnel.bootstrap.ts", "app/api/entry-funnel/route.ts"]) {
  const source = await readFile(path.join(root, "frontend", relative), "utf8");
  const target = productPath("landing-prueba-1", relative);
  if (process.argv.includes("--check")) {
    if (await readFile(target, "utf8") !== source) throw new Error("Entry funnel classic out of sync: " + relative);
  } else { await mkdir(path.dirname(target), { recursive: true }); await writeFile(target, source); }
}
console.log("Entry funnel collector is synchronized for constructor/classic.");
const gatewayRoot = productPath("landing-autologuin");
const browser = (await readFile(path.join(root, "frontend/lib/landing/entryFunnel.client.ts"), "utf8"))
  .replace('from "./entryFunnel"', 'from "./entry-funnel-contract"');
const contract = await readFile(path.join(root, "frontend/lib/landing/entryFunnel.ts"), "utf8");
const gateway = await readFile(path.join(gatewayRoot, "src/lib/entry-funnel-client.ts"), "utf8");
const builderGatewayTarget = path.join(root, "frontend/lib/entry-funnel-client.ts");
const builderGateway = gateway;
// Preparation embeds the collector in HTML, so its syntax must target the browser
// independently of the Node or Worker compiler that renders the document.
const { build } = createRequire(new URL("../frontend/package.json", import.meta.url))("esbuild");
const compiled = await build({
  stdin: { contents: 'export { installEntryFunnel } from "./entryFunnel.client"', resolveDir: path.join(root, "frontend/lib/landing") },
  bundle: true, write: false, platform: "browser", target: "chrome79", format: "iife",
  globalName: "collector", minify: true, legalComments: "none",
});
const factory = JSON.stringify("(function(){" + compiled.outputFiles[0].text.trim() + "return collector.installEntryFunnel})()") + "\n";
const dirs = ["landing-autologuin", "ases-gateway", "ganamos-gateway", "multi-skin-gateway"].map(repo => productPath(repo, "src/lib"));
for (const dir of [path.join(root, "frontend/lib"), ...dirs]) {
  const target = path.join(dir, "entry-funnel-factory.browser.json");
  if (process.argv.includes("--check")) {
    if ((await readFile(target, "utf8")).trimEnd() !== factory.trimEnd()) throw Error("Gateway browser factory out of sync: " + target);
  } else await writeFile(target, factory);
}
if (process.argv.includes("--check")) {
  if (await readFile(builderGatewayTarget, "utf8") !== builderGateway) throw new Error("Builder entry funnel gateway bridge out of sync");
} else await writeFile(builderGatewayTarget, builderGateway);
for (const repo of ["landing-autologuin", "ases-gateway", "ganamos-gateway", "multi-skin-gateway"]) {
  for (const [name, source] of [["entry-funnel-browser.ts", browser], ["entry-funnel-contract.ts", contract], ["entry-funnel-client.ts", gateway]]) {
    const target = productPath(repo, "src/lib", name);
    if (process.argv.includes("--check")) {
      if (await readFile(target, "utf8") !== source) throw new Error("Gateway entry funnel out of sync: " + repo + "/" + name);
    } else await writeFile(target, source);
  }
}
console.log("Entry funnel browser helpers are synchronized for all four gateways.");
