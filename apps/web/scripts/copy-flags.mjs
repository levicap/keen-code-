// Copies country flag SVGs (flag-icons, MIT) into public/flags, so flags are
// served same-origin and show on every system (Windows has no flag emoji).
// Runs before `dev` and `build`.
import { cpSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const src = join(dirname(require.resolve("flag-icons/package.json")), "flags", "4x3");
const out = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "flags");

mkdirSync(out, { recursive: true });
cpSync(src, out, { recursive: true });
console.log("copied country flags to public/flags");
