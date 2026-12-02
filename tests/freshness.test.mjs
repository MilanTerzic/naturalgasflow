import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assessSource,
  compressRuns,
  issueCount,
  sortByConcern,
} from "../src/lib/health/freshness.ts";

const base = {
  id: "alloc-kalotina",
  label: "Kalotina allocation",
  group: "Flows",
  expectedFrom: "2026-11-25",
  lagDays: 1,
};

test("on time when the latest day equals today minus the publication delay", () => {
  const h = assessSource(
    { ...base, observedDays: ["2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01"] },
    "2026-12-02",
  );
  assert.equal(h.status, "ok");
  assert.equal(h.latestDay, "2026-12-01");
  assert.equal(h.daysBehind, 0);
  assert.deepEqual(h.missingDays, []);
});

test("late when publication trails the usual delay; the tail is not counted as gaps", () => {
  const h = assessSource(
    { ...base, observedDays: ["2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28"] },
    "2026-12-02",
  );
  assert.equal(h.status, "late");
  assert.equal(h.daysBehind, 3);
  assert.deepEqual(h.missingDays, []);
});

test("holes before the latest day are reported as missing days", () => {
  const h = assessSource(
    { ...base, observedDays: ["2026-11-25", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01"] },
    "2026-12-02",
  );
  assert.equal(h.status, "gaps");
  assert.deepEqual(h.missingDays, ["2026-11-26", "2026-11-27"]);
  assert.deepEqual(compressRuns(h.missingDays), ["2026-11-26–2026-11-27"]);
});

test("no data is an error, a fallback is flagged, unavailable stays distinct", () => {
  assert.equal(assessSource({ ...base, observedDays: [], error: "HTTP 502" }, "2026-12-02").status, "error");
  assert.equal(
    assessSource(
      { ...base, observedDays: ["2026-11-30", "2026-12-01"], expectedFrom: "2026-11-30", fallback: "Stale cache" },
      "2026-12-02",
    ).status,
    "fallback",
  );
  assert.equal(
    assessSource({ ...base, observedDays: [], unavailable: "AGSI key not configured" }, "2026-12-02").status,
    "unavailable",
  );
});

test("forecast sources use a negative lag (published ahead)", () => {
  const h = assessSource(
    { ...base, lagDays: -2, expectedFrom: "2026-12-01", observedDays: ["2026-12-01", "2026-12-02", "2026-12-03"] },
    "2026-12-02",
  );
  assert.equal(h.expectedLatestDay, "2026-12-04");
  assert.equal(h.status, "late");
  assert.equal(h.daysBehind, 1);
});

test("compressRuns and ordering by concern", () => {
  assert.deepEqual(compressRuns(["2026-11-03", "2026-11-05", "2026-11-06", "2026-11-07"]), [
    "2026-11-03",
    "2026-11-05–2026-11-07",
  ]);
  const ok = assessSource({ ...base, expectedFrom: "2026-12-01", observedDays: ["2026-12-01"] }, "2026-12-02");
  const bad = assessSource({ ...base, id: "x", observedDays: [], error: "down" }, "2026-12-02");
  assert.equal(sortByConcern([ok, bad])[0].id, "x");
  assert.equal(issueCount([ok, bad]), 1);
});

test("a source's own schedule-aware status overrides the day-count rule", () => {
  const h = assessSource(
    { ...base, lagDays: 0, expectedFrom: "2026-11-28", observedDays: ["2026-11-28"], statusOverride: "ok" },
    "2026-12-01",
  );
  assert.equal(h.status, "ok");
  assert.equal(h.latestDay, "2026-11-28");
});
