import { test } from "node:test";
import assert from "node:assert/strict";
import {
  fundamentalRow,
  priceRead,
  readTally,
  technicalRows,
  trendOf,
  windowMean,
} from "../src/lib/gas/outlook.ts";

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
const day = (i) => new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10);

test("window mean uses only days with values and refuses thin windows", () => {
  const obs = [
    { date: "2026-11-01", value: 10 },
    { date: "2026-11-02", value: null },
    { date: "2026-11-03", value: 14 },
  ];
  assert.deepEqual(windowMean(obs, "2026-11-01", "2026-11-03", 2), { mean: 12, days: 2 });
  assert.equal(windowMean(obs, "2026-11-01", "2026-11-03", 3).mean, null);
});

test("price read follows polarity and threshold", () => {
  assert.equal(priceRead(1.2, 1, 0.5), "supportive"); // more demand
  assert.equal(priceRead(1.2, -1, 0.5), "bearish"); // warmer weather
  assert.equal(priceRead(0.2, 1, 0.5), "neutral");
  assert.equal(priceRead(null, 1, 0.5), null);
  assert.equal(priceRead(2, null, 0.5), null); // no clear price link
});

test("fundamental row compares two windows and leaves gaps missing", () => {
  const obs = Array.from({ length: 14 }, (_, i) => ({ date: day(i), value: i < 7 ? 10 : 12 }));
  const row = fundamentalRow({
    id: "demand",
    label: "Serbian demand",
    unit: "mcm/d",
    obs,
    previous: [day(0), day(6)],
    recent: [day(7), day(13)],
    recentLabel: "this week",
    previousLabel: "last week",
    polarity: 1,
    threshold: 0.3,
    why: "",
  });
  close(row.change, 2);
  assert.equal(row.read, "supportive");
  const empty = fundamentalRow({ ...row, obs: [], previous: [day(0), day(6)], recent: [day(7), day(13)], polarity: 1, threshold: 0.3 });
  assert.equal(empty.change, null);
  assert.equal(empty.read, null);
  assert.deepEqual(readTally([row, empty]), { supportive: 1, bearish: 0, neutral: 0, missing: 1 });
});

test("technical rows compute averages on trading days, then cut the window", () => {
  const prices = Array.from({ length: 60 }, (_, i) => ({ date: day(i), price: 30 + i * 0.1, final: true }));
  const rows = technicalRows(prices, day(40));
  assert.equal(rows[0].date, day(40));
  // SMA20 at index 40 is the mean of prices 21..40.
  close(rows[0].sma20, 30 + 3.05);
  assert.equal(technicalRows(prices, day(0))[18].sma20, null);
  assert.equal(trendOf(rows[rows.length - 1]), "uptrend");
  assert.equal(trendOf(technicalRows(prices.slice(0, 30), day(0)).pop()), "insufficient");
});
