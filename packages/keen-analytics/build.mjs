import { build } from "esbuild";
import { copyFileSync, mkdirSync, rmSync } from "node:fs";

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist");
const entries = ["index", "react", "vue", "server", "next"];
for (const format of ["esm", "cjs"]) {
  await build({
    entryPoints: entries.map((e) => `src/${e}.js`),
    outdir: "dist",
    bundle: true,
    format,
    target: "es2018",
    external: ["react"],
    outExtension: { ".js": format === "esm" ? ".js" : ".cjs" },
    // CJS entries each get their own copy of the core; ESM shares one chunk.
    splitting: format === "esm",
    chunkNames: "core-[hash]",
  });
}
for (const e of entries) copyFileSync(`src/${e}.d.ts`, `dist/${e}.d.ts`);
