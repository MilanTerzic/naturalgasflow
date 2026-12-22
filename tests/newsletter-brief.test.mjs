import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assembleBrief,
  buildSignals,
  deliveredRanking,
  demandOutlook,
  forecastQuality,
  hubBoard,
  importBalance,
  importCurve,
  serbianStorage,
  subjectLine,
  transitView,
  visibleSections,
} from "../src/lib/newsletter/brief.ts";
import { D1, FLOW_DAY, TODAY, fixtureParts } from "./fixtures/newsletter-brief-input.mjs";

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} ≈ ${b}`);

const brief = () => {
  const p = fixtureParts();
  return assembleBrief({
    today: TODAY,
    deliveryDay: D1,
    flowDay: FLOW_DAY,
    flowComplete: true,
    domestic: 0.5,
    news: [],
    gasToPower: null,
    critical: [],
    dataStatus: [],
    model: { demand: "HDD model", weather: "Belgrade" },
    ...p,
    flows: p.flows,
  });
};

test("demand outlook: day-on-day, vs today, peak, 7-day total and average (unrounded)", () => {
  const { demand } = fixtureParts();
  assert.equal(demand.rows.length, 7);
  assert.equal(demand.rows[0].dod, null);
  near(demand.rows[1].dod, 1.6, 1e-9);
  near(demand.rows[6].dod, -0.2, 1e-9);
  near(demand.rows[1].vsTodayPct, (1.6 / 8.5) * 100);
  assert.equal(Math.round(demand.rows[1].vsTodayPct), 19);
  assert.equal(Math.round(demand.rows[5].vsTodayPct), 55);
  assert.deepEqual(demand.peak, { date: "2026-12-27", demand: 13.2 });
  assert.equal(demand.rows.filter((r) => r.isPeak).length, 1);
  assert.ok(demand.rows[5].isPeak && demand.rows[0].isToday && demand.rows[1].isD1);
  near(demand.total, 81.5, 1e-9);
  near(demand.avg, 81.5 / 7, 1e-9);
  assert.equal(Math.round(demand.peakVsTodayPct), 55);
  assert.equal(demand.complete, true);
  near(demand.hist7Avg, (9.1 + 9.4 + 9.0 + 8.8 + 8.7 + 8.9 + 8.6) / 7);
});

test("demand outlook: revisions only where an earlier forecast exists", () => {
  const { demand } = fixtureParts();
  near(demand.rows[1].revision, 10.1 - 9.4);
  near(demand.rows[2].revision, 11.6 - 11.2);
  assert.equal(demand.rows[3].revision, null);
  assert.equal(demand.revisedAgainst, "2026-12-21");
  const none = demandOutlook({
    today: TODAY,
    days: [{ date: TODAY, demand: 8.5, temperature: 11 }],
    history: [],
  });
  assert.equal(none.revisedAgainst, null);
});

test("demand outlook: a missing day stays missing and the period is not complete", () => {
  const out = demandOutlook({
    today: TODAY,
    days: [
      { date: TODAY, demand: 8.5, temperature: 11.1 },
      { date: D1, demand: 10.1, temperature: null }, // no temperature: no forecast
    ],
    history: [],
  });
  assert.equal(out.rows[1].demand, null);
  assert.equal(out.rows[1].vsTodayPct, null);
  assert.equal(out.complete, false);
  assert.equal(out.total, 8.5);
  assert.equal(out.hist7Avg, null); // fewer than 7 comparable days
});

test("import balance: demand − production − storage = required net imports", () => {
  const { balance } = fixtureParts();
  near(balance.imports, 9.5, 1e-9);
  assert.deepEqual(
    balance.lines.map((l) => l.key),
    ["demand", "domestic", "storage", "imports"],
  );
  near(balance.lines.reduce((s, l) => (l.key === "imports" ? s : s + l.value), 0), 9.5, 1e-9);
  assert.equal(balance.lines.find((l) => l.key === "storage").badge, "ESTIMATED");
  near(balance.uncoveredAfterHu, 9.5 - 3.2, 1e-9);
  // booked capacity is reported separately and never subtracted as gas
  assert.equal(balance.huDayAheadBooked, 0.73);
});

test("import balance: no storage basis → not deducted, flagged unavailable; no nomination → no uncovered figure", () => {
  const b = importBalance({
    day: D1,
    demand: 10,
    domestic: 0.5,
    storage: null,
    storageBasis: "none",
    huNominated: null,
    huDayAheadBooked: null,
    huDayAheadStatus: "pending",
  });
  assert.equal(b.imports, 9.5);
  assert.equal(b.lines.find((l) => l.key === "storage").badge, "UNAVAILABLE");
  assert.equal(b.uncoveredAfterHu, null);
});

test("import curve: gross imports before storage, cumulative stops at a gap", () => {
  const { demand } = fixtureParts();
  const c = importCurve(demand.rows, 0.5);
  near(c[1].grossImports, 9.6, 1e-9);
  near(c[6].cumulative, 81.5 - 7 * 0.5, 1e-9);
  const gap = importCurve(
    [
      { date: "a", demand: 5 },
      { date: "b", demand: null },
      { date: "c", demand: 6 },
    ],
    0.5,
  );
  assert.equal(gap[1].cumulative, null);
  assert.equal(gap[2].cumulative, null);
});

test("delivered prices: ranked by delivered cost, diff vs cheapest, route change flagged", () => {
  const { delivered } = fixtureParts();
  assert.deepEqual(
    delivered.rows.map((r) => r.id),
    ["hu-rs-kkd1", "bg-rs-kalotina", "bg-rs-gastrans"],
  );
  assert.equal(delivered.rows[0].cheapest, true);
  near(delivered.rows[1].diff, 68.41 - 67.82, 1e-9);
  near(delivered.rows[2].diff, 72.14 - 67.82, 1e-9);
  assert.equal(delivered.day, TODAY);
  assert.deepEqual(delivered.cheapestChanged, {
    from: "BG → RS via Kalotina",
    to: "HU → RS via KKD1",
    fromDay: "2026-12-21",
  });
  // unpriced and unavailable routes are listed last, unranked
  const d = deliveredRanking(TODAY, [
    { id: "a", label: "A", hub: "BGH", commodity: null, commodityFinal: true, transport: 1, delivered: null, tariffStatus: "VERIFIED" },
    { id: "b", label: "B", hub: "BGH", commodity: 60, commodityFinal: false, transport: 1, delivered: 61, tariffStatus: "UNAVAILABLE" },
  ]);
  assert.ok(d.rows.every((r) => r.rank === null && !r.cheapest));
  assert.equal(d.cheapestChanged, null);
});

test("hub board: latest delivery day, provisional flag, spread vs TTF only on the same day", () => {
  const { hubs } = fixtureParts();
  const ttf = hubs.rows.find((r) => r.hub === "TTF");
  assert.equal(ttf.date, D1);
  assert.equal(ttf.price, 68.94);
  assert.equal(ttf.provisional, true);
  const ceegex = hubs.rows.find((r) => r.hub === "CEEGEX");
  assert.equal(ceegex.date, D1);
  near(ceegex.spreadTtf, ceegex.price - 68.94, 1e-9);
  assert.equal(hubs.rows.find((r) => r.hub === "HENEX").price, null);
  assert.ok(ceegex.spark.length === 7);
  const hb = hubs.spreads.find((s) => s.label.startsWith("CEEGEX − BGH"));
  near(hb.value, -1, 1e-9);
  // mismatched days: no spread
  const m = hubBoard(
    [
      { hub: "TTF", points: [{ date: "2026-12-22", price: 60, final: true }] },
      { hub: "BGH", points: [{ date: "2026-12-23", price: 61, final: true }] },
    ],
    "2026-12-23",
  );
  assert.equal(m.rows.find((r) => r.hub === "BGH").spreadTtf, null);
  assert.equal(m.spreads.length, 0);
});

test("flows: deviation, booked and utilisation %; zero flow kept as observed zero", () => {
  const { flows } = fixtureParts();
  const kkd2 = flows.find((f) => f.id === "kkd2");
  assert.equal(kkd2.flow, 0);
  assert.equal(kkd2.utilPct, 0);
  assert.equal(kkd2.bookedPct, null);
  const kkd1 = flows.find((f) => f.id === "kkd1");
  near(kkd1.utilPct, (3.3 / 3.5) * 100);
  near(flows.find((f) => f.id === "kireevo").dev, -1.8, 1e-9);
});

test("storage: Serbian total only when both sites are for the same gas day", () => {
  const { storage } = fixtureParts();
  assert.equal(storage.serbian.total, null); // 21 Dec vs 20 Dec
  const same = serbianStorage(
    storage.serbian.sites.map((s) => ({ ...s, date: "2026-12-20" })),
  );
  assert.deepEqual(same.total, { date: "2026-12-20", stock: 608 });
});

test("transit: collapsed to one row when both directions are materially below break-even", () => {
  const { transit } = fixtureParts();
  assert.equal(transit.collapsed, true);
  near(transit.rows[1].distance, 4.8, 1e-9);
  const near0 = transitView([{ label: "X", day: D1, spread: 5, breakEven: 5.5, netMargin: -0.5, spark: [] }]);
  assert.equal(near0.collapsed, false);
});

test("forecast quality: D+1 import expectation vs actual net inflow on the same gas day", () => {
  const { quality } = fixtureParts();
  assert.deepEqual(quality.latest, { day: FLOW_DAY, forecast: 10.8, actual: 9.0, error: 9.0 - 10.8 });
  near(quality.mae7, (1.8 + 0.3) / 2, 1e-9);
  near(quality.bias30, (-1.8 + 0.3) / 2, 1e-9);
  assert.equal(quality.n7, 2);
  // a forecast for a day after the last actual day is not scored; nothing → all null
  const q = forecastQuality([{ made_on: "2026-12-21", forecast_for: "2026-12-22", net_mcm: 9 }], () => 9, FLOW_DAY);
  assert.equal(q.latest, null);
  assert.equal(q.mae7, null);
});

test("signals: at most three, each with a number, critical warnings always shown, no duplicates", () => {
  const b = brief();
  const normal = b.signals.filter((s) => s.level !== "critical");
  assert.ok(normal.length <= 3);
  for (const s of normal) assert.match(s.text, /\d/);
  assert.equal(new Set(b.signals.map((s) => s.text)).size, b.signals.length);
  assert.ok(b.signals.some((s) => s.key === "cheapest-route"));
  // a critical warning is added on top of the three
  const p = fixtureParts();
  const withCritical = buildSignals({
    today: TODAY,
    demand: p.demand,
    balance: p.balance,
    delivered: p.delivered,
    flowDay: FLOW_DAY,
    net: p.net,
    flows: p.flows,
    quality: p.quality,
    storageWeekPp: null,
    transit: p.transit,
    critical: ["RBP day-ahead read failed for Kiskundorozsma 1."],
  });
  assert.equal(withCritical[0].level, "critical");
  assert.ok(withCritical.filter((s) => s.level !== "critical").length <= 3);
});

test("signals: nothing material → no filler", () => {
  const quiet = buildSignals({
    today: TODAY,
    demand: demandOutlook({
      today: TODAY,
      days: Array.from({ length: 7 }, (_, k) => ({ date: `2026-12-2${2 + k}`, demand: 9, temperature: 5 })),
      history: [],
    }),
    balance: importBalance({ day: D1, demand: 9, domestic: 0.5, storage: null, storageBasis: "none", huNominated: null, huDayAheadBooked: null, huDayAheadStatus: "pending" }),
    delivered: deliveredRanking(TODAY, []),
    flowDay: FLOW_DAY,
    net: { net: 9, avg7: 9.2, change: -0.2 },
    flows: [],
    quality: forecastQuality([], () => null, FLOW_DAY),
    storageWeekPp: { label: "EU storage", value: -0.5 },
    transit: transitView([]),
    critical: [],
  });
  assert.deepEqual(quiet, []);
});

test("subject line: D+1 demand with % vs today and TTF marked provisional", () => {
  assert.equal(brief().subject, "Serbia Gas | D+1 demand 10.1 ↑19% | TTF €68.94 prov.");
  assert.equal(
    subjectLine({ d1Demand: null, d1VsTodayPct: null, ttf: null, imports: 9.5 }),
    "Serbia Gas | D+1 imports 9.5",
  );
});

test("KPI cards: six, with their days and badges", () => {
  const b = brief();
  assert.equal(b.kpis.length, 6);
  const [demand, imports, ttf, net, cheapest, storage] = b.kpis;
  assert.equal(demand.value, 10.1);
  near(demand.delta, 1.6, 1e-9);
  assert.equal(demand.badge, "FORECAST");
  near(imports.value, 9.5, 1e-9);
  near(imports.delta, 0.5, 1e-9); // vs actual 9.0 on the flow day
  assert.equal(ttf.badge, "PROVISIONAL");
  assert.equal(net.value, 9.0);
  assert.equal(net.delta, -2.2);
  assert.match(net.label, /20 Dec/);
  assert.equal(cheapest.value, 67.82);
  assert.match(cheapest.sub, /KKD1/);
  assert.match(storage.label, /EU storage/);
});

test("sections: empty ones hidden, the rest numbered 1..n in fixed order", () => {
  const b = brief();
  assert.deepEqual(
    b.sections.map((s) => s.id),
    ["snapshot", "demand", "balance", "flows", "storage", "delivered", "hubs", "arbitrage"],
  );
  assert.deepEqual(
    b.sections.map((s) => s.n),
    [1, 2, 3, 4, 5, 6, 7, 8],
  );
  const v = visibleSections({ snapshot: true, bookings: false, demand: true, balance: false, delivered: true, hubs: false, flows: false, storage: false, arbitrage: false, news: true });
  assert.deepEqual(v.map((s) => [s.id, s.n]), [["snapshot", 1], ["demand", 2], ["delivered", 3], ["news", 4]]);
});

test("dates: publication, flow day, price day and demand period are kept apart", () => {
  const b = brief();
  assert.deepEqual(b.dates, {
    publication: TODAY,
    deliveryDay: D1,
    flowDay: FLOW_DAY,
    flowComplete: true,
    priceDay: D1,
    demandFrom: TODAY,
    demandTo: "2026-12-28",
  });
});

import { fixtureTracker } from "./fixtures/newsletter-brief-input.mjs";

test("bookings tracker: all default lines, booked values by day, totals count each link once", () => {
  const t = fixtureTracker();
  assert.equal(t.lines.length, 10);
  assert.equal(t.days.length, 8);
  const kkd1 = t.lines.find((l) => l.point === "Kiskundorozsma 1" && l.tso === "FGSZ");
  assert.deepEqual(kkd1.values, [0.73, 0.73, 0.73, 0.73, 0.73, 0.73, 0.73, null]);
  assert.equal(kkd1.direction, "HU→RS");
  assert.equal(kkd1.side, "HU");
  // order: Kireevo first; sides in flow order
  assert.equal(t.lines[0].point, "Kireevo");
  assert.equal(t.lines[0].tso, "Bulgartransgaz");
  assert.equal(t.lines.at(-1).point, "Serbia VP"); // as on the previous tracker: VP last
  assert.ok(Math.abs(t.totals[0] - (0.73 + 0.09 + 0.06)) < 1e-9);
  assert.equal(t.totals[7], 0);
  assert.equal(t.max, 0.73);
  assert.equal(t.d1Status, "pending");
});
