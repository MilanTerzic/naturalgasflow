import { test } from "node:test";
import assert from "node:assert/strict";
import {
  fitHdd,
  monthlyHdd,
  summarize,
  twoDayMean,
  walkForward,
} from "../src/lib/gas/demand-calibration.ts";
import { forecastDemand, hddDemand } from "../src/lib/gas/demand.ts";
import { DEMAND_HDD_MODEL } from "../src/lib/gas/config.ts";

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

// Three years of synthetic daily temperatures with a seasonal cycle.
const dates = [];
const temps = [];
for (
  let d = new Date(Date.UTC(2020, 0, 1));
  d < Date.UTC(2023, 0, 1);
  d.setUTCDate(d.getUTCDate() + 1)
) {
  const iso = d.toISOString().slice(0, 10);
  const doy = Math.floor((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5);
  dates.push(iso);
  temps.push(12 - 12 * Math.cos((2 * Math.PI * (doy - 15)) / 365) + ((doy * 7) % 5) - 2);
}

function synthetic(base, perHdd) {
  const t2 = twoDayMean(temps);
  const byMonth = new Map();
  dates.forEach((d, i) => {
    const m = d.slice(0, 7);
    byMonth.set(m, (byMonth.get(m) ?? 0) + base + perHdd * Math.max(18 - t2[i], 0));
  });
  return [...byMonth].map(([month, mcm]) => ({ month, mcm }));
}

test("two-day mean needs the day itself and uses the previous day when present", () => {
  assert.deepEqual(twoDayMean([4, 6, null, 8]), [4, 5, null, 8]);
});

test("months with a missing temperature are left out of the fit", () => {
  const t = [...temps];
  t[40] = null; // a day in February 2020
  const h = monthlyHdd(dates, t, 18);
  assert.equal(h.has("2020-02"), false);
  assert.equal(h.has("2020-03"), true);
  assert.equal(h.get("2020-01").days, 31);
});

test("the fit recovers the coefficients that generated the monthly totals", () => {
  const actuals = synthetic(4.2, 0.63);
  const c = fitHdd(actuals, monthlyHdd(dates, temps, 18));
  close(c.baseMcm, 4.2, 1e-6);
  close(c.perHddMcm, 0.63, 1e-6);
  const weighted = fitHdd(actuals, monthlyHdd(dates, temps, 18), 24);
  close(weighted.perHddMcm, 0.63, 1e-6);
});

test("too little data gives no fit rather than a guess", () => {
  assert.equal(fitHdd(synthetic(4, 0.6).slice(0, 6), monthlyHdd(dates, temps, 18)), null);
});

test("walk-forward predicts each month from earlier months only", () => {
  const actuals = synthetic(4, 0.6);
  // Change the last year: a model that peeked at it would fit it exactly.
  const shifted = actuals.map((a) => (a.month >= "2022-01" ? { ...a, mcm: a.mcm * 1.2 } : a));
  const rows = walkForward(shifted, monthlyHdd(dates, temps, 18));
  assert.equal(rows[0].month, "2022-01");
  const s = summarize(rows);
  assert.ok(s.bias < 0, "earlier data understates the shifted year");
  assert.ok(s.mape > 5);
});

test("fitted model and previous curve", () => {
  const m = DEMAND_HDD_MODEL;
  close(hddDemand(m.baseTempC + 5), m.baseMcm);
  close(hddDemand(5), m.baseMcm + m.perHddMcm * (m.baseTempC - 5));
  close(forecastDemand(5), m.baseMcm + m.perHddMcm * (m.baseTempC - 5));
  // Previous cubic at 0 °C is its constant; shift and distortion still apply.
  close(forecastDemand(0, { model: "cubic", curveShift: 1 }), 12.987);
  close(forecastDemand(10, { model: "cubic", usePolynomial: false }), -3.54 + 11.396);
  assert.equal(forecastDemand(null, { model: "cubic" }), null);
});

test("HDD curve bends below +3 °C and reaches the ~17 mcm/d record near −10 °C", async () => {
  const { hddDemand } = await import("../src/lib/gas/demand.ts");
  const { DEMAND_HDD_MODEL: m } = await import("../src/lib/gas/config.ts");
  // Unchanged above the knee (+3 °C).
  close(hddDemand(5), m.baseMcm + m.perHddMcm * 13);
  close(hddDemand(3), m.baseMcm + m.perHddMcm * 15);
  // Gentler below it.
  close(hddDemand(-4), m.baseMcm + m.perHddMcm * 15 + m.coldPerHddMcm * 7);
  assert.ok(hddDemand(-4) < 16);
  assert.ok(Math.abs(hddDemand(-10) - 17) < 0.1);
});
