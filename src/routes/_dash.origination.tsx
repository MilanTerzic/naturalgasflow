import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { pageMetadata } from "@/lib/page-metadata";
import { Input } from "@/components/ui/input";
import { fetchRbpProductReserves } from "@/lib/data/rbp-bookings.functions";
import { fetchTariffFx } from "@/lib/data/fx.functions";
import { fetchPriceHistory } from "@/lib/data/arbitrage.functions";
import { CHARGE_BY_ID, GASTRANS_FUEL } from "@/lib/gas/tariffs/data";
import {
  ORIGINATION_ROUTES,
  capacityKey,
  computeOrigination,
  nextPeriods,
  reserveEurPerMwh,
  type OriginationHub,
  type ReservePrice,
} from "@/lib/gas/origination";

export const Route = createFileRoute("/_dash/origination")({
  head: () => ({
    meta: pageMetadata(
      "Origination pricing — Serbia Gas Dashboard",
      "Delivered-to-Serbia cost and offer price per import route for M+1 and Q+1, from hub forwards and RBP reserve prices.",
    ),
  }),
  component: OriginationPage,
});

const HOUR = 60 * 60 * 1000;
const belgradeToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Belgrade" }).format(new Date());
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const f2 = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? "—" : v.toFixed(2);
const monthName = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
const quarterName = (iso: string) =>
  `Q${Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1} ${iso.slice(0, 4)}`;

type Product = "Monthly" | "Quarterly";

function NumberField({
  label,
  value,
  onChange,
  step = 0.1,
  suffix,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  step?: number;
  suffix?: string;
}) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      {label}
      <div className="flex items-center gap-1">
        <Input
          type="number"
          step={step}
          value={Number.isFinite(value) ? value : ""}
          onChange={(e) => onChange(Number(e.target.value))}
          className="h-8 w-24 text-right tabular-nums"
        />
        {suffix && <span>{suffix}</span>}
      </div>
    </label>
  );
}

function OriginationPage() {
  const today = belgradeToday();
  const periods = nextPeriods(today);
  const [product, setProduct] = useState<Product>("Monthly");
  const period = product === "Monthly" ? periods.m1 : periods.q1;
  const periodLabel = product === "Monthly" ? monthName(period.from) : quarterName(period.from);
  const days = daysBetween(period.from, period.to);

  const [loadFactor, setLoadFactor] = useState(85);
  const [riskReserve, setRiskReserve] = useState(1.5);
  const [margin, setMargin] = useState(1.0);
  const [hubOverride, setHubOverride] = useState<Partial<Record<OriginationHub, number>>>({});

  const reservesQ = useQuery({
    queryKey: ["orig-reserves", product, period.from],
    queryFn: () => fetchRbpProductReserves({ data: { product, from: period.from } }),
    staleTime: 6 * HOUR,
  });
  // Quarterly products are not offered on every side; the month-ahead reserve fills a gap and
  // is labelled as such.
  const monthlyQ = useQuery({
    queryKey: ["orig-reserves", "Monthly", periods.m1.from],
    queryFn: () => fetchRbpProductReserves({ data: { product: "Monthly", from: periods.m1.from } }),
    staleTime: 6 * HOUR,
    enabled: product === "Quarterly",
  });
  const fxQ = useQuery({
    queryKey: ["tariff-fx", today],
    queryFn: () => fetchTariffFx({ data: { onOrBefore: today } }),
    staleTime: 6 * HOUR,
  });
  const historyQ = useQuery({
    queryKey: ["orig-history", addDays(today, -45)],
    queryFn: () => fetchPriceHistory({ data: { from: addDays(today, -45) } }),
    staleTime: HOUR,
  });
  const fx = fxQ.data?.fx ?? null;

  // Hub price for the period: latest month-ahead quote for the first delivery month (traded
  // the month before), else the latest day-ahead price as a stand-in, labelled.
  const hubAuto = useMemo(() => {
    const series = historyQ.data?.series;
    const out: Record<OriginationHub, { price: number | null; label: string }> = {
      BGH: { price: null, label: "no price" },
      CEEGEX: { price: null, label: "no price" },
    };
    if (!series) return out;
    const tradeMonth = addDays(period.from, -1).slice(0, 7);
    for (const hub of ["BGH", "CEEGEX"] as const) {
      const ma = (series[`${hub}_MA` as const] ?? []).filter(
        (p) => p.date.slice(0, 7) === tradeMonth,
      );
      const lastMa = ma[ma.length - 1];
      if (lastMa) {
        out[hub] = {
          price: lastMa.price,
          label: `${hub} month-ahead, traded ${lastMa.date}${product === "Quarterly" ? " (M+1 used for the quarter)" : ""}`,
        };
        continue;
      }
      const da = series[hub] ?? [];
      const lastDa = da[da.length - 1];
      if (lastDa)
        out[hub] = {
          price: lastDa.price,
          label: `${hub} day-ahead ${lastDa.date} (no forward quote stored)`,
        };
    }
    return out;
  }, [historyQ.data, period.from, product]);

  const reserves = useMemo(() => {
    const out: Record<string, ReservePrice> = {};
    const add = (list: typeof reservesQ.data, fallbackNote?: string, periodDays = days) => {
      for (const r of list?.reserves ?? []) {
        const key = capacityKey({ point: r.point, side: r.side, direction: r.direction });
        if (out[key]) continue;
        const p = reserveEurPerMwh({
          native: r.native,
          unit: r.unit,
          currency: r.currency,
          days: periodDays,
          rbpEurMwh: r.rbpEurMwh,
          rsdPerEur: fx?.rsdPerEur,
          hufPerEur: fx?.hufPerEur,
        });
        if (p) out[key] = fallbackNote ? { ...p, working: `${p.working} · ${fallbackNote}` } : p;
      }
    };
    add(reservesQ.data);
    if (product === "Quarterly")
      add(
        monthlyQ.data,
        "month-ahead reserve, no quarterly offer",
        daysBetween(periods.m1.from, periods.m1.to),
      );
    return out;
  }, [reservesQ.data, monthlyQ.data, fx, days, product, periods.m1.from, periods.m1.to]);

  const charges = useMemo(() => {
    const out: Record<string, { label: string; eurPerMwh: number | null }> = {};
    for (const id of ["btg-commodity", "btg-neutrality", "fgsz-volume-fee"]) {
      const c = CHARGE_BY_ID[id];
      if (!c) continue;
      const eur = c.currency === "EUR" ? c.value : fx?.hufPerEur ? c.value / fx.hufPerEur : null;
      out[id] = { label: `${c.operator} · ${c.label}`, eurPerMwh: eur };
    }
    return out;
  }, [fx]);

  const hubPrice: Record<OriginationHub, number | null> = {
    BGH: hubOverride.BGH ?? hubAuto.BGH.price,
    CEEGEX: hubOverride.CEEGEX ?? hubAuto.CEEGEX.price,
  };

  const results = ORIGINATION_ROUTES.map((route) =>
    computeOrigination(route, {
      hubPrice,
      reserves,
      charges,
      gastransFuel: GASTRANS_FUEL.x1,
      loadFactor: loadFactor / 100,
      riskReserve,
      margin,
    }),
  );
  const priced = results.filter((r) => r.offer != null).sort((a, b) => a.offer! - b.offer!);
  const best = priced[0] ?? null;
  const loading = reservesQ.isLoading || historyQ.isLoading || fxQ.isLoading;
  const warnings = [
    ...(reservesQ.data?.warnings ?? []),
    ...(fxQ.data?.error ? [fxQ.data.error] : []),
  ];

  return (
    <div className="space-y-4 p-3 sm:p-4">
      <section className="rounded-lg border bg-card p-3 shadow-sm sm:p-4">
        <h1 className="text-lg font-semibold">Origination pricing · gas delivered into Serbia</h1>
        <p className="mt-1 text-xs text-muted-foreground">
          Cost and offer price per import route for the next{" "}
          {product === "Monthly" ? "month" : "quarter"} ({periodLabel}). Cost = hub forward price +
          RBP reserve prices of that product on every side the gas crosses (÷ load factor) +
          Gastrans fuel in kind + flow charges. Offer = cost + risk reserve + margin. Reserve prices
          only: auction premiums, capacity availability and long-term contracts are not included.
        </p>

        <div className="mt-3 flex flex-wrap items-end gap-4">
          <div className="flex flex-col gap-1 text-xs text-muted-foreground">
            Product
            <div className="flex overflow-hidden rounded-md border">
              {(["Monthly", "Quarterly"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setProduct(p)}
                  className={`px-3 py-1.5 text-xs ${product === p ? "bg-primary text-primary-foreground" : "bg-background"}`}
                >
                  {p === "Monthly"
                    ? `M+1 · ${monthName(periods.m1.from)}`
                    : `Q+1 · ${quarterName(periods.q1.from)}`}
                </button>
              ))}
            </div>
          </div>
          <NumberField
            label="Load factor"
            value={loadFactor}
            onChange={setLoadFactor}
            step={5}
            suffix="%"
          />
          <NumberField
            label="Risk reserve"
            value={riskReserve}
            onChange={setRiskReserve}
            suffix="€/MWh"
          />
          <NumberField label="Margin" value={margin} onChange={setMargin} suffix="€/MWh" />
          {(["BGH", "CEEGEX"] as const).map((hub) => (
            <NumberField
              key={hub}
              label={`${hub} price (override)`}
              value={hubOverride[hub] ?? hubAuto[hub].price ?? Number.NaN}
              onChange={(v) =>
                setHubOverride((o) => ({ ...o, [hub]: Number.isFinite(v) ? v : undefined }))
              }
              suffix="€/MWh"
            />
          ))}
          {Object.keys(hubOverride).length > 0 && (
            <button type="button" className="text-xs underline" onClick={() => setHubOverride({})}>
              Reset hub prices
            </button>
          )}
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">
          Hub prices: BGH {hubOverride.BGH != null ? "entered manually" : hubAuto.BGH.label} ·
          CEEGEX {hubOverride.CEEGEX != null ? "entered manually" : hubAuto.CEEGEX.label}
          {fx
            ? ` · FX ${fx.date}: ${f2(fx.rsdPerEur)} RSD/EUR, ${f2(fx.hufPerEur)} HUF/EUR (BNR)`
            : ""}
        </p>
      </section>

      {loading && (
        <p className="text-sm text-muted-foreground">Loading RBP reserve prices and hub prices…</p>
      )}
      {warnings.length > 0 && (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
          {warnings.map((w) => (
            <div key={w}>⚠ {w}</div>
          ))}
        </div>
      )}

      <section className="rounded-lg border bg-card p-3 shadow-sm sm:p-4">
        <h2 className="text-sm font-semibold">Routes · {periodLabel} · €/MWh</h2>
        {best && (
          <p className="mt-1 text-sm">
            Cheapest route: <span className="font-semibold">{best.route.label}</span> · cost{" "}
            {f2(best.cost)} · offer <span className="font-semibold">{f2(best.offer)}</span> €/MWh
          </p>
        )}
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[640px] text-xs">
            <thead className="text-[10px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="py-1 text-left">Route</th>
                <th className="py-1 text-right">Hub</th>
                <th className="py-1 text-right">Capacity</th>
                <th className="py-1 text-right">Fuel</th>
                <th className="py-1 text-right">Charges</th>
                <th className="py-1 text-right">Cost (floor)</th>
                <th className="py-1 text-right">Offer</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {results.map((r) => (
                <tr
                  key={r.route.id}
                  className={`border-t ${best?.route.id === r.route.id ? "bg-primary/5" : ""}`}
                >
                  <td className="py-1.5 pr-2">
                    <div className="font-medium">{r.route.label}</div>
                    {r.missing.length > 0 && (
                      <div className="text-[10px] text-amber-700">
                        No {product.toLowerCase()} reserve price on RBP: {r.missing.join(", ")}
                      </div>
                    )}
                  </td>
                  <td className="py-1.5 text-right">{f2(r.hubPrice)}</td>
                  <td className="py-1.5 text-right">{f2(r.capacity)}</td>
                  <td className="py-1.5 text-right">{f2(r.fuel)}</td>
                  <td className="py-1.5 text-right">{f2(r.charges)}</td>
                  <td className="py-1.5 text-right font-medium">{f2(r.cost)}</td>
                  <td className="py-1.5 text-right font-semibold">{f2(r.offer)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-lg border bg-card p-3 shadow-sm sm:p-4">
        <h2 className="text-sm font-semibold">Cost legs and workings</h2>
        <div className="mt-2 grid gap-3 lg:grid-cols-3">
          {results.map((r) => (
            <div key={r.route.id} className="rounded-md border p-2">
              <div className="text-xs font-medium">{r.route.label}</div>
              <table className="mt-1 w-full text-[11px]">
                <tbody className="tabular-nums">
                  {r.legs.map((l) => (
                    <tr key={l.label} className="border-t align-top">
                      <td className="py-1 pr-2">
                        {l.label}
                        <div className="text-[10px] text-muted-foreground">{l.working}</div>
                      </td>
                      <td className="py-1 text-right">{f2(l.eurPerMwh)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">
          Capacity is paid on the booking whether gas flows or not, so its cost per MWh delivered is
          the reserve price at full use divided by the load factor. Reserve prices are read from the
          RBP auctions of the product (RBP's own €/MWh where given, otherwise the TSO's price spread
          over the period and converted at the BNR fixing). Gastrans fuel X1{" "}
          {(GASTRANS_FUEL.x1 * 100).toFixed(2)}% is valued at the hub price.
        </p>
      </section>
    </div>
  );
}
