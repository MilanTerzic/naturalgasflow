import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NEWSLETTER_SECTIONS,
  changeItems,
  sectionLabel,
  sectionNumber,
  whatChanged,
} from "../src/lib/newsletter/headline.ts";

const base = {
  net: { value: 9.2, change: 0.3 },
  demand: { today: 12.0, d1: 12.2 },
  prices: [
    { hub: "TTF", from: 30.0, to: 30.4 },
    { hub: "BGH", from: 33.0, to: null },
  ],
  storage: { label: "EU storage", changeWeek: -0.8 },
  highAlerts: 0,
};

test("section numbers are fixed by position", () => {
  assert.equal(sectionNumber("glance"), 1);
  assert.equal(sectionNumber("prices"), 7);
  assert.equal(sectionNumber("storage"), 12);
  assert.equal(sectionNumber("gas-to-power"), NEWSLETTER_SECTIONS.length);
  assert.equal(sectionNumber("nope"), null);
  assert.equal(sectionLabel("prices"), "§7 Day-ahead hub prices");
  assert.equal(sectionLabel("nope", "Other"), "Other");
});

test("quiet day says so only when flows and a price were computable", () => {
  assert.equal(whatChanged(base), "No big moves in flows, demand or prices.");
  assert.equal(whatChanged({ ...base, net: { value: null, change: null } }), null);
  assert.equal(whatChanged({ ...base, net: { value: null, change: null }, highAlerts: 2 }), "2 high alerts.");
});

test("largest notable moves lead, missing values are skipped", () => {
  const busy = {
    ...base,
    net: { value: 7.1, change: -2.4 },
    prices: [
      { hub: "TTF", from: 30, to: 31.5 },
      { hub: "BGH", from: 33, to: null },
    ],
    highAlerts: 1,
  };
  const items = changeItems(busy);
  assert.equal(items[0].key, "net");
  assert.ok(!items.some((c) => c.key === "price-BGH"));
  assert.equal(
    whatChanged(busy),
    "1 high alert · Net into Serbia −2.4 mcm/d vs 7-day average (7.1); TTF +€1.50 day on day (€31.50).",
  );
});
