import { useMemo, useState } from "react";
import type { RouteResult } from "@/lib/gas/arbitrage";
import {
  MATRIX_HUBS,
  atUtilisation,
  breakEvenUtilisation,
  costWaterfall,
  spreadMatrix,
  type MatrixHub,
} from "@/lib/gas/arb/economics";
import type { DailyPrice } from "@/lib/gas/arb/series";
import { cn } from "@/lib/utils";
import { n2, pct, sgn, toneOf } from "./format";

const UTILISATIONS = [1, 0.75, 0.5, 0.25] as const;

/** Buy-hub rows × sell-hub columns for one delivery day. */
export function HubSpreadGrid({
  deliveryDay,
  series,
  routes,
}: {
  deliveryDay: string;
  series: Record<MatrixHub, DailyPrice[]>;
  routes: RouteResult[];
}) {
  const m = useMemo(() => spreadMatrix(deliveryDay, series, routes), [deliveryDay, series, routes]);
  const cell = (buy: MatrixHub, sell: MatrixHub) =>
    m.cells.find((c) => c.buy === buy && c.sell === sell);
  const missing = m.quotes.filter((q) => q.price === null);

  return (
    <section className="rounded-lg border bg-card p-3 shadow-sm sm:p-4">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">Hub spreads · delivery day {deliveryDay}</h3>
        <p className="text-xs text-muted-foreground">
          Sell price − buy price, €/MWh, day-ahead on both sides. <b>Net</b> deducts transport where
          a route through Serbia is costed (BGH ↔ CEEGEX).
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[22rem] text-xs">
          <thead className="text-[10px] uppercase tracking-wide text-muted-foreground">
            <tr className="border-b">
              <th className="px-2 py-1.5 text-left font-medium">Buy ↓ · Sell →</th>
              {MATRIX_HUBS.map((h) => (
                <th key={h} className="px-2 py-1.5 text-right font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {MATRIX_HUBS.map((buy) => {
              const q = m.quotes.find((x) => x.hub === buy)!;
              return (
                <tr key={buy} className="border-b last:border-b-0">
                  <th className="px-2 py-1.5 text-left font-medium">
                    {buy}
                    <span className="ml-1 font-normal tabular-nums text-muted-foreground">
                      {n2(q.price)}
                      {q.price !== null && !q.final && <span className="text-[9px]"> p</span>}
                    </span>
                  </th>
                  {MATRIX_HUBS.map((sell) => {
                    if (sell === buy)
                      return (
                        <td key={sell} className="px-2 py-1.5 text-right text-muted-foreground">
                          ·
                        </td>
                      );
                    const c = cell(buy, sell)!;
                    return (
                      <td key={sell} className="px-2 py-1.5 text-right tabular-nums">
                        <div className={toneOf(c.gross)}>{sgn(c.gross)}</div>
                        {c.routeId && (
                          <div
                            className={cn("text-[10px] font-semibold", toneOf(c.net))}
                            title={`${c.routeShort}: transport ${n2(c.transport)} €/MWh at full use`}
                          >
                            net {sgn(c.net)}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">
        CEGH and TTF have no costed route through Serbia, so only the gross spread is shown for
        them: it tells you where gas is cheap, not whether moving it pays.
        {missing.length > 0 && (
          <>
            {" "}
            No {deliveryDay} price for{" "}
            {missing.map((q) => `${q.hub} (latest ${q.latestDate ?? "none"})`).join(", ")}; those
            cells are left empty rather than using another day&apos;s price.
          </>
        )}{" "}
        &ldquo;p&rdquo; = provisional price.
      </p>
    </section>
  );
}

/** One route, walked from buy price to net margin, at a chosen capacity utilisation. */
export function TradeEconomics({ routes }: { routes: RouteResult[] }) {
  const [routeId, setRouteId] = useState(routes[0]?.route.id ?? "");
  const [u, setU] = useState<number>(1);
  const r = routes.find((x) => x.route.id === routeId) ?? routes[0];
  if (!r) return null;

  const steps = costWaterfall(r, u);
  const eco = atUtilisation(r, u);
  const beU = r.route.destination ? breakEvenUtilisation(r) : null;
  const costSteps = steps.filter((s) => s.kind === "capacity" || s.kind === "fuel" || s.kind === "charge");
  const maxCost = Math.max(0.01, ...costSteps.map((s) => s.value ?? 0));

  return (
    <section className="rounded-lg border bg-card p-3 shadow-sm sm:p-4">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Trade economics · delivery day {r.deliveryDay}</h3>
          <p className="text-xs text-muted-foreground">
            From buy price to net margin, every cost leg with its source working. €/MWh moved.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs">
            <span className="sr-only">Route</span>
            <select
              value={r.route.id}
              onChange={(e) => setRouteId(e.target.value)}
              className="h-8 rounded-md border bg-background px-2 text-xs"
            >
              {routes.map((x) => (
                <option key={x.route.id} value={x.route.id}>
                  {x.route.short}
                </option>
              ))}
            </select>
          </label>
          <div className="inline-flex overflow-hidden rounded-md border" role="group" aria-label="Capacity utilisation">
            {UTILISATIONS.map((x) => (
              <button
                key={x}
                type="button"
                onClick={() => setU(x)}
                className={cn(
                  "h-8 px-2 text-xs tabular-nums",
                  u === x ? "bg-primary/10 font-semibold text-primary" : "text-muted-foreground hover:bg-accent",
                )}
                aria-pressed={u === x}
              >
                {pct(x)}
              </button>
            ))}
          </div>
        </div>
      </div>

      <ol className="space-y-1 text-xs">
        {steps.map((s, i) => {
          const isCost = s.kind === "capacity" || s.kind === "fuel" || s.kind === "charge";
          const strong = s.kind === "buy" || s.kind === "delivered" || s.kind === "sell" || s.kind === "net";
          return (
            <li
              key={i}
              className={cn(
                "grid grid-cols-[minmax(0,1fr)_5rem] items-center gap-2 rounded px-2 py-1 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_5rem]",
                strong && "bg-muted/40 font-medium",
              )}
              title={s.working}
            >
              <span className="min-w-0 truncate">
                {isCost && <span className="text-muted-foreground">+ </span>}
                {s.operator && <span className="text-muted-foreground">{s.operator} · </span>}
                {s.label}
              </span>
              <span className="hidden sm:block" aria-hidden="true">
                {isCost && s.value !== null && (
                  <span
                    className={cn(
                      "block h-2 rounded",
                      s.kind === "capacity" ? "bg-sky-500/70" : s.kind === "fuel" ? "bg-amber-500/70" : "bg-violet-500/70",
                    )}
                    style={{ width: `${Math.max(2, (s.value / maxCost) * 100)}%` }}
                  />
                )}
              </span>
              <span className={cn("text-right tabular-nums", s.kind === "net" && toneOf(s.value))}>
                {s.kind === "net" ? sgn(s.value) : n2(s.value)}
              </span>
            </li>
          );
        })}
      </ol>

      <div className="mt-3 grid gap-2 text-xs sm:grid-cols-3">
        <div className="rounded-md border px-2 py-1.5">
          <div className="text-muted-foreground">Transport at {pct(u)} utilisation</div>
          <div className="font-semibold tabular-nums">{n2(eco.transportCost)} €/MWh</div>
          <div className="text-[11px] text-muted-foreground">
            capacity {n2(eco.capacityCost)} · fuel {n2(eco.fuelCost)} · flow charges {n2(eco.otherFees)}
          </div>
        </div>
        <div className="rounded-md border px-2 py-1.5">
          <div className="text-muted-foreground">
            {r.route.destination ? "Net margin" : "Delivered into Serbia"}
          </div>
          <div className={cn("font-semibold tabular-nums", r.route.destination && toneOf(eco.netMargin))}>
            {r.route.destination ? sgn(eco.netMargin) : n2(eco.delivered)} €/MWh
          </div>
          <div className="text-[11px] text-muted-foreground">
            gross spread {r.route.destination ? sgn(r.gross) : "— (no Serbian hub price)"}
          </div>
        </div>
        <div className="rounded-md border px-2 py-1.5">
          <div className="text-muted-foreground">Break-even utilisation</div>
          <div className="font-semibold tabular-nums">
            {r.route.destination ? (beU === null ? "never" : pct(beU)) : "—"}
          </div>
          <div className="text-[11px] text-muted-foreground">
            {r.route.destination
              ? beU === null
                ? "the spread does not cover transport even at full use"
                : "lowest share of booked capacity that must flow to cover its cost"
              : "applies to transit routes with a sell hub"}
          </div>
        </div>
      </div>

      <p className="mt-2 text-[11px] text-muted-foreground">
        Capacity is paid on the booking whether or not gas flows, so its cost per MWh moved rises as
        utilisation falls; fuel and flow charges are paid only on gas moved. Capacity prices are
        reserve prices for <b>daily</b> firm products; monthly, quarterly and yearly products carry
        different multipliers that are not yet in the tariff data, and auction premiums and
        availability are not checked. {r.route.note && <span className="text-amber-700">{r.route.note}</span>}
      </p>
    </section>
  );
}
