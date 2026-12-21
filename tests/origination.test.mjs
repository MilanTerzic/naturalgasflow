import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ORIGINATION_ROUTES,
  capacityKey,
  computeOrigination,
  nextPeriods,
  reserveEurPerMwh,
} from "../src/lib/gas/origination.ts";

test("reserve price → €/MWh: RBP's own figure, else spread over the period and converted", () => {
  // Gastrans 0.68 EUR/kWh/h/month in January: RBP gives 0.914 €/MWh.
  assert.equal(
    reserveEurPerMwh({
      native: 0.68,
      unit: "kWh/h/month",
      currency: "EUR",
      days: 31,
      rbpEurMwh: 0.914,
    }).eurPerMwh,
    0.914,
  );
  const own = reserveEurPerMwh({ native: 0.68, unit: "kWh/h/month", currency: "EUR", days: 31 });
  assert.ok(Math.abs(own.eurPerMwh - 0.914) < 0.001);
  // Transportgas 2.2184 RSD/kWh/d/month, 31 days, 117.2 RSD/EUR → 0.611 €/MWh.
  const tg = reserveEurPerMwh({
    native: 2.2184,
    unit: "kWh/d/month",
    currency: "RSD",
    days: 31,
    rsdPerEur: 117.2,
  });
  assert.ok(Math.abs(tg.eurPerMwh - 0.6106) < 0.001);
  assert.equal(
    reserveEurPerMwh({ native: 2.2184, unit: "kWh/d/month", currency: "RSD", days: 31 }),
    null,
  );
});

test("route cost and offer; missing capacity leg leaves the cost open", () => {
  const route = ORIGINATION_ROUTES.find((r) => r.id === "bg-kalotina");
  const reserves = {};
  for (const l of route.legs)
    if (l.kind === "capacity") reserves[capacityKey(l)] = { eurPerMwh: 1, working: "x" };
  const inp = {
    hubPrice: { BGH: 70, CEEGEX: 73 },
    reserves,
    charges: {
      "btg-commodity": { label: "c", eurPerMwh: 0.11 },
      "btg-neutrality": { label: "n", eurPerMwh: -0.01 },
    },
    gastransFuel: 0.003,
    loadFactor: 0.8,
    riskReserve: 1.5,
    margin: 1,
  };
  const r = computeOrigination(route, inp);
  assert.equal(r.capacity, 2.5); // two legs × 1 €/MWh ÷ 0.8
  assert.ok(Math.abs(r.cost - 72.6) < 1e-9);
  assert.ok(Math.abs(r.offer - 75.1) < 1e-9);
  const open = computeOrigination(route, { ...inp, reserves: {} });
  assert.equal(open.cost, null);
  assert.equal(open.missing.length, 2);
  const gt = computeOrigination(
    ORIGINATION_ROUTES.find((r) => r.id === "bg-gastrans"),
    { ...inp, reserves: {} },
  );
  assert.ok(
    gt.legs.some((l) => l.kind === "fuel" && Math.abs(l.eurPerMwh - (70 * 0.003) / 0.997) < 1e-9),
  );
});

test("next month and next quarter", () => {
  assert.deepEqual(nextPeriods("2026-12-21"), {
    m1: { from: "2027-01-01", to: "2027-02-01" },
    q1: { from: "2027-01-01", to: "2027-04-01" },
  });
  assert.deepEqual(nextPeriods("2027-02-10").q1, { from: "2027-04-01", to: "2027-07-01" });
});
