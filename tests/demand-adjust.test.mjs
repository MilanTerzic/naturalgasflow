import { test } from "node:test";
import assert from "node:assert/strict";
import {
  biasFromResiduals,
  cleanResiduals,
  fadedBias,
  forecastPowerBurn,
  hddNonPowerDemand,
} from "../src/lib/gas/demand-adjust.ts";
import {
  buildBalance,
  buildModelBalance,
  forecastDemand,
  hddDemand,
} from "../src/lib/gas/demand.ts";
import { DEMAND_V2 } from "../src/lib/gas/config.ts";

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
const iso = (base, n) =>
  new Date(Date.parse(`${base}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

test("non-power curve is the fitted curve minus the embedded burn", () => {
  for (const t of [-5, 5, 17, 25])
    near(hddNonPowerDemand(t), hddDemand(t) - DEMAND_V2.embeddedPowerBurnMcm);
});

test("power burn forecast: mean of the last days, embedded average when the feed is thin", () => {
  const byDate = {};
  for (let i = 1; i <= 10; i++) byDate[iso("2026-12-02", -i)] = 0.2 + 0.1 * i; // 0.3 .. 1.2
  const f = forecastPowerBurn(byDate, "2026-12-02");
  assert.equal(f.fallback, false);
  assert.equal(f.days, 10);
  near(f.burnMcm, 0.75);
  const thin = forecastPowerBurn(
    { [iso("2026-12-02", -1)]: 0.9, [iso("2026-12-02", -2)]: 0.9 },
    "2026-12-02",
  );
  assert.equal(thin.fallback, true);
  assert.equal(thin.burnMcm, DEMAND_V2.embeddedPowerBurnMcm);
  assert.equal(forecastPowerBurn({}, "2026-12-02").fallback, true);
});

const row = (date, over = {}) => ({
  date,
  is_forecast: false,
  source_type: "actual",
  supply_available: true,
  balance_available: true,
  serbian_available_supply_mcm: 12,
  demand_mcm: 11.5,
  ...over,
});

test("clean days: published flows, computable balance, inside the storage-idle window", () => {
  const rows = [
    row("2026-11-20"),
    row("2026-11-21", { source_type: "historical_fallback" }),
    row("2026-11-22", { balance_available: false }),
    row("2026-11-23", { is_forecast: true }),
    row("2026-11-24", { demand_mcm: null }),
    row("2026-02-10"), // outside the window
    row("2026-12-20"), // outside the window
  ];
  const c = cleanResiduals(rows);
  assert.deepEqual(
    c.map((r) => r.date),
    ["2026-11-20"],
  );
  near(c[0].residualMcm, 0.5);
});

test("bias: weighted towards recent days, capped, zero with too few days", () => {
  const flat = Array.from({ length: 14 }, (_, i) => ({
    date: iso("2026-12-02", -(i + 1)),
    residualMcm: 0.4,
  }));
  near(biasFromResiduals(flat, "2026-12-02").biasMcm, 0.4);
  assert.equal(biasFromResiduals(flat.slice(0, 4), "2026-12-02").biasMcm, 0);
  const huge = flat.map((r) => ({ ...r, residualMcm: 5 }));
  assert.equal(biasFromResiduals(huge, "2026-12-02").biasMcm, DEMAND_V2.biasCapMcm);
  const shifting = flat.map((r, i) => ({ ...r, residualMcm: i < 3 ? 0.8 : 0 })); // latest 3 days high
  assert.ok(biasFromResiduals(shifting, "2026-12-02").biasMcm > (0.8 * 3) / 14);
  // today and later are never used
  assert.equal(biasFromResiduals([{ date: "2026-12-02", residualMcm: 1 }], "2026-12-02").days, 0);
});

test("bias fades over the forecast days", () => {
  near(fadedBias(0.6, 0), 0.6);
  near(fadedBias(0.6, DEMAND_V2.biasFadeHalfLifeDays), 0.3);
  assert.equal(fadedBias(0, 3), 0);
  assert.equal(fadedBias(0.6, -1), 0);
});

test("forecastDemand: hdd_power falls back to the plain curve without a burn", () => {
  near(forecastDemand(3, { model: "hdd_power" }), forecastDemand(3, { model: "hdd" }));
  near(
    forecastDemand(3, { model: "hdd_power", powerBurnMcm: 0.8 }),
    hddDemand(3) - DEMAND_V2.embeddedPowerBurnMcm + 0.8,
  );
});

test("buildBalance: hdd_power uses actual burn for past days, the forecast burn and a faded bias after", () => {
  const dates = [iso("2026-12-02", -1), "2026-12-02", iso("2026-12-02", 1), iso("2026-12-02", 4)];
  const temps = dates.map((date) => ({ date, temperature_c: 2 }));
  const burn = {};
  for (let i = 1; i <= 10; i++) burn[iso("2026-12-02", -i)] = 0.6;
  burn[iso("2026-12-02", -1)] = 0.9; // yesterday's actual
  const args = {
    dates,
    todayIso: "2026-12-02",
    flows: [],
    temps,
    demandModel: "hdd_power",
    powerBurnByDate: burn,
  };
  const plain = buildBalance({ ...args, demandModel: "hdd" });
  const v2 = buildBalance({ ...args, biasMcm: 0.4 });
  const base = (r) => r.demand_mcm - 0; // 2-day mean temperature is 2 °C on every row after the first
  const forecastBurn = (0.9 + 9 * 0.6) / 10;
  // yesterday: actual burn, no bias (first row has a one-day temperature mean, still 2 °C)
  near(v2[0].demand_mcm, hddDemand(2) - DEMAND_V2.embeddedPowerBurnMcm + 0.9);
  // today: forecast burn + full bias
  near(v2[1].demand_mcm, hddDemand(2) - DEMAND_V2.embeddedPowerBurnMcm + forecastBurn + 0.4);
  // later days: faded bias
  near(
    v2[2].demand_mcm,
    hddDemand(2) - DEMAND_V2.embeddedPowerBurnMcm + forecastBurn + fadedBias(0.4, 1),
  );
  near(
    v2[3].demand_mcm,
    hddDemand(2) - DEMAND_V2.embeddedPowerBurnMcm + forecastBurn + fadedBias(0.4, 4),
  );
  // the default model is untouched
  near(plain[1].demand_mcm, hddDemand(2));
  assert.ok(base(v2[1]) > 0);
});

test("buildBalance: hdd_power without ENTSO-E data equals the plain curve", () => {
  const dates = ["2026-12-01", "2026-12-02", "2026-12-03"];
  const temps = dates.map((date) => ({ date, temperature_c: -1 }));
  const a = buildBalance({ dates, todayIso: "2026-12-02", flows: [], temps, demandModel: "hdd" });
  const b = buildBalance({
    dates,
    todayIso: "2026-12-02",
    flows: [],
    temps,
    demandModel: "hdd_power",
  });
  a.forEach((r, i) => near(r.demand_mcm, b[i].demand_mcm));
});

test("buildBalance: hdd_power uses the today/D+1 burn and holds the last one after", () => {
  const today = "2026-12-03";
  const dates = [iso(today, -1), today, iso(today, 1), iso(today, 3)];
  const temps = dates.map((date) => ({ date, temperature_c: 2 }));
  const r = buildBalance({
    dates,
    todayIso: today,
    flows: [],
    temps,
    demandModel: "hdd_power",
    powerBurnByDate: { [iso(today, -1)]: 0.8 },
    powerBurnAhead: { [today]: 0.86, [iso(today, 1)]: 0.9 },
  });
  const base = hddDemand(2) - DEMAND_V2.embeddedPowerBurnMcm;
  near(r[0].demand_mcm, base + 0.8);
  near(r[1].demand_mcm, base + 0.86);
  near(r[2].demand_mcm, base + 0.9);
  near(r[3].demand_mcm, base + 0.9);
});

test("buildModelBalance: the plain model is the plain balance", () => {
  const dates = ["2026-12-02", "2026-12-03", "2026-12-04"];
  const temps = dates.map((date) => ({ date, temperature_c: 0 }));
  const args = { dates, todayIso: "2026-12-03", flows: [], temps, demandModel: "hdd" };
  assert.deepEqual(buildModelBalance(args), buildBalance(args));
});
