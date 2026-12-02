import { readFile, writeFile } from "node:fs/promises";
import { resolve as resolvePath } from "node:path";
import { loadProductPaths } from "./product-worktrees.mjs";

const resolve = loadProductPaths();
const gateways = ["ases-gateway", "ganamos-gateway", "multi-skin-gateway"];
const sharedFile = "upstream-error-diagnostics.ts";
const gatewayTargets = name => gateways.map(product => resolve(product, `src/lib/${name}`));

async function sync(name, targets) {
  const source = await readFile(resolve("landing-autologuin", `src/lib/${name}`));
  for (const target of targets) {
    if (process.argv.includes("--check")) {
      if (!(await readFile(target)).equals(source)) throw new Error(`Registro de errores desactualizado: ${target}`);
    } else {
      await writeFile(target, source);
    }
  }
}

await sync("casino-upstream-logging.ts", gatewayTargets("casino-upstream-logging.ts"));
await sync(sharedFile, [
  ...gatewayTargets(sharedFile),
  resolve("landing-builder", `frontend/lib/${sharedFile}`),
  resolve("landing-prueba-1", `lib/${sharedFile}`),
  resolve("internal-chat", `src/lib/${sharedFile}`),
  resolve("NexoBet", `src/lib/${sharedFile}`),
  resolvePath(resolve("landing-builder"), `../api2/app/helpers/${sharedFile}`),
  resolvePath(resolve("landing-builder"), `../panel3/lib/${sharedFile}`),
]);
console.log("Registro de errores sincronizado en los diez proyectos");
