import { dirname } from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { loadProductPaths } from "./product-worktrees.mjs";

const productPath = loadProductPaths();

const peers = ["ases-gateway", "ganamos-gateway", "multi-skin-gateway"];
const keyboardOnly = process.argv.includes("--keyboard-only");
const check = process.argv.includes("--check");
const keyboard = "src/lib/gateway-form-keyboard.ts";
async function syncFile(repo, file) {
  const expected = await readFile(productPath("landing-autologuin", file));
  const target = productPath(repo, file);
  if (check) {
    if (!(await readFile(target)).equals(expected)) throw new Error(`Ingreso compartido desactualizado: ${repo}/${file}`);
  } else {
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, expected);
  }
}

for (const repo of peers) {
  await syncFile(repo, keyboard);
  if (keyboardOnly) continue;
  const route = ["src", "app", "api", "agency-entry", "[agency]", "route.ts"];
  const sourceRoute = await readFile(productPath("landing-autologuin", ...route));
  const targetRoute = productPath(repo, ...route);
  if (check) {
    if (!(await readFile(targetRoute)).equals(sourceRoute)) throw new Error("Ruta por gerencia desactualizada: " + repo);
  } else {
    await mkdir(dirname(targetRoute), { recursive: true });
    await writeFile(targetRoute, sourceRoute);
  }
  const loginModules = ["agency-memory.ts", "agency-memory.test.ts", "gateway-chat-backend.ts", "gateway-chat-backend.test.ts", "gateway-auth-view.ts", "gateway-login.ts", "gateway-login-page.ts", "gateway-login.test.ts", "gateway-agency.ts", "gateway-agency-page.ts", "gateway-agency.test.ts", "gateway-agency-routing.test.ts", "gateway-agency-recovery.ts", "gateway-agency-recovery.test.ts", "gateway-agency-browser.ts", "gateway-browser-transfer.ts", "gateway-agency-browser-transfer.test.ts", "browser-transfer-page.ts"];
  const appAccountModules = [
    "gateway-app-account.ts", "gateway-app-account.test.ts", "gateway-app-account-page.ts",
    "gateway-app-account-handlers.ts", "gateway-app-account-handlers.test.ts",
  ];
  const sharedFiles = [
    ...[...loginModules, ...appAccountModules].map(name => `src/lib/${name}`),
    "src/app/app-launch/route.ts",
    "src/app/api/app-account/route.ts",
    "src/app/api/app-account/launch/route.ts",
    "src/lib/preparation-page.ts",
    "scripts/build-gateway-social-previews.mjs",
    "src/lib/preparation-page.test.ts",
    "public/gateway-browser-transfer.js",
    ".github/workflows/gateway-app-session.yml",
  ];
  for (const file of sharedFiles) await syncFile(repo, file);
}
// Always verify the fifth keyboard copy. Only --keyboard-only can write it.
if (keyboardOnly || check) await syncFile("NexoBet", keyboard);
if (!keyboardOnly) console.log("Ingreso compartido sincronizado: 4 gateways");
if (keyboardOnly || check) console.log("Teclado sincronizado en los cuatro gateways y NexoBet");
