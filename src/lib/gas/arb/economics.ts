// Trade economics laid out step by step: the four-hub spread grid, the cost breakdown from
// buy price to net margin, and what capacity costs per MWh moved when booked capacity is not
// fully used. Pure; relative imports only (unit-tested in tests/arb-economics.test.mjs).
// Missing prices stay null; nothing is carried over from another day.

import type { RouteResult } from "../arbitrage";
import type { DailyPrice } from "./series";

export const MATRIX_HUBS = ["TTF", "CEGH", "CEEGEX", "BGH"] as const;
export type MatrixHub = (typeof MATRIX_HUBS)[number];

export interface HubQuote {
  hub: MatrixHub;
  /** Price for exactly the delivery day, EUR/MWh; null when the hub has none for that day. */
  price: number | null;
  final: boolean;
  /** Latest day the hub has a price for (shown when the delivery day is missing). */
  latestDate: string | null;
}

export interface SpreadCell {
  buy: MatrixHub;
  sell: MatrixHub;
  /** Sell − buy, EUR/MWh; null when either price is missing for the day. */
  gross: number | null;
  /** Route via Serbia whose transport is costed, if any. */
  routeId: string | null;
  routeShort: string | null;
  transport: number | null;
  /** Gross − transport for costed routes. */
  net: number | null;
}

export interface SpreadMatrix {
  deliveryDay: string;
  quotes: HubQuote[];
  cells: SpreadCell[];
}

export function hubQuote(hub: MatrixHub, series: DailyPrice[], day: string): HubQuote {
  const exact = series.find((p) => p.date === day) ?? null;
  const latest = series.reduce<string | null>((m, p) => (m === null || p.date > m ? p.date : m), null);
  return { hub, price: exact ? exact.price : null, final: exact ? exact.final : false, latestDate: latest };
}

/**
 * Every ordered hub pair for one delivery day. Net figures exist only where a route through
 * Serbia is costed (BGH ↔ CEEGEX); other pairs show the gross spread alone.
 */
export function spreadMatrix(
  deliveryDay: string,
  series: Record<MatrixHub, DailyPrice[]>,
  routes: RouteResult[],
): SpreadMatrix {
  const quotes = MATRIX_HUBS.map((h) => hubQuote(h, series[h] ?? [], deliveryDay));
  const byHub = new Map(quotes.map((q) => [q.hub, q]));
  const cells: SpreadCell[] = [];
  for (const buy of MATRIX_HUBS) {
    for (const sell of MATRIX_HUBS) {
      if (buy === sell) continue;
      const b = byHub.get(buy)!.price;
      const s = byHub.get(sell)!.price;
      const gross = b !== null && s !== null ? s - b : null;
      const route =
        routes.find(
          (r) => r.deliveryDay === deliveryDay && r.route.origin === buy && r.route.destination === sell,
        ) ?? null;
      const transport = route?.transportCost ?? null;
      cells.push({
        buy,
        sell,
        gross,
        routeId: route?.route.id ?? null,
        routeShort: route?.route.short ?? null,
        transport,
        net: gross !== null && transport !== null ? gross - transport : null,
      });
    }
  }
  return { deliveryDay, quotes, cells };
}

export interface UtilisedEconomics {
  utilisation: number;
  /** Capacity cost per MWh actually moved: booked capacity is paid whether or not gas flows. */
  capacityCost: number | null;
  /** Fuel and flow charges are paid only on gas moved, so they do not change. */
  fuelCost: number | null;
  otherFees: number | null;
  transportCost: number | null;
  delivered: number | null;
  netMargin: number | null;
}

/**
 * Route economics when only `utilisation` (0–1] of the booked capacity flows. Capacity is a
 * fixed cost on the booking, so per MWh moved it scales by 1 / utilisation.
 */
export function atUtilisation(r: RouteResult, utilisation: number): UtilisedEconomics {
  if (!(utilisation > 0 && utilisation <= 1)) throw new Error("utilisation must be in (0, 1]");
  const capacityCost = r.capacityCost === null ? null : r.capacityCost / utilisation;
  const transportCost =
    capacityCost === null || r.fuelCost === null || r.otherFees === null
      ? null
      : capacityCost + r.fuelCost + r.otherFees;
  const delivered = r.origin && transportCost !== null ? r.origin.price + transportCost : null;
  const netMargin = r.destination && delivered !== null ? r.destination.price - delivered : null;
  return {
    utilisation,
    capacityCost,
    fuelCost: r.fuelCost,
    otherFees: r.otherFees,
    transportCost,
    delivered,
    netMargin,
  };
}

/** Lowest utilisation at which the route still breaks even, or null when it never does. */
export function breakEvenUtilisation(r: RouteResult): number | null {
  if (!r.origin || !r.destination || r.capacityCost === null) return null;
  if (r.fuelCost === null || r.otherFees === null) return null;
  const room = r.destination.price - r.origin.price - r.fuelCost - r.otherFees;
  if (room <= 0) return null;
  if (r.capacityCost === 0) return 0;
  const u = r.capacityCost / room;
  return u <= 1 ? u : null;
}

export interface WaterfallStep {
  label: string;
  operator: string | null;
  kind: "buy" | "capacity" | "fuel" | "charge" | "delivered" | "sell" | "net";
  /** EUR/MWh; costs are positive amounts added to the buy price. */
  value: number | null;
  /** Running delivered cost after this step (buy and cost steps only). */
  running: number | null;
  working?: string;
}

/** Buy price, each cost leg, delivered cost, sell price and net margin, in order. */
export function costWaterfall(r: RouteResult, utilisation = 1): WaterfallStep[] {
  const steps: WaterfallStep[] = [];
  let running: number | null = r.origin ? r.origin.price : null;
  steps.push({
    label: `Buy at ${r.route.origin}`,
    operator: null,
    kind: "buy",
    value: r.origin ? r.origin.price : null,
    running,
  });
  for (const l of r.legs) {
    const value =
      l.eurPerMwh === null ? null : l.kind === "capacity" ? l.eurPerMwh / utilisation : l.eurPerMwh;
    running = running === null || value === null ? null : running + value;
    steps.push({
      label: l.label,
      operator: l.operator,
      kind: l.kind,
      value,
      running,
      working:
        l.kind === "capacity" && utilisation !== 1
          ? `${l.working}; ÷ ${(utilisation * 100).toFixed(0)}% utilisation`
          : l.working,
    });
  }
  steps.push({
    label: r.route.destination ? "Delivered cost" : "Delivered into Serbia",
    operator: null,
    kind: "delivered",
    value: running,
    running,
  });
  if (r.route.destination) {
    const sell = r.destination ? r.destination.price : null;
    steps.push({ label: `Sell at ${r.route.destination}`, operator: null, kind: "sell", value: sell, running: null });
    steps.push({
      label: "Net margin",
      operator: null,
      kind: "net",
      value: sell !== null && running !== null ? sell - running : null,
      running: null,
    });
  }
  return steps;
}
