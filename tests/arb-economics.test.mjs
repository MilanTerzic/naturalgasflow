import { test } from "node:test";
import assert from "node:assert/strict";
import { computeAll } from "../src/lib/gas/arbitrage.ts";
import {
  atUtilisation,
  breakEvenUtilisation,
  costWaterfall,
  spreadMatrix,
} from "../src/lib/gas/arb/economics.ts";

const fx = { date: "2026-11-24", hufPerEur: 385, rsdPerEur: 117.2, source: "test" };
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
const DAY = "2026-11-26";
const p = (date, price) => ({ date, price, final: true });

const routes = computeAll(DAY, { BGH: [p(DAY, 30)], CEEGEX: [p(DAY, 36)] }, fx);
const bgHu = routes.find((r) => r.route.id === "bg-rs-hu");

test("spread grid: same-day prices only, net only where a Serbian route is costed", () => {
  const m = spreadMatrix(
    DAY,
    {
      TTF: [p(DAY, 31)],
      CEGH: [p("2026-11-25", 33)], // no price for the delivery day
      CEEGEX: [p(DAY, 36)],
      BGH: [p(DAY, 30)],
    },
    routes,
  );
  const cell = (buy, sell) => m.cells.find((c) => c.buy === buy && c.sell === sell);
  assert.equal(m.cells.length, 12);
  close(cell("BGH", "CEEGEX").gross, 6);
  assert.equal(cell("BGH", "CEEGEX").routeId, "bg-rs-hu");
  close(cell("BGH", "CEEGEX").net, 6 - bgHu.transportCost);
  close(cell("CEEGEX", "BGH").gross, -6);
  assert.equal(cell("CEEGEX", "BGH").routeId, "hu-rs-bg");
  close(cell("TTF", "CEEGEX").gross, 5);
  assert.equal(cell("TTF", "CEEGEX").net, null); // no costed route
  // CEGH has no price for the delivery day: gross is missing, not yesterday's.
  assert.equal(cell("CEGH", "BGH").gross, null);
  assert.equal(m.quotes.find((q) => q.hub === "CEGH").latestDate, "2026-11-25");
});

test("utilisation scales capacity only; fuel and flow charges are per MWh moved", () => {
  const full = atUtilisation(bgHu, 1);
  close(full.transportCost, bgHu.transportCost);
  close(full.netMargin, bgHu.netMargin);
  const half = atUtilisation(bgHu, 0.5);
  close(half.capacityCost, bgHu.capacityCost * 2);
  close(half.fuelCost, bgHu.fuelCost);
  close(half.otherFees, bgHu.otherFees);
  close(half.netMargin, bgHu.netMargin - bgHu.capacityCost);
  assert.throws(() => atUtilisation(bgHu, 0));
});

test("break-even utilisation is where net margin reaches zero", () => {
  // Transport BG→HU is ~6.01 EUR/MWh at full use, so a 6 EUR spread never breaks even
  // and an 8 EUR spread breaks even below full utilisation.
  assert.equal(breakEvenUtilisation(bgHu), null);
  const wide = computeAll(DAY, { BGH: [p(DAY, 30)], CEEGEX: [p(DAY, 38)] }, fx).find(
    (r) => r.route.id === "bg-rs-hu",
  );
  const u = breakEvenUtilisation(wide);
  assert.ok(u !== null && u > 0 && u < 1);
  close(atUtilisation(wide, u).netMargin, 0, 1e-9);
  // A route whose spread does not even cover fuel and fees never breaks even.
  const flat = computeAll(DAY, { BGH: [p(DAY, 30)], CEEGEX: [p(DAY, 30)] }, fx);
  assert.equal(breakEvenUtilisation(flat.find((r) => r.route.id === "bg-rs-hu")), null);
});

test("cost waterfall runs from buy price through each leg to net margin", () => {
  const steps = costWaterfall(bgHu);
  assert.equal(steps[0].kind, "buy");
  close(steps[0].value, 30);
  const delivered = steps.find((s) => s.kind === "delivered");
  close(delivered.value, bgHu.delivered);
  const net = steps.find((s) => s.kind === "net");
  close(net.value, bgHu.netMargin);
  assert.equal(steps.filter((s) => s.kind === "capacity").length, 4);
  // Serbia-delivery routes stop at the delivered cost (no Serbian hub price).
  const kal = costWaterfall(routes.find((r) => r.route.id === "bg-rs-kalotina"));
  assert.equal(kal[kal.length - 1].kind, "delivered");
});
