// Builds the tracker variants into the collector's embedded static directory.
import { build } from "esbuild";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const outDir = join(here, "..", "services", "internal", "collector", "static");

export const variants = {
  "a.js": { FIRST_PARTY: "false" },
  "a.p.js": { FIRST_PARTY: "true" },
};

mkdirSync(outDir, { recursive: true });
for (const [file, define] of Object.entries(variants)) {
  await build({
    entryPoints: [join(here, "src", "tracker.js")],
    outfile: join(outDir, file),
    bundle: false,
    minify: true,
    target: "es2017",
    define,
    legalComments: "none",
  });
}
// Optional Core Web Vitals script.
await build({
  entryPoints: [join(here, "src", "vitals.js")],
  outfile: join(outDir, "v.js"),
  minify: true,
  target: "es2017",
  legalComments: "none",
});
// Optional heatmaps script.
await build({
  entryPoints: [join(here, "src", "heatmap.js")],
  outfile: join(outDir, "h.js"),
  minify: true,
  target: "es2017",
  legalComments: "none",
});
console.log("built", [...Object.keys(variants), "v.js", "h.js"].join(", "), "→", outDir);
