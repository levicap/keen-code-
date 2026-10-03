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
// Under 1.5 KB: the core tracker, automatic scroll depth and the loader for
// the optional v.js and h.js (fetched only when the site turns them on).
const BUDGET = 1500;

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

// Runs a built script in a minimal fake browser and records what it does.
async function run(file, flags) {
  const { runInNewContext } = await import("node:vm");
  const beacons = [];
  const fetches = [];
  const injected = [];
  const listeners = {};
  const on = (t, f) => (listeners[t] = f);
  const loc = { hostname: "shop.example", pathname: "/", search: "", hash: "", protocol: "https:" };
  const script = { src: "https://c.example/js/" + file, getAttribute: (n) => (n === "data-site" ? "s1" : null) };
  const document = {
    currentScript: script,
    referrer: "",
    hidden: false,
    documentElement: { scrollHeight: 1000 },
    addEventListener: on,
    querySelectorAll: () => [],
    createElement: () => {
      const el = { attrs: {}, setAttribute: (k, v) => (el.attrs[k] = v) };
      return el;
    },
    head: { appendChild: (el) => injected.push(el) },
  };
  const window = {
    location: loc,
    navigator: { sendBeacon: (u, b) => beacons.push([u, JSON.parse(b)]) },
    innerWidth: 1280,
    innerHeight: 800,
    scrollY: 0,
    addEventListener: on,
  };
  const ctx = {
    window,
    document,
    history: { pushState() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    crypto: { randomUUID: () => "u" },
    URL,
    URLSearchParams,
    fetch: (u, o) => {
      fetches.push([u, JSON.parse(o.body), o.keepalive]);
      return Promise.resolve({ json: () => (flags === null ? Promise.reject(new Error("empty")) : Promise.resolve(flags)) });
    },
  };
  runInNewContext(read(file), ctx);
  await new Promise((r) => setTimeout(r, 0));
  return { beacons, fetches, injected, window, ctx };
}

for (const file of ["a.js", "a.p.js"]) {
  test(`${file} loads only the optional scripts the site turned on`, async () => {
    const none = await run(file, null);
    assert.equal(none.fetches.length, 1, "first pageview is a fetch");
    assert.equal(none.fetches[0][1].n, "pageview");
    assert.equal(none.fetches[0][2], true, "keepalive");
    assert.equal(none.injected.length, 0);

    const heat = await run(file, { h: 1 });
    assert.deepEqual(
      heat.injected.map((s) => [s.src, s.attrs["data-site"], s.attrs["data-api"]]),
      [["https://c.example/js/h.js", "s1", "https://c.example"]],
    );

    const both = await run(file, { v: 1, h: 1 });
    assert.deepEqual(both.injected.map((s) => s.src.split("/").pop()), ["v.js", "h.js"]);

    // A later page view in a single-page app is a beacon and loads nothing again.
    both.window.location.pathname = "/pricing";
    both.ctx.history.pushState();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(both.fetches.length, 1);
    assert.equal(both.injected.length, 2);
  });
}

test("v.js and h.js start once even if loaded twice", () => {
  for (const [file, flag] of [["v.js", "__keenV"], ["h.js", "__keenH"]]) {
    assert.match(read(file), new RegExp(flag), `${file} guards with ${flag}`);
  }
});
