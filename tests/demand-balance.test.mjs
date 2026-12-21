import { test } from "node:test";
import assert from "node:assert/strict";
import { buildBalance } from "../src/lib/gas/demand.ts";

const complete = ["kiskundorozsma_hu", "kireevo", "kiskundorozsma_2", "kalotina"];

test("published zero physical flows remain actual zero observations", () => {
  const rows = buildBalance({
    bihFromTemperature: false, // these tests fix Bosnia as a share
    dates: ["2026-09-23"],
    todayIso: "2026-09-23",
    flows: [
      {
        date: "2026-09-23",
        kiskundorozsma_hu: 0,
        kireevo: 0,
        kiskundorozsma_2: 0,
        kalotina: 0,
        published_points: complete,
      },
    ],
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
    bihFromTemperature: false, // these tests fix Bosnia as a share
    dates: ["2026-10-04"],
    todayIso: "2026-10-04",
    flows: [
      {
        date: "2026-10-04",
        kiskundorozsma_hu: 0,
        kireevo: 12,
        kiskundorozsma_2: 7,
        kalotina: 1,
        published_points: complete,
        point_source: pointSource,
      },
    ],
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
    bihFromTemperature: false, // these tests fix Bosnia as a share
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
    bihFromTemperature: false, // these tests fix Bosnia as a share
    dates: ["2026-09-23", "2026-09-24"],
    todayIso: "2026-09-23",
    flows: [
      {
        date: "2026-09-23",
        kiskundorozsma_hu: 1,
        kireevo: 10,
        kiskundorozsma_2: 7,
        kalotina: 1,
        published_points: complete,
      },
    ],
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
    bihFromTemperature: false, // these tests fix Bosnia as a share
    dates: ["2026-09-23"],
    todayIso: "2026-09-23",
    flows: [
      {
        date: "2026-09-23",
        kiskundorozsma_hu: 0,
        kireevo: 0,
        kiskundorozsma_2: 0,
        kalotina: 0,
        published_points: complete,
      },
    ],
    temps: [{ date: "2026-09-23", temperature_c: 0 }],
    domesticProduction: 0.5,
    maxStorageWithdrawal: 5,
  });

  const row = rows[0];
  assert.ok(row.storage_imbalance_raw_mcm < -5);
  assert.equal(row.storage_imbalance_mcm, -5);
  assert.equal(row.residual_gap_mcm, row.storage_imbalance_raw_mcm - row.storage_imbalance_mcm);
  assert.ok(row.residual_gap_mcm < 0);
});

test("current-day renomination fills a missing physical point before carry-forward", () => {
  const rows = buildBalance({
    bihFromTemperature: false, // these tests fix Bosnia as a share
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

test("today's RBP day-ahead booking stands in at KKD HU when renomination failed", () => {
  const rows = buildBalance({
    bihFromTemperature: false,
    dates: ["2026-12-21"],
    todayIso: "2026-12-21",
    flows: [
      {
        date: "2026-12-21",
        kiskundorozsma_hu: 0.73,
        kireevo: 29.3,
        kiskundorozsma_2: 20.97,
        kalotina: 0.11,
        published_points: [],
        provisional_points: ["kiskundorozsma_hu", "kireevo", "kiskundorozsma_2", "kalotina"],
        point_source: {
          kiskundorozsma_hu: "rbp_booked",
          kireevo: "nomination",
          kiskundorozsma_2: "renomination",
          kalotina: "nomination",
        },
      },
    ],
    temps: [{ date: "2026-12-21", temperature_c: 12 }],
  });
  assert.equal(rows[0].supply_available, true);
  assert.equal(rows[0].kiskundorozsma_entry_mcm, 0.73);
  assert.ok(rows[0].provisional_sources.includes("rbp_booked"));
});

test("future nomination-style data is not treated as future physical supply", () => {
  const rows = buildBalance({
    bihFromTemperature: false, // these tests fix Bosnia as a share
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
    bihFromTemperature: false, // these tests fix Bosnia as a share
    dates: ["2026-11-20"],
    todayIso: "2026-11-21",
    flows: [
      {
        date: "2026-11-20",
        kiskundorozsma_hu: 3,
        kireevo: 20,
        kiskundorozsma_2: 9,
        kalotina: 1,
        published_points: complete,
      },
    ],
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

// Deficit split: Banatski Dvor up to 5 mcm/d, the rest is system gas.
async function oneDayWithDeficit(deficit, knownBdWithdrawal = () => null) {
  const { hddDemand } = await import("../src/lib/gas/demand.ts");
  const demand = hddDemand(5);
  return buildBalance({
    bihFromTemperature: false, // these tests fix Bosnia as a share
    dates: ["2026-12-02"],
    todayIso: "2026-12-02",
    flows: [
      {
        date: "2026-12-02",
        kiskundorozsma_hu: 0,
        kireevo: 0,
        kiskundorozsma_2: 0,
        kalotina: demand - 0.5 - deficit,
        published_points: complete,
      },
    ],
    temps: [{ date: "2026-12-02", temperature_c: 5 }],
    domesticProduction: 0.5,
    knownBdWithdrawal,
  })[0];
}

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test("the whole deficit comes from Banatski Dvor, so supply + withdrawal meets demand", async () => {
  const row = await oneDayWithDeficit(0.8);
  close(row.storage_withdrawal_mcm, 0.8);
  close(row.system_gas_mcm, 0);
  const big = await oneDayWithDeficit(6.5);
  close(big.storage_withdrawal_mcm, 5);
  close(big.system_gas_mcm, 1.5);
});

test("a deficit above 1 mcm/d is taken entirely from Banatski Dvor", async () => {
  const row = await oneDayWithDeficit(3.2);
  close(row.storage_withdrawal_mcm, 3.2);
  close(row.system_gas_mcm, 0);
});

test("Banatski Dvor withdrawal is capped at 5 mcm/d; the rest is system gas", async () => {
  const row = await oneDayWithDeficit(6.5);
  close(row.storage_withdrawal_mcm, 5);
  close(row.system_gas_mcm, 1.5);
});

test("a reported Banatski Dvor rate replaces the rule; the rest of the gap is system gas", async () => {
  const flat3 = () => 3;
  const big = await oneDayWithDeficit(6.5, flat3);
  close(big.storage_withdrawal_mcm, 3);
  close(big.system_gas_mcm, 3.5);
  assert.equal(big.storage_withdrawal_reported, true);
  const small = await oneDayWithDeficit(0.8, flat3);
  close(small.storage_withdrawal_mcm, 3);
  close(small.system_gas_mcm, 0);
  close(small.residual_gap_mcm, 2.2); // reported gas beyond the gap: residual surplus
});

test("no fixed Banatski Dvor rate: withdrawal is inferred only when supply falls short", async () => {
  const { bdKnownWithdrawal } = await import("../src/lib/gas/config.ts");
  assert.equal(bdKnownWithdrawal("2026-11-30"), null);
  assert.equal(bdKnownWithdrawal("2026-12-01"), null);
  assert.equal(bdKnownWithdrawal("2027-02-15"), null);
  // Surplus day: nothing withdrawn; short day: the gap above the threshold, capped.
  const surplus = await oneDayWithDeficit(-2);
  assert.equal(surplus.storage_withdrawal_mcm, 0);
  const short = await oneDayWithDeficit(3);
  assert.ok(short.storage_withdrawal_mcm > 2.9 && short.storage_withdrawal_mcm <= 5);
  assert.ok(!short.storage_withdrawal_reported);
});

test("Bosnia: from Belgrade temperature by default, share of BG imports when switched off", async () => {
  const { buildBalance, bihFromTemp } = await import("../src/lib/gas/demand.ts");
  const { BIH_HDD_MODEL } = await import("../src/lib/gas/config.ts");
  assert.ok(
    Math.abs(bihFromTemp(-2) - (BIH_HDD_MODEL.baseMcm + BIH_HDD_MODEL.perHddMcm * 20)) < 1e-12,
  );
  assert.equal(bihFromTemp(25), BIH_HDD_MODEL.baseMcm);
  const flows = [
    {
      date: "2026-12-02",
      kiskundorozsma_hu: 3.9,
      kireevo: 31.4,
      kiskundorozsma_2: 22.7,
      kalotina: 0.1,
    },
  ];
  const args = {
    dates: ["2026-12-02"],
    todayIso: "2026-12-03",
    flows,
    temps: [{ date: "2026-12-02", temperature_c: -2 }],
  };
  const t = buildBalance(args)[0];
  assert.ok(Math.abs(t.bosnia_consumption_mcm - bihFromTemp(-2)) < 1e-9);
  const share = buildBalance({ ...args, bihFromTemperature: false, bihShare: 0.07 })[0];
  assert.ok(Math.abs(share.bosnia_consumption_mcm - (31.4 - 22.7) * 0.07) < 1e-9);
  // no temperature: falls back to the share
  const noT = buildBalance({ ...args, temps: [] })[0];
  assert.ok(Math.abs(noT.bosnia_consumption_mcm - (31.4 - 22.7) * 0.07) < 1e-9);
});
