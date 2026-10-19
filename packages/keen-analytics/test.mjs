import { test } from "node:test";
import assert from "node:assert/strict";
import * as core from "./dist/index.js";
import { createRequire } from "node:module";
const cjs = createRequire(import.meta.url)("./dist/index.cjs");

test("no-ops without a browser (SSR)", async () => {
  for (const m of [core, cjs]) {
    assert.equal(await m.init({ site: "x", host: "https://c.example" }), undefined);
    assert.equal(m.track("Signup"), undefined);
    assert.equal(await m.ref(), null);
  }
});

test("injects the script and queues events until it loads", async () => {
  const added = [];
  const store = {};
  globalThis.window = {};
  globalThis.localStorage = { setItem: (k, v) => (store[k] = v), removeItem: (k) => delete store[k] };
  globalThis.document = {
    head: { appendChild: (el) => added.push(el) },
    createElement: () => ({ attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } }),
  };
  const p = core.init({ site: "abc", host: "https://c.example.com/", vitals: true });
  assert.equal(core.init({ site: "abc", host: "https://c.example.com" }), p, "second init reuses the first");
  assert.equal(added[0].src, "https://c.example.com/js/a.js");
  assert.equal(added[0].attrs["data-site"], "abc");
  assert.equal(added.length, 1, "deprecated vitals option must not inject a second script; collector settings control it");
  core.track("Signup", { plan: "pro" });
  assert.deepEqual(window.keen.q, [["Signup", { plan: "pro" }]]);
  window.keen = { track() {}, ref: async () => "tok" };
  added[0].onload();
  assert.equal(await core.ref(), "tok");
  core.ignoreThisBrowser();
  assert.equal(store.keen_ignore, "1");
});
