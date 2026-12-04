import { createRequire } from "node:module";
import path from "node:path";
const { build } = createRequire(new URL("../../frontend/package.json", import.meta.url))("esbuild");

export async function loadCaptureAtrioView(folder) {
  const bundle = await build({
    entryPoints: [path.join(folder, "lib/tracking/atrioMetaView.server.ts")],
    bundle: true, write: false, platform: "node", format: "esm",
    plugins: [{ name: "isolated-transport", setup(builder) {
      builder.onResolve({ filter: /(?:supabase\/server|next\/server)$/ }, args =>
        ({ path: args.path, namespace: "fixture" }));
      builder.onResolve({ filter: /^@\// }, args => ({ path: path.join(folder, args.path.slice(2) + ".ts") }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path: name }) => ({
        contents: name === "next/server"
          ? "export const after=callback=>globalThis.viewContentFixture.pending.push(callback); export const NextResponse=Response;"
          : "export const getSupabaseServerClient=()=>globalThis.viewContentFixture.db;",
      }));
    } }],
  });
  return (await import("data:text/javascript;base64," +
    Buffer.from(bundle.outputFiles[0].text).toString("base64"))).captureAtrioMetaView;
}
