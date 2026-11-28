import { test } from "node:test";
import assert from "node:assert/strict";
import { computeAll } from "../src/lib/gas/arbitrage.ts";
import { arbitrageWatch } from "../src/lib/gas/arb/watch.ts";

const fx = {
  date: "2026-11-25",
  hufPerEur: 5.3428 / 0.014326,
  rsdPerEur: 5.3428 / 0.0454,
  source: "BNR",
};
const at = (date, bgh, ceegex) =>
  computeAll(
    date,
    { BGH: [{ date, price: bgh, final: true }], CEEGEX: [{ date, price: ceegex, final: true }] },
    fx,
  );
const hist = (rows) => rows.map(([date, bgh, ceegex]) => ({ date, bgh, ceegex }));

test("cheapest route into Serbia switching from BG to HU is a high alert", () => {
  const a = arbitrageWatch({
    today: at("2026-11-27", 86.3, 85.67),
    history: hist([["2026-11-26", 83.26, 85.75]]),
    fx,
  });
  const sw = a.find((x) => x.text.startsWith("Cheapest supply into Serbia switched"));
  assert.ok(sw, JSON.stringify(a));
  assert.equal(sw.level, "high");
  assert.match(sw.text, /HU→RS via KKD1: €87\.34/);
  assert.match(sw.text, /was BG→RS via Kalotina on 2026-11-26/);
});

test("transit route closing in fast is flagged; the future and today's own day are ignored", () => {
  const a = arbitrageWatch({
    today: at("2026-11-27", 86.3, 85.67),
    history: hist([
      ["2026-11-22", 80.9, 85.92],
      ["2026-11-23", 75.1, 78.69],
      ["2026-11-24", 78, 84],
      ["2026-11-25", 81.96, 86.11],
      ["2026-11-26", 83.26, 85.75],
      ["2026-11-27", 10, 10],
      ["2026-11-28", 10, 10],
    ]),
    fx,
  });
  const c = a.find((x) => x.text.startsWith("HU→BG via Gastrans reverse closing in"));
  assert.ok(c, JSON.stringify(a));
  assert.match(c.text, /vs 2026-11-22/);
});

test("quiet market gives no signals; open arbitrage is left to the main alert", () => {
  const quiet = arbitrageWatch({
    today: at("2026-11-26", 80, 84),
    history: hist([["2026-11-25", 80, 84]]),
    fx,
  });
  assert.deepEqual(quiet, []);
  const open = arbitrageWatch({
    today: at("2026-11-26", 78.9, 87.5),
    history: hist([["2026-11-25", 78.9, 87.5]]),
    fx,
  });
  assert.ok(!open.some((x) => x.text.startsWith("BG→HU via Gastrans")), JSON.stringify(open));
});

test("near break-even and outlook probability", () => {
  const a = arbitrageWatch({
    today: at("2026-11-26", 80, 85.2),
    history: hist([["2026-11-25", 80, 85.2]]),
    fx,
    peakBgHu: { date: "2026-11-29", p: 0.42 },
    peakHuBg: { date: "2026-11-28", p: 0.05 },
  });
  assert.ok(
    a.some((x) => /^BG→HU via Gastrans near break-even: net −/.test(x.text)),
    JSON.stringify(a),
  );
  assert.ok(
    a.some((x) => x.text === "BG→HU window probability 42% for 2026-11-29 (7-day spread outlook)."),
  );
  assert.ok(!a.some((x) => x.text.startsWith("HU→BG window")));
});
