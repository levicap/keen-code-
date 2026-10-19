/* eslint-disable @typescript-eslint/no-require-imports -- Isolated CommonJS loader compiles the real TSX components for SSR tests. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

// Compile the real TSX components in this isolated test process, using the
// project's TypeScript/React dependencies and @/ alias. No browser or API mocks.
const root = path.resolve(__dirname, "..");
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...args) {
  return resolve.call(this, request.startsWith("@/") ? path.join(root, request.slice(2)) : request, ...args);
};
for (const extension of [".ts", ".tsx"]) {
  Module._extensions[extension] = (module, filename) => {
    const { outputText } = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
      fileName: filename,
    });
    module._compile(outputText, filename);
  };
}
const { AreaChart } = require("../components/area-chart.tsx");
const { TrafficRevenueChart } = require("../components/traffic-revenue-chart.tsx");
const points = (values) => values.map((v, i) => ({ t: 1_767_225_600 + i * 86_400, v }));
const render = (component, props) => renderToStaticMarkup(React.createElement(component, props));

for (const [name, component, props] of [
  ["traffic/revenue area chart", AreaChart, (a, b) => ({ points: a, comparison: b, label: "Visitors", interval: "day", timezone: "UTC" })],
  ["overview chart", TrafficRevenueChart, (a, b) => ({ visitors: a, compare: b, revenue: null, currency: "USD", interval: "day", timezone: "UTC" })],
]) {
  test(`${name} draws both lines and retains the longer comparison tail`, () => {
    const html = render(component, props(points([4, 6]), points([3, 2, 11])));
    assert.match(html, /<path[^>]+stroke="var\(--series-2\)"[^>]+stroke-dasharray=/);
    assert.match(html, /Day 3/);
    assert.match(html, /Outside period/);
    assert.match(html, /Period B date/);
    assert.match(html, />11<\/td>/);
    assert.doesNotMatch(html, /NaN|undefined/);
  });

  test(`${name} preserves hidden gaps and draws isolated comparison markers`, () => {
    const html = render(component, props(points([0, 2, 3, 4]), points([null, 6, null, 9])));
    assert.equal((html.match(/<circle[^>]+stroke="var\(--series-2\)"/g) ?? []).length, 2);
    assert.doesNotMatch(html, /<path[^>]+stroke="var\(--series-2\)"/);
    assert.match(html, /Not enough data/);
  });

  test(`${name} handles empty data without inventing a comparison line`, () => {
    const html = render(component, props([], []));
    assert.match(html, /Period B has no reportable chart data/);
    assert.doesNotMatch(html, /NaN|undefined/);
  });
}
