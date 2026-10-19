import { test } from "node:test";
import assert from "node:assert/strict";
import { readComparison, readPrimaryRange, writeComparison, writePrimaryRange, writePeriodComparison, validComparisonRange, comparisonLabel, comparisonPreset, alignPeriodPoints, periodBucketLabel, comparisonQuery } from "./comparison.ts";

test("7 and 30 day presets include today with non-overlapping preceding ranges", () => {
  const now = new Date("2026-10-19T12:00:00Z");
  assert.deepEqual(comparisonPreset("7d", "Africa/Tunis", now), {
    primary: { from: "2026-10-13", to: "2026-10-19" }, comparison: { from: "2026-10-06", to: "2026-10-12" },
  });
  assert.deepEqual(comparisonPreset("30d", "Africa/Tunis", now), {
    primary: { from: "2026-09-20", to: "2026-10-19" }, comparison: { from: "2026-08-21", to: "2026-09-19" },
  });
});

test("calendar months handle year boundaries, leap years and the site's date", () => {
  assert.deepEqual(comparisonPreset("month", "UTC", new Date("2026-01-19T12:00:00Z")), {
    primary: { from: "2026-01-01", to: "2026-01-19" }, comparison: { from: "2025-12-01", to: "2025-12-31" },
  });
  assert.deepEqual(comparisonPreset("month", "UTC", new Date("2024-03-01T00:30:00Z")), {
    primary: { from: "2024-03-01", to: "2024-03-01" }, comparison: { from: "2024-02-01", to: "2024-02-29" },
  });
  assert.deepEqual(comparisonPreset("month", "America/Los_Angeles", new Date("2024-03-01T00:30:00Z")), {
    primary: { from: "2024-02-01", to: "2024-02-29" }, comparison: { from: "2024-01-01", to: "2024-01-31" },
  });
  assert.deepEqual(comparisonPreset("yesterday", "Pacific/Kiritimati", new Date("2026-01-01T12:00:00Z")), {
    primary: { from: "2026-01-01", to: "2026-01-01" }, comparison: { from: "2025-12-31", to: "2025-12-31" },
  });
});

test("chart alignment retains both full periods, zeroes, suppressed points and unequal tails", () => {
  const a = [{ t: 1, v: 0 }, { t: 2, v: null }];
  const b = [{ t: 10, v: 5 }, { t: 11, v: 6 }, { t: 12, v: 9 }];
  assert.deepEqual(alignPeriodPoints(a, b), [
    { primary: a[0], comparison: b[0] }, { primary: a[1], comparison: b[1] }, { primary: undefined, comparison: b[2] },
  ]);
  assert.equal(alignPeriodPoints(b, a)[2].comparison, undefined);
  assert.deepEqual(alignPeriodPoints([], []), []);
  assert.equal(alignPeriodPoints([], b).length, 3);
  assert.equal(periodBucketLabel("day", 29), "Day 30");
  assert.equal(periodBucketLabel("hour", 0), "Hour 1");
});

test("comparison chart requests retain filters and use Period B as the primary window", () => {
  const q = comparisonQuery("period=custom&from=2026-10-01&to=2026-10-19&compare=custom&compare_from=2026-09-01&compare_to=2026-09-30&f.source=Google&f.country=FR&f.country=DE", { from: "2026-09-01", to: "2026-09-30" });
  const params = new URLSearchParams(q);
  assert.deepEqual(readPrimaryRange(params), { from: "2026-09-01", to: "2026-09-30" });
  assert.deepEqual(readComparison(params), { mode: "" });
  assert.equal(params.get("f.source"), "Google");
  assert.deepEqual(params.getAll("f.country"), ["FR", "DE"]);
});

test("two independently selected periods round-trip and preserve all filters", () => {
  const params = new URLSearchParams("period=30d&interval=hour&f.country=FR&f.country=DE&f.source=Google&dim=device");
  const primary = { from: "2026-10-01", to: "2026-10-15" };
  const comparison = { from: "2026-08-01", to: "2026-08-31" };
  writePeriodComparison(params, primary, comparison);
  assert.equal(params.get("period"), "custom");
  assert.deepEqual(readPrimaryRange(params), primary);
  assert.deepEqual(readComparison(params), { mode: "custom", range: comparison });
  assert.deepEqual(params.getAll("f.country"), ["FR", "DE"]);
  assert.equal(params.get("f.source"), "Google");
  assert.equal(params.get("dim"), "device");
  assert.equal(params.has("interval"), false);
  const request = new URLSearchParams();
  writePrimaryRange(request, primary);
  writeComparison(request, "custom", comparison);
  assert.deepEqual(readPrimaryRange(request), primary);
  assert.deepEqual(readComparison(request), { mode: "custom", range: comparison });
  writeComparison(params, "");
  assert.deepEqual(readPrimaryRange(params), primary);
  assert.deepEqual(readComparison(params), { mode: "" });
});

test("invalid period A or B never partially replaces an existing comparison", () => {
  const valid = { from: "2026-10-01", to: "2026-10-10" };
  const invalid = { from: "2026-10-15", to: "2026-10-01" };
  for (const [a, b] of [[invalid, valid], [valid, invalid]]) {
    const params = new URLSearchParams("period=today&compare=previous&f.source=");
    const before = params.toString();
    writePeriodComparison(params, a, b);
    assert.equal(params.toString(), before);
  }
  assert.equal(readPrimaryRange(new URLSearchParams("period=custom&from=2026-02-30&to=2026-03-01")), undefined);
});

test("custom comparison round-trips without changing filters or current period", () => {
  const params = new URLSearchParams("period=today&f.country=FR&f.country=DE&f.source=");
  const range = { from: "2026-10-01", to: "2026-10-10" };
  writeComparison(params, "custom", range);
  assert.deepEqual(readComparison(params), { mode: "custom", range });
  assert.deepEqual(params.getAll("f.country"), ["FR", "DE"]);
  assert.equal(params.get("f.source"), "");
  assert.equal(params.get("period"), "today");
  assert.equal(params.get("compare_from"), range.from);
  assert.equal(params.get("compare_to"), range.to);
  writeComparison(params, "");
  assert.equal(params.has("compare"), false);
  assert.equal(params.has("compare_from"), false);
  assert.equal(params.has("compare_to"), false);
  assert.equal(params.get("period"), "today");
  assert.deepEqual(params.getAll("f.country"), ["FR", "DE"]);
});

test("invalid dates never become active comparisons", () => {
  for (const range of [
    { from: "", to: "2026-10-10" }, { from: "2026-10-10", to: "2026-10-01" },
    { from: "2026-02-30", to: "2026-03-01" }, { from: "2024-01-01", to: "2026-01-01" },
  ]) {
    assert.equal(validComparisonRange(range), false);
    const params = new URLSearchParams({ compare: "custom", compare_from: range.from, compare_to: range.to });
    assert.deepEqual(readComparison(params), { mode: "" });
    writeComparison(params, "custom", range);
    assert.equal(params.has("compare"), false);
  }
  assert.equal(validComparisonRange({ from: "2024-02-29", to: "2024-02-29" }), true);
});

test("legacy preset URLs still work and custom labels use the chosen dates", () => {
  const params = new URLSearchParams("compare=custom&compare_from=2026-10-01&compare_to=2026-10-10");
  writeComparison(params, "previous");
  assert.deepEqual(readComparison(params), { mode: "previous" });
  assert.equal(params.has("compare_from"), false);
  assert.equal(comparisonLabel({ mode: "custom", from: "2026-10-01", to: "2026-10-10" }), "2026-10-01 – 2026-10-10");
});
