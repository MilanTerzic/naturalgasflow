import { test } from "node:test";
import assert from "node:assert/strict";
import {
  gasBurnMcm,
  gasToPowerAhead,
  gasToPowerRows,
  recentMean,
} from "../src/lib/gas/gas-to-power.ts";
import { parseEntsoeXml } from "../src/lib/gas/entsoe-generation.ts";

test("gas burn converts electricity at the assumed efficiency", () => {
  // 10.55 GWh of electricity at 50% needs 21.1 GWh of gas = 2 mcm.
  assert.ok(Math.abs(gasBurnMcm(10.55, 0.5) - 2) < 1e-12);
});

test("today is left out and days without data stay missing", () => {
  const rows = gasToPowerRows(
    ["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"],
    "2026-12-02",
    { "2026-11-29": 5.275, "2026-12-01": 0, "2026-12-02": 1 },
  );
  assert.deepEqual(
    rows.map((r) => r.date),
    ["2026-11-29", "2026-11-30", "2026-12-01"],
  );
  assert.equal(rows[1].generationGwh, null);
  assert.equal(rows[1].gasBurnMcm, null);
  assert.equal(rows[2].gasBurnMcm, 0); // a published zero is a real zero
  const m = recentMean(rows, 7);
  assert.equal(m.days, 2);
  assert.ok(Math.abs(m.burnMcm - 0.5) < 1e-12);
  assert.equal(recentMean(rows.slice(1, 2), 7), null);
});

const xml = (start, end, points) =>
  `<Period><timeInterval><start>${start}</start><end>${end}</end></timeInterval><resolution>PT60M</resolution>${points
    .map(([p, q]) => `<Point><position>${p}</position><quantity>${q}</quantity></Point>`)
    .join("")}</Period>`;

test("a part-published day is estimated and tomorrow holds it", () => {
  // 8 hours: 5 h at 100 MW, then 200 MW (positions 7-8 repeat position 6).
  const p = parseEntsoeXml(
    xml("2026-12-03T00:00Z", "2026-12-03T08:00Z", [
      [1, 100],
      [6, 200],
    ]),
  );
  assert.equal(p.data["2026-12-03"], 1.1);
  assert.deepEqual(p.coverage["2026-12-03"], { hours: 8, tailMw: 200 });
  const [t, f] = gasToPowerAhead("2026-12-03", p.data, p.coverage);
  assert.ok(Math.abs(t.generationGwh - (1.1 + (16 * 200) / 1000)) < 1e-9);
  assert.equal(f.date, "2026-12-04");
  assert.equal(f.generationGwh, t.generationGwh);
});

test("too few hours: today stays empty and tomorrow holds yesterday", () => {
  const data = { "2026-12-02": 4.5, "2026-12-03": 0.4 };
  const [t, f] = gasToPowerAhead("2026-12-03", data, { "2026-12-03": { hours: 2, tailMw: 200 } });
  assert.equal(t.gasBurnMcm, null);
  assert.equal(f.generationGwh, 4.5);
  assert.equal(gasToPowerAhead("2026-12-03", {}, {})[1].gasBurnMcm, null);
});
