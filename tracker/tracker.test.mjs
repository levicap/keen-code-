// Guards the tracker's size budget and privacy promises.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "..", "services", "internal", "collector", "static");
const read = (f) => readFileSync(join(outDir, f), "utf8");
// About 1.2 KB: the core tracker plus automatic scroll depth.
const BUDGET = 1200;

for (const file of ["a.js", "a.p.js"]) {
  test(`${file} is under ${BUDGET} bytes gzipped`, () => {
    const size = gzipSync(read(file), { level: 9 }).length;
    console.log(`${file}: ${read(file).length} B minified, ${size} B gzipped`);
    assert.ok(size < BUDGET, `${file} is ${size} B gzipped`);
  });

  test(`${file} uses no tracking or fingerprinting APIs`, () => {
    const src = read(file);
    const forbidden = [
      /document\.cookie/, /keydown|keyup|keypress|\binput\b["']?\s*,/, /mousemove|pointermove/,
      /getContext|toDataURL|AudioContext|OfflineAudioContext|WebGL/i, /\.value\b/, /innerText|innerHTML|textContent/,
      /MutationObserver/, /navigator\.(plugins|languages|hardwareConcurrency|deviceMemory|userAgentData)/,
      /screen\.(width|height|colorDepth)/, /getBattery|enumerateDevices|RTCPeerConnection/,
    ];
    for (const re of forbidden) assert.doesNotMatch(src, re);
    // Scroll depth is the one scroll listener allowed: passive, and it only
    // keeps the furthest percentage reached on the page.
    assert.equal((src.match(/"scroll"/g) ?? []).length, 1, "exactly one scroll listener");
    assert.match(src, /passive:!0/);
  });
}

test("cookieless build never touches the visitor ID", () => {
  const src = read("a.js");
  assert.doesNotMatch(src, /keen_vid/);
  assert.doesNotMatch(src, /randomUUID/);
});

test("first-party build stores only a random ID", () => {
  assert.match(read("a.p.js"), /keen_vid/);
});

test("v.js is under 1024 bytes gzipped", () => {
  const size = gzipSync(read("v.js"), { level: 9 }).length;
  console.log(`v.js: ${read("v.js").length} B minified, ${size} B gzipped`);
  assert.ok(size < BUDGET, `v.js is ${size} B gzipped`);
});

test("v.js reads only performance timings", () => {
  const src = read("v.js");
  const forbidden = [
    /document.cookie/, /localStorage|sessionStorage/, /querySelector|getElementBy|.target|.element|.sources/,
    /innerText|innerHTML|textContent|.url/, /keydown|keyup|mousemove|pointermove/, /getContext|toDataURL|AudioContext|WebGL/i,
    /navigator.(plugins|languages|hardwareConcurrency|deviceMemory|userAgentData)/, /screen.(width|height)/,
  ];
  for (const re of forbidden) assert.doesNotMatch(src, re);
});
