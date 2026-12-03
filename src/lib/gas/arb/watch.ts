// Early-warning signals for the regional arbitrage section and the newsletter alerts: the
// day-ahead net-margin threshold alone stays silent while the market is moving towards a
// trade. These flag (1) a change of the cheapest route into Serbia, (2) a transit route
// closing in fast or sitting near break-even, (3) the 7-day outlook giving a real chance
// of a window. Pure; relative imports only (unit-tested). Same tariffs and engine as the
// table (computeAll), applied to stored day-ahead prices of earlier delivery days.

import { computeAll, SIGNAL_THRESHOLD, type RouteResult } from "../arbitrage";
import type { FxRates } from "../tariffs/convert";

export interface WatchAlert {
  level: "high" | "watch";
  text: string;
}

export interface PriceDay {
  date: string;
  bgh: number;
  ceegex: number;
}

/** A transit route this close below break-even (EUR/MWh) is worth watching. */
export const NEAR_BREAKEVEN = 2;
/** Net-margin improvement over `MOMENTUM_OBS` observations that counts as closing in. */
export const MOMENTUM_MOVE = 3;
export const MOMENTUM_OBS = 5;
/** Outlook probability of a window that is flagged. */
export const OUTLOOK_P = 0.3;

const f2 = (v: number) => v.toFixed(2);
const sg = (v: number) => `${v > 0 ? "+" : "−"}${Math.abs(v).toFixed(2)}`;

function resultsFor(day: PriceDay, fx: FxRates | null): RouteResult[] {
  const p = (price: number) => [{ date: day.date, price, final: true }];
  return computeAll(day.date, { BGH: p(day.bgh), CEEGEX: p(day.ceegex) }, fx);
}

function cheapestLanded(results: RouteResult[]) {
  return (
    results
      .filter((r) => r.route.destination === null && r.delivered !== null)
      .sort((a, b) => a.delivered! - b.delivered!)[0] ?? null
  );
}

/** Origin hub of the cheapest landed route (BG or HU supply). */
const side = (r: RouteResult) => r.route.origin;

export function arbitrageWatch(input: {
  today: RouteResult[];
  /** Stored BGH/CEEGEX day-ahead prices, ascending; days on or after today's delivery are ignored. */
  history: PriceDay[];
  fx: FxRates | null;
  peakBgHu?: { date: string; p: number } | null;
  peakHuBg?: { date: string; p: number } | null;
}): WatchAlert[] {
  const out: WatchAlert[] = [];
  const day = input.today[0]?.deliveryDay;
  if (!day) return out;
  const past = input.history.filter((h) => h.date < day);

  // 1 · Cheapest supply into Serbia changed origin (BG ↔ HU) since the previous delivery day.
  const now = cheapestLanded(input.today);
  const prevDay = past[past.length - 1];
  if (now && prevDay) {
    const before = cheapestLanded(resultsFor(prevDay, input.fx));
    if (before && side(before) !== side(now)) {
      const runnerUp = input.today
        .filter(
          (r) => r.route.destination === null && r.delivered !== null && side(r) !== side(now),
        )
        .sort((a, b) => a.delivered! - b.delivered!)[0];
      out.push({
        level: "high",
        text:
          `Cheapest supply into Serbia switched to ${now.route.short}: €${f2(now.delivered!)}/MWh for ${day}` +
          (runnerUp ? ` vs ${runnerUp.route.short} €${f2(runnerUp.delivered!)}` : "") +
          ` (was ${before.route.short} on ${prevDay.date}).`,
      });
    } else if (now) {
      const other = input.today
        .filter(
          (r) => r.route.destination === null && r.delivered !== null && side(r) !== side(now),
        )
        .sort((a, b) => a.delivered! - b.delivered!)[0];
      if (other && other.delivered! - now.delivered! < 0.5)
        out.push({
          level: "watch",
          text: `HU and BG supply into Serbia near parity for ${day}: ${now.route.short} €${f2(now.delivered!)} vs ${other.route.short} €${f2(other.delivered!)}/MWh.`,
        });
    }
  }

  // 2 · Transit routes: closing in fast, or near break-even (but not yet open).
  const base = past.length >= MOMENTUM_OBS ? past[past.length - MOMENTUM_OBS] : null;
  const baseResults = base ? resultsFor(base, input.fx) : [];
  for (const r of input.today) {
    if (!r.route.destination || r.netMargin === null || r.status === "UNAVAILABLE") continue;
    // A margin built on a price still trading (BGH running VWAP) can flip before the close.
    const prov = r.provisional ? " (price not final yet)" : "";
    if (r.netMargin >= SIGNAL_THRESHOLD) continue; // already an "Arbitrage open" alert
    const then = baseResults.find((b) => b.route.id === r.route.id)?.netMargin ?? null;
    const move = then === null ? null : r.netMargin - then;
    if (move !== null && move >= MOMENTUM_MOVE)
      out.push({
        level: "watch",
        text: `${r.route.short} closing in: net ${sg(r.netMargin)} €/MWh for ${day}, ${sg(move)} vs ${base!.date}${prov}.`,
      });
    else if (r.netMargin > -NEAR_BREAKEVEN)
      out.push({
        level: "watch",
        text:
          r.netMargin > 0
            ? `${r.route.short} marginally open: net ${sg(r.netMargin)} €/MWh for ${day}, below the €${SIGNAL_THRESHOLD}/MWh signal threshold${prov}.`
            : `${r.route.short} near break-even: net ${sg(r.netMargin)} €/MWh for ${day}${prov}.`,
      });
  }

  // 3 · Outlook: a real chance of a window within the forecast horizon.
  for (const [dir, pk] of [
    ["BG→HU", input.peakBgHu],
    ["HU→BG", input.peakHuBg],
  ] as const)
    if (pk && pk.p >= OUTLOOK_P)
      out.push({
        level: "watch",
        text: `${dir} window probability ${Math.round(pk.p * 100)}% for ${pk.date} (7-day spread outlook).`,
      });

  return out;
}
