import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aggregateByDay, parseRbpRow, rbpUnit, toMcmPerDay } from "../src/lib/rbp/bookings.ts";

// Rows taken from a real RBP CapacityAuctions export (Oct 2026), mapped to API field names.
const rows = JSON.parse(
  readFileSync(new URL("./fixtures/rbp-export-sample.json", import.meta.url), "utf8"),
);
const near = (a, b, tol = 0.001) => assert.ok(Math.abs(a - b) <= tol, `${a} ≈ ${b}`);

test("units come from the price unit: Gastrans kWh/h, Transportgas kWh/d", () => {
  assert.equal(rbpUnit({ reservePriceUnitEntryTSO: "kWh/h/day" }), "kWh/h");
  assert.equal(rbpUnit({ reservePriceUnitExitTSO: "kWh/d/month" }), "kWh/d");
  assert.equal(rbpUnit({}), null); // unknown unit: skipped, not guessed
  near(toMcmPerDay(270000, "kWh/h"), (270000 * 24) / 10.55e6);
  near(toMcmPerDay(4393000, "kWh/d"), 4393000 / 10.55e6);
});

test("real export: Kireevo day-ahead and Horgoš monthly allocations", () => {
  const parsed = rows.map(parseRbpRow).filter(Boolean);
  const kz = parsed.find((a) => a.auctionCode === "68441233-RBP");
  assert.equal(kz.unit, "kWh/h");
  near(kz.allocatedMcm, 0.6142); // 270 000 kWh/h
  near(kz.offeredMcm, 3.9266); // 1 726 071 kWh/h
  const kkd2 = parsed.find((a) => a.point === "Kiskundorozsma 2" && a.product === "Monthly");
  near(kkd2.allocatedMcm, 2.3295); // 1 024 022 kWh/h
  assert.equal(kkd2.from, "2026-10-01");
  assert.equal(kkd2.to, "2026-11-01");
  const kal = parsed.find((a) => a.point.startsWith("Kalotina"));
  assert.equal(kal.unit, "kWh/d");
});

test("aggregation: monthly covers every day, day-ahead only its day; no allocation ≠ zero", () => {
  const allocs = [
    { point: "P", product: "Monthly", from: "2026-10-01", to: "2026-11-01", allocatedMcm: 2 },
    { point: "P", product: "Day ahead", from: "2026-10-08", to: "2026-10-09", allocatedMcm: 0.5 },
    { point: "P", product: "Yearly", from: "2026-10-01", to: "2027-10-01", allocatedMcm: 1 },
    { point: "P", product: "Monthly", from: "2026-10-01", to: "2026-11-01", allocatedMcm: null },
  ];
  const { days, unpublished } = aggregateByDay(allocs, "2026-10-07", "2026-10-10");
  assert.deepEqual(
    days.map((d) => d.total),
    [3, 3.5, 3],
  );
  assert.equal(days[1].byProduct["Day ahead"], 0.5);
  assert.equal(unpublished, 1);
});

import {
  BOOKING_TRACKER_LINES,
  bookingSide,
  bookingTotals,
  dailyBookings,
  dayAheadStatus,
  addMonths,
  isMonthlyAuctionDay,
  monthlyBookings,
  dayAheadWithFailures,
  withRetry,
  rbpDirection,
  RBP_KKD1,
} from "../src/lib/rbp/bookings.ts";

const da = (o) => ({
  auctionCode: "a",
  point: RBP_KKD1,
  product: "Day ahead",
  status: "Closed",
  from: "2026-12-07",
  to: "2026-12-08",
  exitTso: "FGSZ Zrt.",
  entryTso: "Transportgas Srbija doo",
  offeringTso: "FGSZ.TSO",
  unit: "kWh/h",
  offeredMcm: 13.4,
  allocatedMcm: 4.59,
  ...o,
});

test("KKD1: FGSZ HU-exit day-ahead bookings are tracked as HU→RS flow", () => {
  const list = dailyBookings([da({})], ["2026-12-07"]);
  assert.equal(list.length, 1);
  assert.equal(list[0].tso, "FGSZ");
  assert.equal(list[0].direction, "HU→RS (flow)");
  assert.equal(
    rbpDirection(da({ exitTso: "Transportgas Srbija doo", entryTso: "FGSZ Zrt." })).reverse,
    true,
  );
});

test("KKD2: Gastrans and FGSZ sides are separate lines; the total counts the larger side once", () => {
  const kkd2 = {
    point: "Kiskundorozsma 2",
    exitTso: "Gastrans d.o.o. Novi Sad",
    entryTso: "FGSZ Zrt.",
  };
  const list = dailyBookings(
    [
      da({ ...kkd2, offeringTso: "FGSZ.TSO", allocatedMcm: 0.86 }),
      da({
        ...kkd2,
        offeringTso: "Gastrans d.o.o. Novi Sad",
        auctionCode: "b",
        allocatedMcm: 0.68,
      }),
    ],
    ["2026-12-07"],
  );
  assert.deepEqual(list.map((b) => [b.tso, b.direction]).sort(), [
    ["FGSZ", "RS→HU (flow)"],
    ["Gastrans", "RS→HU (flow)"],
  ]);
  assert.deepEqual(bookingTotals(list, ["2026-12-07"]), [0.86]);
});

test("Kalotina and Kireevo: Bulgartransgaz (BG side) and Serbian side both tracked", () => {
  const kal = {
    point: "Kalotina (BG)/Dimitrovgrad (RS)",
    exitTso: "Bulgartransgaz EAD",
    entryTso: "Transportgas Srbija doo",
    allocatedMcm: 0.4,
  };
  const kir = {
    point: "Kireevo (BG) / Zaychar (RS)",
    exitTso: "Gastrans d.o.o. Novi Sad",
    entryTso: "Bulgartransgaz EAD",
    allocatedMcm: 0.01,
  };
  const list = dailyBookings(
    [
      da({ ...kal, offeringTso: "BULGARTRANSGAZ EAD" }),
      da({ ...kal, offeringTso: "Transportgas Srbija doo", auctionCode: "b" }),
      da({ ...kir, offeringTso: "BULGARTRANSGAZ EAD", auctionCode: "c" }),
      da({ ...kir, offeringTso: "Gastrans d.o.o. Novi Sad", auctionCode: "d" }),
    ],
    ["2026-12-07"],
  );
  const kalLines = list.filter((b) => b.point.startsWith("Kalotina"));
  assert.deepEqual(kalLines.map((b) => b.tso).sort(), ["Bulgartransgaz", "Transportgas Srbija"]);
  assert.ok(kalLines.every((b) => b.direction === "BG→RS (flow)"));
  assert.equal(bookingSide("Bulgartransgaz", kal.point), "BG");
  assert.equal(bookingSide("Transportgas Srbija", kal.point), "RS");
  assert.ok(list.filter((b) => b.point.startsWith("Kireevo")).every((b) => b.reverse));
  assert.deepEqual(bookingTotals(list, ["2026-12-07"]), [0.41]);
});

test("fixed tracker lines cover every Serbian point's flow direction on both sides", () => {
  const pts = new Set(BOOKING_TRACKER_LINES.map((l) => l.point));
  assert.equal(pts.size, 5);
  for (const p of pts) assert.equal(BOOKING_TRACKER_LINES.filter((l) => l.point === p).length, 2);
});

test("D+1 day-ahead results are final only when yesterday's auction set is all closed", () => {
  const row = (day, status, code) => ({
    productType: "Day ahead",
    status,
    auctionCode: code,
    offeringTSO: "X",
    capacityValidFromUTC: `${day}T05:00:00`,
  });
  const prev = [
    row("2026-12-07", "Closed", "1"),
    row("2026-12-07", "Closed", "2"),
    row("2026-12-07", "Cancelled", "3"),
  ];
  assert.equal(dayAheadStatus(prev, "2026-12-08").final, false); // nothing for D+1 yet
  // first round closed, second round not listed yet
  assert.equal(
    dayAheadStatus(
      [...prev, row("2026-12-08", "Closed", "4"), row("2026-12-08", "Cancelled", "5")],
      "2026-12-08",
    ).final,
    false,
  );
  // second round open
  assert.equal(
    dayAheadStatus(
      [
        ...prev,
        row("2026-12-08", "Closed", "4"),
        row("2026-12-08", "Cancelled", "5"),
        row("2026-12-08", "Open", "6"),
      ],
      "2026-12-08",
    ).final,
    false,
  );
  const done = dayAheadStatus(
    [
      ...prev,
      row("2026-12-08", "Closed", "4"),
      row("2026-12-08", "Cancelled", "5"),
      row("2026-12-08", "Closed", "6"),
    ],
    "2026-12-08",
  );
  assert.deepEqual([done.done, done.pending, done.expected, done.final], [3, 0, 3, true]);
  // monthly products never count
  assert.equal(
    dayAheadStatus([{ ...row("2026-12-08", "Closed", "m"), productType: "Monthly" }], "2026-12-08")
      .final,
    false,
  );
});

import { aggregatePointByDay } from "../src/lib/rbp/bookings.ts";

test("capacity table: both sides of a border count once (larger side), directions add up", () => {
  const m = (o) => ({
    auctionCode: o.c,
    point: "Kireevo (BG) / Zaychar (RS)",
    product: "Monthly",
    status: "Closed",
    from: "2026-12-01",
    to: "2027-01-01",
    exitTso: "Bulgartransgaz EAD",
    entryTso: "Gastrans d.o.o. Novi Sad",
    unit: "kWh/d",
    offeredMcm: 10,
    ...o,
  });
  const { days } = aggregatePointByDay(
    [
      m({ c: "g", offeringTso: "Gastrans d.o.o. Novi Sad", allocatedMcm: 2.281 }),
      m({ c: "b", offeringTso: "BULGARTRANSGAZ EAD", allocatedMcm: 2.766 }),
      m({
        c: "r",
        offeringTso: "Gastrans d.o.o. Novi Sad",
        exitTso: "Gastrans d.o.o. Novi Sad",
        entryTso: "Bulgartransgaz EAD",
        product: "Day ahead",
        from: "2026-12-21",
        to: "2026-12-22",
        allocatedMcm: 0.01,
      }),
    ],
    "2026-12-21",
    "2026-12-22",
  );
  assert.equal(days[0].byProduct.Monthly, 2.766);
  assert.equal(days[0].total, 2.776);
});

import { auctionDayResults } from "../src/lib/rbp/bookings.ts";

test("monthly auction day: results per point, direction and side; nothing on other days", () => {
  const base = {
    productType: "Monthly",
    status: "Closed",
    openingTimeUTC: "2026-12-21T08:00:00",
    capacityValidFromUTC: "2027-01-01T05:00:00",
    capacityValidToUTC: "2027-02-01T05:00:00",
    instrument: "2026/2027 JAN",
    networkPointName: "Kiskundorozsma 2",
    exitTSOName: "Gastrans d.o.o. Novi Sad",
    entryTSOName: "FGSZ Zrt.",
    reservePriceUnitExitTSO: "kWh/h/month",
    reservePriceUnitEntryTSO: "kWh/h/month",
  };
  const rows = [
    {
      ...base,
      auctionCode: "1",
      offeringTSO: "FGSZ.TSO",
      offeredCapacity: 1116185,
      unitsAllocated: 670000,
      allocatedClearingUnitPriceEntryTso: 165.234828,
      reservePriceEntryTSO: 165.234828,
      reservePriceEurMWh: 0.603,
    },
    {
      ...base,
      auctionCode: "2",
      offeringTSO: "Gastrans d.o.o. Novi Sad",
      offeredCapacity: 1024023,
      reservePriceExitTSO: 0.78,
      reservePriceEurMWh: 1.048,
    },
    {
      ...base,
      auctionCode: "3",
      offeringTSO: "FGSZ.TSO",
      openingTimeUTC: "2026-11-16T08:00:00",
      unitsAllocated: 5,
    },
  ];
  const res = auctionDayResults(rows, "2026-12-21");
  assert.equal(res.length, 2);
  const fgsz = res.find((r) => r.tso === "FGSZ");
  assert.equal(fgsz.direction, "RS→HU (flow)");
  assert.equal(fgsz.side, "HU");
  assert.equal(fgsz.allocatedMcm, +((670000 * 24) / 10.55e6).toFixed(4));
  assert.equal(fgsz.premiumPct, 0);
  const gt = res.find((r) => r.tso === "Gastrans");
  assert.equal(gt.allocatedMcm, 0);
  assert.equal(gt.premiumPct, null);
  assert.deepEqual(auctionDayResults(rows, "2026-12-22"), []);
});

import { productReserves } from "../src/lib/rbp/bookings.ts";

test("product reserves: per point, side and direction; cancelled rows ignored", () => {
  const row = (o) => ({
    productType: "Monthly",
    status: "Closed",
    capacityValidFromUTC: "2027-01-01T05:00:00",
    capacityValidToUTC: "2027-02-01T05:00:00",
    networkPointName: "Serbia Virtual Point Gastrans",
    exitTSOName: "Gastrans d.o.o. Novi Sad",
    entryTSOName: "Transportgas Srbija doo",
    offeredCapacity: 1,
    ...o,
  });
  const res = productReserves(
    [
      row({
        auctionCode: "1",
        offeringTSO: "Transportgas Srbija doo",
        reservePriceEntryTSO: 2.2184,
        currencyEntryTSO: "RSD",
        reservePriceUnitEntryTSO: "kWh/d/month",
        reservePriceUnitExitTSO: "kWh/d/month",
      }),
      row({
        auctionCode: "2",
        offeringTSO: "Gastrans d.o.o. Novi Sad",
        reservePriceExitTSO: 0.48,
        currencyExitTSO: "EUR",
        reservePriceEurMWh: 0.645,
        reservePriceUnitExitTSO: "kWh/h/month",
        reservePriceUnitEntryTSO: "kWh/h/month",
      }),
      row({
        auctionCode: "3",
        offeringTSO: "Gastrans d.o.o. Novi Sad",
        status: "Cancelled",
        reservePriceExitTSO: 9,
        reservePriceUnitExitTSO: "kWh/h/month",
        reservePriceUnitEntryTSO: "kWh/h/month",
      }),
    ],
    "Monthly",
    "2027-01-01",
  );
  assert.equal(res.length, 2);
  const tg = res.find((r) => r.side === "Transportgas Srbija");
  assert.deepEqual(
    [tg.native, tg.currency, tg.direction],
    [2.2184, "RSD", "Gastrans→Transportgas (flow)"],
  );
  assert.equal(res.find((r) => r.side === "Gastrans").rbpEurMwh, 0.645);
});

// ------------------------------------------------------------------ monthly bookings

test("monthly auction day is the third Monday", () => {
  assert.equal(isMonthlyAuctionDay("2026-12-21"), true); // Jan 2027 auction
  assert.equal(isMonthlyAuctionDay("2026-12-14"), false); // second Monday
  assert.equal(isMonthlyAuctionDay("2026-12-22"), false);
  assert.equal(isMonthlyAuctionDay("2027-01-18"), true);
  assert.equal(addMonths("2026-12", 1), "2027-01");
  assert.equal(addMonths("2026-12", 2), "2027-02");
});

test("monthly bookings: only booked borders, both months, next month state", () => {
  const m = (over) => ({
    productType: "Monthly",
    status: "Closed",
    capacityValidFromUTC: "2026-12-01T05:00:00",
    capacityValidToUTC: "2027-01-01T05:00:00",
    reservePriceUnitExitTSO: "kWh/h/month",
    exitTSOName: "FGSZ Zrt.",
    entryTSOName: "Transportgas Srbija doo",
    offeringTSO: "FGSZ.TSO",
    networkPointName: RBP_KKD1,
    ...over,
  });
  const rows = [
    m({ auctionCode: "1", unitsAllocated: 320000, offeredCapacity: 640000, reservePriceExitTSO: 1, allocatedClearingUnitPriceExitTso: 1 }),
    m({
      auctionCode: "2",
      unitsAllocated: 160000,
      offeredCapacity: 220000,
      capacityValidFromUTC: "2027-01-01T05:00:00",
      reservePriceExitTSO: 1,
      allocatedClearingUnitPriceExitTso: 1.1,
    }),
    // same line, second auction with nothing booked: its offer still counts
    m({ auctionCode: "2b", offeredCapacity: 100000, capacityValidFromUTC: "2027-01-01T05:00:00" }),
    // Kalotina auction closed with nothing allocated: left out
    m({
      auctionCode: "3",
      networkPointName: "Kalotina (BG)/Dimitrovgrad (RS)",
      exitTSOName: "Bulgartransgaz EAD",
      offeringTSO: "Transportgas Srbija doo",
      reservePriceUnitExitTSO: null,
      reservePriceUnitEntryTSO: "kWh/d/month",
      unitsAllocated: undefined,
      capacityValidFromUTC: "2027-01-01T05:00:00",
    }),
    // day-ahead rows are ignored
    m({ auctionCode: "4", productType: "Day ahead", unitsAllocated: 999999 }),
  ];
  const { lines, state } = monthlyBookings(rows, ["2026-12", "2027-01"]);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].tso, "FGSZ");
  assert.equal(lines[0].direction, "HU→RS (flow)");
  near(lines[0].byMonth["2026-12"], (320000 * 24) / 10.55e6);
  near(lines[0].byMonth["2027-01"], (160000 * 24) / 10.55e6);
  assert.equal(lines[0].premiumByMonth["2027-01"], 10);
  assert.equal(lines[0].premiumByMonth["2026-12"], 0);
  assert.deepEqual(state["2027-01"], { done: 3, pending: 0 });
  near(lines[0].offeredByMonth["2026-12"], (640000 * 24) / 10.55e6);
  near(lines[0].offeredByMonth["2027-01"], (320000 * 24) / 10.55e6);
});

test("monthly bookings: next month still open is pending, not booked", () => {
  const { lines, state } = monthlyBookings(
    [
      {
        auctionCode: "9",
        productType: "Monthly",
        status: "Open",
        networkPointName: RBP_KKD1,
        capacityValidFromUTC: "2027-01-01T05:00:00",
        offeringTSO: "FGSZ.TSO",
      },
    ],
    ["2026-12", "2027-01"],
  );
  assert.equal(lines.length, 0);
  assert.deepEqual(state["2027-01"], { done: 0, pending: 1 });
});

// ------------------------------------------------------------------ RBP read failures

test("D+1 is not final while a point's day-ahead read failed", () => {
  const ok = { day: "2026-12-22", done: 4, pending: 0, expected: 4, final: true };
  assert.equal(dayAheadWithFailures(ok, []).final, true);
  const partial = dayAheadWithFailures(ok, ["Kiskundorozsma 1 (HU / RS)"]);
  assert.equal(partial.final, false);
  assert.deepEqual(partial.failedPoints, ["Kiskundorozsma 1 (HU / RS)"]);
  // a pending status stays pending
  assert.equal(dayAheadWithFailures({ ...ok, final: false }, []).final, false);
});

test("withRetry retries a failing RBP read and returns the first success", async () => {
  let calls = 0;
  const v = await withRetry(
    async () => {
      calls++;
      if (calls < 3) throw new Error("HTTP 503");
      return "rows";
    },
    2,
    0,
  );
  assert.equal(v, "rows");
  assert.equal(calls, 3);
});

test("withRetry gives up after the last retry and rethrows the error", async () => {
  let calls = 0;
  await assert.rejects(
    withRetry(
      async () => {
        calls++;
        throw new Error("timeout");
      },
      2,
      0,
    ),
    /timeout/,
  );
  assert.equal(calls, 3);
});
