import { test } from "node:test";
import assert from "node:assert/strict";
import { gasBurnMcm, gasToPowerRows, recentMean } from "../src/lib/gas/gas-to-power.ts";

test("gas burn converts electricity at the assumed efficiency", () => {
  // 10.55 GWh of electricity at 50% needs 21.1 GWh of gas = 2 mcm.
  assert.ok(Math.abs(gasBurnMcm(10.55, 0.5) - 2) < 1e-12);
});

test("today is left out and days without data stay missing", () => {
  const rows = gasToPowerRows(
    ["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"],
    "2026-12-02",
    { "2026-11-29": 5.275, "2026-12-01": 0, "2026-12-02": 1 },
  );
  assert.deepEqual(rows.map((r) => r.date), ["2026-11-29", "2026-11-30", "2026-12-01"]);
  assert.equal(rows[1].generationGwh, null);
  assert.equal(rows[1].gasBurnMcm, null);
  assert.equal(rows[2].gasBurnMcm, 0); // a published zero is a real zero
  const m = recentMean(rows, 7);
  assert.equal(m.days, 2);
  assert.ok(Math.abs(m.burnMcm - 0.5) < 1e-12);
  assert.equal(recentMean(rows.slice(1, 2), 7), null);
});
