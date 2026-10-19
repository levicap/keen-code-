/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const ts = require("typescript");
const source = ts.transpileModule(readFileSync(`${__dirname}/nav-fit.ts`, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const compiled = { exports: {} };
new Function("exports", source)(compiled.exports);
const { visibleNavCount } = compiled.exports;

test("keeps the More trigger when no primary sections fit", () => {
  assert.equal(visibleNavCount(80, [90, 80], 75, 2), 0);
  assert.equal(visibleNavCount(0, [90, 80], 75, 2), 0);
});
test("reserves gaps and includes exact fits", () => {
  assert.equal(visibleNavCount(169, [90, 80], 75, 2), 1);
  assert.equal(visibleNavCount(166, [90, 80], 75, 2), 0);
  assert.equal(visibleNavCount(249, [90, 80], 75, 2), 2);
});
test("adapts to translated or zoomed labels without fixed breakpoints", () => {
  assert.equal(visibleNavCount(400, [80, 90, 100], 75, 2), 3);
  assert.equal(visibleNavCount(400, [160, 180, 200], 75, 2), 1);
});
