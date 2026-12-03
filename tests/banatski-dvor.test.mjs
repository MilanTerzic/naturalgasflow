import { test } from "node:test";
import assert from "node:assert/strict";
import { bdStock } from "../src/lib/gas/banatski-dvor.ts";

const day = (date, out, inj = 0, extra = {}) => ({
  date,
  is_forecast: false,
  balance_available: true,
  storage_withdrawal_mcm: out,
  storage_injection_mcm: inj,
  ...extra,
});

test("withdrawals after the full-on day are deducted from capacity", () => {
  const r = bdStock(
    [
      day("2026-11-01", 4), // the full-on day itself is not counted
      day("2026-11-02", 0),
      day("2026-11-30", 3.5),
      day("2026-12-01", 5),
      day("2026-12-02", 1, 0, { balance_available: false }), // no balance: skipped
      day("2026-12-05", 5, 0, { is_forecast: true }), // forecasts are not deducted
    ],
    450,
    "2026-11-01",
  );
  assert.equal(r.withdrawn, 8.5);
  assert.equal(r.stock, 441.5);
  assert.equal(r.from, "2026-11-02");
  assert.equal(r.to, "2026-12-01");
  assert.equal(r.partial, false);
});

test("injections refill up to capacity and a late window is marked partial", () => {
  const r = bdStock([day("2026-11-20", 2), day("2026-11-21", 0, 2.5)], 450, "2026-11-01");
  assert.equal(r.stock, 450);
  assert.equal(r.partial, true);
});
