import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildBalance,
  forecastDemand,
  smoothTemperatures,
  workbookCubic,
} from "../src/lib/gas/demand.ts";

const complete = ["kiskundorozsma_hu", "kireevo", "kiskundorozsma_2", "kalotina"];

test("published zero physical flows remain actual zero observations", () => {
  const rows = buildBalance({
    dates: ["2026-09-23"],
    todayIso: "2026-09-23",
    flows: [{
      date: "2026-09-23",
      kiskundorozsma_hu: 0,
      kireevo: 0,
      kiskundorozsma_2: 0,
      kalotina: 0,
      published_points: complete,
    }],
    temps: [{ date: "2026-09-23", temperature_c: 15 }],
    domesticProduction: 0.5,
  });

  assert.equal(rows[0].supply_available, true);
  assert.equal(rows[0].is_estimated, false);
  assert.equal(rows[0].serbian_available_supply_mcm, 0.5);
});


test("published ENTSOG allocations are treated as actual balance observations", () => {
  const pointSource = Object.fromEntries(complete.map((key) => [key, "allocation"]));
  const rows = buildBalance({
    dates: ["2026-10-04"],
    todayIso: "2026-10-04",
    flows: [{
      date: "2026-10-04",
      kiskundorozsma_hu: 0,
      kireevo: 12,
      kiskundorozsma_2: 7,
      kalotina: 1,
      published_points: complete,
      point_source: pointSource,
    }],
    temps: [{ date: "2026-10-04", temperature_c: 15 }],
    domesticProduction: 0.5,
    bihShare: 0,
  });

  assert.equal(rows[0].supply_available, true);
  assert.equal(rows[0].is_estimated, false);
  assert.equal(rows[0].source_type, "actual");
  assert.equal(rows[0].imports_from_bulgaria_mcm, 5);
  assert.equal(rows[0].serbian_available_supply_mcm, 6.5);
});

test("missing point uses an explicitly marked historical fallback", () => {
  const rows = buildBalance({
    dates: ["2026-09-22", "2026-09-23"],
    todayIso: "2026-09-23",
    flows: [
      {
        date: "2026-09-22",
        kiskundorozsma_hu: 1,
        kireevo: 10,
        kiskundorozsma_2: 7,
        kalotina: 1,
        published_points: complete,
      },
      {
        date: "2026-09-23",
        kiskundorozsma_hu: 1,
        kireevo: 10,
        kiskundorozsma_2: 0,
        kalotina: 1,
        published_points: ["kiskundorozsma_hu", "kireevo", "kalotina"],
      },
    ],
    temps: [
      { date: "2026-09-22", temperature_c: 15 },
      { date: "2026-09-23", temperature_c: 15 },
    ],
  });

  assert.equal(rows[1].supply_available, true);
  assert.equal(rows[1].is_estimated, true);
  assert.equal(rows[1].source_type, "historical_fallback");
  assert.match(rows[1].estimated_from ?? "", /2026-09-22/);
  assert.equal(rows[1].imports_from_bulgaria_mcm, 3);
});

test("future demand does not create a fake future supply or balance forecast", () => {
  const rows = buildBalance({
    dates: ["2026-09-23", "2026-09-24"],
    todayIso: "2026-09-23",
    flows: [{
      date: "2026-09-23",
      kiskundorozsma_hu: 1,
      kireevo: 10,
      kiskundorozsma_2: 7,
      kalotina: 1,
      published_points: complete,
    }],
    temps: [
      { date: "2026-09-23", temperature_c: 15 },
      { date: "2026-09-24", temperature_c: 14 },
    ],
  });

  assert.equal(rows[1].is_forecast, true);
  assert.equal(rows[1].supply_available, false);
  assert.equal(rows[1].source_type, "none");
  assert.equal(rows[1].storage_imbalance_raw_mcm, 0);
  assert.equal(rows[1].storage_imbalance_mcm, 0);
  assert.ok(rows[1].demand_mcm > 0);
});

test("raw system deficit is separated from feasible storage action and residual gap", () => {
  const rows = buildBalance({
    dates: ["2026-09-23"],
    todayIso: "2026-09-23",
    flows: [{
      date: "2026-09-23",
      kiskundorozsma_hu: 0,
      kireevo: 0,
      kiskundorozsma_2: 0,
      kalotina: 0,
      published_points: complete,
    }],
    temps: [{ date: "2026-09-23", temperature_c: 0 }],
    domesticProduction: 0.5,
    maxStorageWithdrawal: 5,
  });

  const row = rows[0];
  assert.ok(row.storage_imbalance_raw_mcm < -5);
  assert.equal(row.storage_imbalance_mcm, -5);
  assert.equal(
    row.residual_gap_mcm,
    row.storage_imbalance_raw_mcm - row.storage_imbalance_mcm,
  );
  assert.ok(row.residual_gap_mcm < 0);
});


test("current-day renomination fills a missing physical point before carry-forward", () => {
  const rows = buildBalance({
    dates: ["2026-09-23", "2026-09-24"],
    todayIso: "2026-09-24",
    flows: [
      {
        date: "2026-09-23",
        kiskundorozsma_hu: 1,
        kireevo: 10,
        kiskundorozsma_2: 7,
        kalotina: 1,
        published_points: complete,
      },
      {
        date: "2026-09-24",
        kiskundorozsma_hu: 1,
        kireevo: 10,
        kiskundorozsma_2: 8,
        kalotina: 1,
        published_points: ["kiskundorozsma_hu", "kireevo", "kalotina"],
        provisional_points: ["kiskundorozsma_2"],
        point_source: { kiskundorozsma_2: "renomination" },
      },
    ],
    temps: [
      { date: "2026-09-23", temperature_c: 15 },
      { date: "2026-09-24", temperature_c: 15 },
    ],
  });

  assert.equal(rows[1].supply_available, true);
  assert.equal(rows[1].is_estimated, true);
  assert.equal(rows[1].source_type, "provisional");
  assert.deepEqual(rows[1].provisional_sources, ["renomination"]);
  assert.equal(rows[1].imports_from_bulgaria_mcm, 2);
});

test("future nomination-style data is not treated as future physical supply", () => {
  const rows = buildBalance({
    dates: ["2026-09-24", "2026-09-25"],
    todayIso: "2026-09-24",
    flows: [
      {
        date: "2026-09-24",
        kiskundorozsma_hu: 1,
        kireevo: 10,
        kiskundorozsma_2: 7,
        kalotina: 1,
        published_points: complete,
      },
      {
        date: "2026-09-25",
        kiskundorozsma_hu: 1,
        kireevo: 10,
        kiskundorozsma_2: 7,
        kalotina: 1,
        published_points: [],
        provisional_points: complete,
        point_source: {
          kiskundorozsma_hu: "nomination",
          kireevo: "nomination",
          kiskundorozsma_2: "nomination",
          kalotina: "nomination",
        },
      },
    ],
    temps: [
      { date: "2026-09-24", temperature_c: 15 },
      { date: "2026-09-25", temperature_c: 14 },
    ],
  });

  assert.equal(rows[1].supply_available, false);
  assert.equal(rows[1].source_type, "none");
  assert.equal(rows[1].serbian_available_supply_mcm > 0, true);
  assert.equal(rows[1].storage_imbalance_raw_mcm, 0);
});

test("missing temperature leaves demand and the storage balance missing, not zero", () => {
  const rows = buildBalance({
    dates: ["2026-11-20"],
    todayIso: "2026-11-21",
    flows: [{
      date: "2026-11-20",
      kiskundorozsma_hu: 3,
      kireevo: 20,
      kiskundorozsma_2: 9,
      kalotina: 1,
      published_points: complete,
    }],
    temps: [],
    domesticProduction: 0.5,
  });

  assert.equal(rows[0].supply_available, true);
  assert.equal(rows[0].demand_mcm, null);
  assert.equal(rows[0].demand_available, false);
  assert.equal(rows[0].balance_available, false);
  // Supply alone must not be reported as a storage injection.
  assert.equal(rows[0].storage_injection_mcm, 0);
  assert.equal(rows[0].storage_imbalance_raw_mcm, 0);
});

// Reference values read from Serbian_natural_gas_balance_v8 + Kalotina.xlsx,
// sheet 'Serbian Gas Cons. forecast' (rows without a manual per-row adjustment).
test("calibrated cubic reproduces the workbook's predicted consumption", () => {
  // 2021-12-02: smoothed temperature 8.91 °C -> J = 10.841179967175963 workbook mcm/d
  assert.ok(Math.abs(workbookCubic(8.909999999999998) - 10.841179967175963) < 1e-9);
  // 2026-03-19: 8.15 °C -> 11.141018264655584
  assert.ok(Math.abs(workbookCubic(8.149999999999999) - 11.141018264655584) < 1e-9);
  // 2022-01-24: -6.29 °C is floored at -6 °C -> 15.893842075704555
  assert.ok(Math.abs(workbookCubic(-6.29) - 15.893842075704555) < 1e-9);
});

test("workbook temperature smoothing is 0.15 / 0.70 / 0.15 and never invents a day", () => {
  // Workbook 2021-12-01..03 daily means 9.1, 10.2, 2.7 -> 'Avg. Temp' 8.91 on 12-02.
  const s = smoothTemperatures([9.1, 10.2, 2.7]);
  assert.ok(Math.abs(s[1] - 8.91) < 1e-9);
  // Edge: the missing neighbour's weight is spread over existing days.
  assert.ok(Math.abs(s[2] - (0.15 * 10.2 + 0.7 * 2.7) / 0.85) < 1e-9);
  assert.equal(smoothTemperatures([5, null, 7])[1], null);
});

test("demand is converted from workbook mcm (10.51) to dashboard mcm (10.55)", () => {
  const d = forecastDemand(8.909999999999998, { usePolynomial: true });
  assert.ok(Math.abs(d - 10.841179967175963 * (10.51 / 10.55)) < 1e-9);
});
