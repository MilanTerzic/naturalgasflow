import { test } from "node:test";
import assert from "node:assert/strict";
import {
  netIntoSerbia,
  pickFlowDay,
  pointRows,
  priceChartRows,
  priceRows,
  storageRow,
  summarySentences,
} from "../src/lib/newsletter/compute.ts";

const ALL = ["kiskundorozsma_hu", "kireevo", "kiskundorozsma_2", "kalotina"];
const row = (date, extra = {}) => ({
  date,
  kiskundorozsma_hu: 1,
  kireevo: 30,
  kiskundorozsma_2: 20,
  kalotina: 2,
  point_source: Object.fromEntries(ALL.map((p) => [p, "physical_flow"])),
  ...extra,
});

test("flow day is the newest complete day before today; nominations do not count", () => {
  const rows = [
    row("2026-11-20"),
    row("2026-11-21"),
    row("2026-11-22", {
      point_source: { kireevo: "physical_flow", kalotina: "nomination" },
      published_points: ["kireevo"],
    }),
    row("2026-11-23"),
  ];
  assert.deepEqual(pickFlowDay(rows, "2026-11-23"), { date: "2026-11-21", complete: true });
  assert.deepEqual(pickFlowDay([rows[2]], "2026-11-23"), { date: "2026-11-22", complete: false });
  assert.deepEqual(pickFlowDay([], "2026-11-23"), { date: null, complete: false });
});

test("point rows compare the flow day with the seven days before it and keep gaps empty", () => {
  const rows = [
    row("2026-11-19", { kireevo: 28 }),
    row("2026-11-20", { kireevo: 32 }),
    row("2026-11-21", {
      kireevo: 35,
      point_source: { kireevo: "physical_flow" },
      published_points: ["kireevo"],
    }),
  ];
  const out = Object.fromEntries(pointRows(rows, "2026-11-21").map((r) => [r.point, r]));
  assert.equal(out.kireevo.value, 35);
  assert.equal(out.kireevo.avg7, 30);
  assert.equal(out.kireevo.change, 5);
  assert.equal(out.kalotina.value, null);
  assert.equal(out.kalotina.change, null);
});

test("net into Serbia uses the map definition and needs the Bosnia model", () => {
  const rows = [row("2026-11-20"), row("2026-11-21")];
  const balance = [
    { date: "2026-11-20", bosnia_consumption_mcm: 1 },
    { date: "2026-11-21", bosnia_consumption_mcm: 1 },
  ];
  const out = netIntoSerbia(rows, balance, "2026-11-21");
  assert.equal(out.net, 1 + 30 + 2 - 20 - 1);
  assert.equal(out.change, 0);
  assert.equal(netIntoSerbia(rows, [], "2026-11-21").net, null);
});

test("price rows give change and same-day TTF spread only", () => {
  const p = (date, price) => ({ date, label: date, price, final: true });
  const rows = Object.fromEntries(
    priceRows({
      TTF: [p("2026-11-22", 30), p("2026-11-23", 31)],
      CEGH: [p("2026-11-22", 33), p("2026-11-23", 34.5)],
      BGH: [p("2026-11-24", 36)],
      HENEX: [],
    }).map((r) => [r.hub, r]),
  );
  assert.equal(rows.CEGH.change, 1.5);
  assert.equal(rows.CEGH.spreadTtf, 3.5);
  assert.equal(rows.TTF.spreadTtf, null);
  assert.equal(rows.BGH.change, null);
  assert.equal(rows.BGH.spreadTtf, null, "no TTF for that day: no spread invented");
  assert.equal(rows.HENEX.latest, null);
  const chart = priceChartRows(
    { TTF: [p("2026-11-22", 30)], BGH: [p("2026-11-24", 36)] },
    "2026-11-01",
  );
  assert.deepEqual(chart, [
    { date: "2026-11-22", TTF: 30, BGH: null },
    { date: "2026-11-24", BGH: 36, TTF: null },
  ]);
});

test("storage row reports fill, weekly change and net injection", () => {
  const d = (gasDayStart, full, injection = 10, withdrawal = 40) => ({
    gasDayStart,
    full,
    gasInStorage: full / 10,
    injection,
    withdrawal,
  });
  const out = storageRow([d("2026-11-14", 90), d("2026-11-21", 88.5), d("2026-11-17", 89)]);
  assert.equal(out.date, "2026-11-21");
  assert.equal(out.changeWeek, -1.5);
  assert.equal(out.netInjection, -30);
  assert.equal(storageRow(undefined).full, null);
});

test("summary drops sentences whose data is missing", () => {
  const lines = summarySentences({
    flowDay: "2026-11-22",
    flowComplete: true,
    net: { net: 12.3, avg7: 11, change: 1.3 },
    points: [{ point: "kireevo", value: 35, avg7: 30, change: 5 }],
    deliveryDay: "2026-11-24",
    demandD1: { demand: 14.2, temperature: 2.1 },
    today: "2026-11-23",
    priceDays: [
      {
        hub: "TTF",
        a: { date: "2026-11-23", label: "", price: 31, final: true },
        b: null,
        change: null,
        spreadTtf: null,
        spreadDay: null,
      },
    ],
    storageRs: null,
  });
  assert.equal(lines.length, 4);
  assert.match(lines[0], /12\.3 mcm\/d \(\+1\.3 vs 7-day average\)/);
  assert.match(lines[1], /Kireevo\/Zaječar 35\.0 mcm\/d \(\+5\.0\)/);
  assert.match(lines[3], /delivery 2026-11-23 .*TTF €31\.00/);
});

test("storage line names EU when Serbia is not on AGSI+", async () => {
  const { summarySentences } = await import("../src/lib/newsletter/compute.ts");
  const row = {
    date: "2026-11-24",
    full: 67.8,
    changeWeek: -2.1,
    gasInStorage: 700,
    netInjection: -3000,
  };
  const base = {
    today: "2026-11-25",
    deliveryDay: "2026-11-26",
    flowDay: null,
    points: [],
    net: { net: null, avg7: null, change: null },
    priceDays: [],
    storageRs: row,
  };
  const lines = summarySentences({ ...base, storageScope: "eu" });
  const eu = lines.find((l) => /storage/.test(l));
  assert.match(
    eu,
    /^EU storage \(AGSI\+, 2026-11-24\): 67\.8% full \(−2\.1 pp week on week\); Serbian storage \(Banatski Dvor\) is not reported/,
  );
  const rs = summarySentences({ ...base, storageScope: "rs" }).find((l) => /storage/.test(l));
  assert.match(rs, /^Serbian storage \(AGSI\+/);
});

test("price day rows put every hub on the same delivery days", async () => {
  const { priceDayRows } = await import("../src/lib/newsletter/compute.ts");
  const p = (date, price, final = true) => ({ date, label: date, price, final });
  const rows = Object.fromEntries(
    priceDayRows(
      {
        TTF: [p("2026-11-24", 91), p("2026-11-25", 90, false)],
        CEGH: [p("2026-11-23", 93), p("2026-11-24", 92)],
        BGH: [p("2026-11-24", 79), p("2026-11-25", 80)],
      },
      "2026-11-24",
      "2026-11-25",
    ).map((r) => [r.hub, r]),
  );
  assert.equal(rows.CEGH.a.price, 92);
  assert.equal(rows.CEGH.b, null, "a hub without tomorrow stays pending");
  assert.equal(rows.CEGH.change, null);
  assert.equal(rows.CEGH.spreadDay, "2026-11-24");
  assert.equal(rows.CEGH.spreadTtf, 1);
  assert.equal(rows.BGH.change, 1);
  assert.equal(rows.BGH.spreadDay, "2026-11-25");
  assert.equal(rows.BGH.spreadTtf, -10);
});

test("D+1 expectation: net from weather demand, BG route from RBP booking at KKD", async () => {
  const { d1Expectation, d1Sentence } = await import("../src/lib/newsletter/compute.ts");
  const e = d1Expectation({
    day: "2026-11-26",
    demand: 11.1,
    temperature: 4.8,
    domestic: 0.5,
    kkdBooked: 2.5,
    metNominated: 1,
  });
  assert.ok(Math.abs(e.net - 10.6) < 1e-9);
  assert.ok(Math.abs(e.bgImplied - 8.1) < 1e-9);
  assert.match(
    d1Sentence(e, 0.5),
    /Import need for 2026-11-26: ≈ 10\.6 mcm\/d .*not deducted.*booked on RBP: 2\.50 .*MET nominated 1\.00.*≈ 8\.1 mcm\/d for the Bulgarian route/,
  );
  const noRbp = d1Expectation({
    day: "x",
    demand: 11,
    temperature: 4,
    domestic: 0.5,
    kkdBooked: null,
    metNominated: null,
  });
  assert.equal(noRbp.bgImplied, null);
  assert.match(d1Sentence(noRbp, 0.5), /not published yet/);
  const noTemp = d1Expectation({
    day: "x",
    demand: 0,
    temperature: null,
    domestic: 0.5,
    kkdBooked: 2,
    metNominated: null,
  });
  assert.equal(noTemp.net, null);
  assert.equal(d1Sentence(noTemp, 0.5), null);
});

test("d1AccuracyByTemp splits misses into cold and milder days", async () => {
  const { d1AccuracyByTemp, d1AccuracySentence } = await import("../src/lib/newsletter/compute.ts");
  const stored = [
    { forecast_for: "2026-12-01", net_mcm: 16, temperature_c: -3 },
    { forecast_for: "2026-12-02", net_mcm: 17, temperature_c: -4 },
    { forecast_for: "2026-11-25", net_mcm: 12, temperature_c: 6 },
    { forecast_for: "2026-11-26", net_mcm: 12, temperature_c: null },
    { forecast_for: "2026-11-27", net_mcm: 12, temperature_c: 5 },
  ];
  const actual = { "2026-12-01": 12, "2026-12-02": 12, "2026-11-25": 12.5, "2026-11-26": 1 };
  const acc = d1AccuracyByTemp(stored, (d) => actual[d] ?? null, { days: 14 });
  assert.equal(acc.cold.n, 2);
  assert.equal(acc.cold.meanError, -4.5);
  assert.equal(acc.cold.mae, 4.5);
  // No temperature and no actual flow are both skipped.
  assert.equal(acc.mild.n, 1);
  assert.equal(acc.mild.meanError, 0.5);
  const s = d1AccuracySentence(acc);
  assert.match(s, /cold days \(≤0 °C, n=2\)/);
  assert.match(s, /−4\.5 mcm\/d vs expected/);
  assert.match(s, /milder days \(n=1\) \+0\.5/);
  assert.match(s, /model demand runs high or Banatski Dvor/);
});

test("d1AccuracySentence stays quiet with fewer than 2 cold days", async () => {
  const { d1AccuracyByTemp, d1AccuracySentence } = await import("../src/lib/newsletter/compute.ts");
  const acc = d1AccuracyByTemp(
    [{ forecast_for: "2026-12-01", net_mcm: 16, temperature_c: -3 }],
    () => 15,
  );
  assert.equal(d1AccuracySentence(acc), null);
  assert.equal(d1AccuracySentence(d1AccuracyByTemp([], () => null)), null);
});

test("summary adds the gas-to-power demand comparison when given", () => {
  const lines = summarySentences({
    flowDay: null,
    flowComplete: false,
    net: { net: null, avg7: null, change: null },
    points: [],
    deliveryDay: "2026-12-04",
    demandD1: { demand: 17.2, temperature: -2.8, withPower: 17.6, powerBurn: 0.86 },
    today: "2026-12-03",
    priceDays: [],
    storageRs: null,
  });
  const line = lines.find((l) => l.startsWith("Serbian demand forecast"));
  assert.match(
    line,
    /17\.2 mcm\/d at -2\.8 °C .*gas-to-power forecast \(0\.86 mcm\/d\).*fixed 0\.45: 17\.6 mcm\/d/,
  );
});

test("D+1 import need deducts the recent Banatski Dvor withdrawal, capped by stock", async () => {
  const { d1Expectation, d1Sentence, bdD1Withdrawal } =
    await import("../src/lib/newsletter/compute.ts");
  const row = (date, w, extra = {}) => ({
    date,
    is_forecast: false,
    balance_available: true,
    storage_withdrawal_mcm: w,
    ...extra,
  });
  const rows = [
    row("2026-11-29", 9),
    row("2026-11-30", 1),
    row("2026-12-01", 2),
    row("2026-12-02", 3),
    row("2026-12-03", 4, { balance_available: false }),
    row("2026-12-04", 5, { is_forecast: true }),
  ];
  assert.deepEqual(bdD1Withdrawal(rows, "2026-12-03", 100, 5), { mcm: 2, days: 3 });
  assert.equal(bdD1Withdrawal(rows, "2026-12-03", 1.5, 5).mcm, 1.5);
  assert.deepEqual(bdD1Withdrawal([], "2026-12-03", 100, 5), { mcm: null, days: 0 });
  // A reported rate is used as is, capped only by the stock left.
  assert.deepEqual(bdD1Withdrawal(rows, "2026-12-03", 100, 5, 3, 3), { mcm: 3, days: 0 });
  assert.equal(bdD1Withdrawal([], "2026-12-03", 2, 5, 3, 3).mcm, 2);
  const e = d1Expectation({
    day: "2026-12-04",
    demand: 17.2,
    temperature: -2.8,
    domestic: 0.5,
    bdWithdrawal: 2,
    bdDays: 3,
    kkdBooked: 3.87,
    metNominated: null,
  });
  assert.ok(Math.abs(e.net - 14.7) < 1e-9);
  assert.match(
    d1Sentence(e, 0.5),
    /\(demand − 0\.5 domestic production − 2\.0 Banatski Dvor withdrawal\)/,
  );
});
