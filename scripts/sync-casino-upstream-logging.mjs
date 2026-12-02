import { readFile, writeFile } from "node:fs/promises";
import { loadProductPaths } from "./product-worktrees.mjs";

const resolve = loadProductPaths();
const file = "src/lib/casino-upstream-logging.ts";
const source = await readFile(resolve("landing-autologuin", file));
for (const product of ["ases-gateway", "ganamos-gateway", "multi-skin-gateway"]) {
  const target = resolve(product, file);
  if (process.argv.includes("--check")) {
    if (!(await readFile(target)).equals(source)) throw new Error(`Registro de errores desactualizado: ${product}`);
  } else {
    await writeFile(target, source);
  }
}
console.log("Registro de errores sincronizado en los cuatro gateways");
