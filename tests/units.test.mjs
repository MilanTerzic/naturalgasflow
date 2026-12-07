import { test } from "node:test";
import assert from "node:assert/strict";
import { energyPerDayToMwh, normaliseEnergyUnit } from "../src/lib/gas/units.ts";

test("converts explicit daily energy units to MWh/d", () => {
  assert.equal(energyPerDayToMwh(238_000_000, "kWh/d"), 238_000);
  assert.equal(energyPerDayToMwh(238_000, "MWh/d"), 238_000);
  assert.equal(energyPerDayToMwh(238, "GWh/d"), 238_000);
  assert.equal(energyPerDayToMwh(1000, " kWh / day "), 1);
});

test("drops missing and unknown units instead of guessing", () => {
  assert.equal(energyPerDayToMwh(1000, undefined), null);
  assert.equal(energyPerDayToMwh(1000, ""), null);
  // An hourly or volume unit is not a daily energy unit, so it must not be scaled.
  assert.equal(energyPerDayToMwh(1000, "kWh/h"), null);
  assert.equal(energyPerDayToMwh(1000, "kWh"), null);
  assert.equal(energyPerDayToMwh(1000, "kWh/d (25/0)"), null);
  assert.equal(energyPerDayToMwh(1000, "Nm3/d"), null);
  assert.equal(normaliseEnergyUnit("kwhx/d"), null);
});

test("drops missing or non-finite values", () => {
  assert.equal(energyPerDayToMwh(null, "kWh/d"), null);
  assert.equal(energyPerDayToMwh(Number.NaN, "kWh/d"), null);
});

test("implausible point flows are rejected", async () => {
  const { isPlausiblePointMcm } = await import("../src/lib/gas/units.ts");
  assert.equal(isPlausiblePointMcm(22.6), true);
  assert.equal(isPlausiblePointMcm(-30), true);
  assert.equal(isPlausiblePointMcm(353913.56), false);
  assert.equal(isPlausiblePointMcm(Number.NaN), false);
  assert.equal(isPlausiblePointMcm(null), false);
});
