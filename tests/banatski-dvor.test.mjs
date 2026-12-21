import { test } from "node:test";
import assert from "node:assert/strict";
import { bdStock } from "../src/lib/gas/banatski-dvor.ts";

const none = () => null;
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
    none,
  );
  assert.equal(r.withdrawn, 8.5);
  assert.equal(r.stock, 441.5);
  assert.equal(r.from, "2026-11-02");
  assert.equal(r.to, "2026-12-01");
  assert.equal(r.partial, false);
});

test("injections refill up to capacity and a late window is marked partial", () => {
  const r = bdStock([day("2026-11-20", 2), day("2026-11-21", 0, 2.5)], 450, "2026-11-01", none);
  assert.equal(r.stock, 450);
  assert.equal(r.partial, true);
});

test("a reported flat rate replaces inferred withdrawals and projects the days left", () => {
  const known = (d) => (d >= "2026-12-01" ? 3 : null);
  const r = bdStock(
    [
      day("2026-11-30", 4), // full-on day
      day("2026-12-01", 5), // reported rate wins over the inferred 5
      day("2026-12-02", 0, 2, { balance_available: false }), // counted without a balance
      day("2026-12-03", 1),
      day("2026-12-04", 9, 0, { is_forecast: true }), // future: not counted
    ],
    450,
    "2026-11-30",
    known,
  );
  assert.equal(r.withdrawn, 9);
  assert.equal(r.stock, 441);
  assert.equal(r.from, "2026-12-01");
  assert.equal(r.to, "2026-12-03");
  assert.equal(r.reported, true);
  assert.equal(r.rate, 3);
  assert.equal(r.daysLeft, 147);
  assert.equal(r.emptyOn, "2027-04-29");
});

test("without a reported rate, days left use the 7-day average of inferred withdrawals", () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({
    date: `2026-12-${String(i + 1).padStart(2, "0")}`,
    is_forecast: false,
    balance_available: true,
    storage_withdrawal_mcm: i < 3 ? 0 : 2,
    storage_injection_mcm: 0,
  }));
  const bd = bdStock(rows, 450, "2026-11-30", () => null);
  assert.equal(bd.withdrawn, 14);
  assert.equal(bd.rateSource, "avg7");
  assert.equal(bd.rate, 2);
  assert.equal(bd.daysLeft, Math.floor(436 / 2));
});
