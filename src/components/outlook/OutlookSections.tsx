import { useMemo } from "react";
import {
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { technicalScore, technicalSignals } from "@/lib/gas/arb/ta";
import {
  readTally,
  technicalRows,
  trendOf,
  type FundamentalRow,
  type PricePointLike,
  type PriceRead,
} from "@/lib/gas/outlook";
import { cn } from "@/lib/utils";
import { n2, sgn, toneOf } from "@/components/arbitrage/format";

const READ_LABEL: Record<PriceRead, string> = {
  supportive: "Supportive",
  bearish: "Bearish",
  neutral: "Neutral",
};
const READ_CLASS: Record<PriceRead, string> = {
  supportive: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  bearish: "bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200",
  neutral: "bg-muted text-muted-foreground",
};

export function FundamentalsBoard({ rows }: { rows: FundamentalRow[] }) {
  const t = readTally(rows);
  return (
    <section className="rounded-lg border bg-card p-3 shadow-sm sm:p-4">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">Fundamentals · what changed</h3>
        <p className="text-xs text-muted-foreground">
          {t.supportive} supportive · {t.bearish} bearish · {t.neutral} neutral
          {t.missing ? ` · ${t.missing} without enough data` : ""}
        </p>
      </div>
      <ul className="divide-y text-xs">
        {rows.map((r) => (
          <li
            key={r.id}
            className="grid gap-1 py-2 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_5.5rem] sm:items-center sm:gap-3"
          >
            <div className="min-w-0">
              <div className="font-medium">{r.label}</div>
              <div className="text-[11px] text-muted-foreground">{r.why}</div>
            </div>
            <div className="tabular-nums">
              <span className="text-muted-foreground">{r.recentLabel}: </span>
              {n2(r.recent.mean)} {r.unit}
              {r.recent.mean !== null && r.recent.days > 0 && (
                <span className="text-muted-foreground"> ({r.recent.days} d)</span>
              )}
              <div className="text-muted-foreground">
                {r.previousLabel}: {n2(r.previous.mean)}
                {r.previous.mean !== null && ` (${r.previous.days} d)`}
              </div>
            </div>
            <div className="tabular-nums">
              <span className="text-muted-foreground">Change </span>
              <span className="font-semibold">{sgn(r.change)}</span> {r.change !== null && r.unit}
              {r.change === null && (
                <div className="text-[11px] text-amber-700 dark:text-amber-300">
                  Not enough days with data
                </div>
              )}
            </div>
            <div>
              {r.read ? (
                <span className={cn("inline-block rounded px-2 py-0.5 text-[11px] font-medium", READ_CLASS[r.read])}>
                  {READ_LABEL[r.read]}
                </span>
              ) : (
                <span className="text-[11px] text-muted-foreground">{r.change === null ? "—" : "Context"}</span>
              )}
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-muted-foreground">
        &ldquo;Supportive&rdquo; means the change usually pushes regional hub prices up (colder, more
        demand, storage drawing below normal, TTF higher); &ldquo;bearish&rdquo; the opposite. It is a
        directional read of each driver on its own, not a price forecast. Averages use only days
        with published data.
      </p>
    </section>
  );
}

const AXIS = { fontSize: 11, fill: "var(--muted-foreground)" };

export function TechnicalChart({ prices, fromDate }: { prices: PricePointLike[]; fromDate: string }) {
  const rows = useMemo(() => technicalRows(prices, fromDate), [prices, fromDate]);
  if (rows.length < 5)
    return (
      <p className="p-4 text-xs text-muted-foreground">
        Not enough stored day-ahead prices for this hub to chart.
      </p>
    );
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid stroke="var(--border)" vertical={false} />
        <XAxis dataKey="date" tick={AXIS} minTickGap={40} />
        <YAxis tick={AXIS} width={44} domain={["auto", "auto"]} />
        <Tooltip
          contentStyle={{ fontSize: 12, borderRadius: 8 }}
          formatter={(v: number, name: string) => [Number.isFinite(v) ? `${v.toFixed(2)} €/MWh` : "—", name]}
        />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        <Line dataKey="upper" name="Upper band" stroke="var(--muted-foreground)" strokeOpacity={0.5} strokeDasharray="3 3" dot={false} strokeWidth={1} />
        <Line dataKey="lower" name="Lower band" stroke="var(--muted-foreground)" strokeOpacity={0.5} strokeDasharray="3 3" dot={false} strokeWidth={1} />
        <Line dataKey="sma50" name="SMA50" stroke="var(--chart-3)" dot={false} strokeWidth={1.3} />
        <Line dataKey="sma20" name="SMA20" stroke="var(--chart-2)" dot={false} strokeWidth={1.3} />
        <Line dataKey="price" name="Day-ahead" stroke="var(--chart-1)" dot={false} strokeWidth={1.8} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

const TREND_LABEL = {
  uptrend: "Uptrend: price above SMA20, SMA20 above SMA50",
  downtrend: "Downtrend: price below SMA20, SMA20 below SMA50",
  range: "Range: price and averages not aligned",
  insufficient: "Needs 50 trading days for the trend read",
} as const;

export function TechnicalReadout({ prices }: { prices: PricePointLike[] }) {
  const sorted = useMemo(() => [...prices].sort((a, b) => a.date.localeCompare(b.date)), [prices]);
  const xs = sorted.map((p) => p.price);
  const signals = technicalSignals(xs);
  const score = technicalScore(signals);
  const lastRow = technicalRows(sorted, sorted[sorted.length - 1]?.date ?? "").pop();
  const trend = trendOf(lastRow);
  const arrow = { up: "▲", down: "▼", neutral: "●" } as const;
  const tone = { up: "text-emerald-600", down: "text-rose-600", neutral: "text-muted-foreground" } as const;
  return (
    <div className="space-y-2 text-xs">
      <div>
        <span className="text-muted-foreground">Trend: </span>
        <span className="font-semibold">{TREND_LABEL[trend]}</span>
      </div>
      {signals.length ? (
        <>
          <div>
            <span className="text-muted-foreground">Indicators: </span>
            <span className={cn("font-semibold", toneOf(score))}>
              {score > 0.25 ? "Bullish" : score < -0.25 ? "Bearish" : "Mixed"} ({sgn(score)})
            </span>
          </div>
          <table className="w-full">
            <tbody>
              {signals.map((s) => (
                <tr key={s.name} className="border-b last:border-0">
                  <td className="py-1 pr-2">{s.name}</td>
                  <td className="py-1 pr-2 text-right tabular-nums">{s.value}</td>
                  <td className={cn("py-1 pr-2", tone[s.bias])}>{arrow[s.bias]}</td>
                  <td className="py-1 text-muted-foreground">{s.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <p className="text-muted-foreground">Needs 30 trading days of prices for the indicators.</p>
      )}
      <p className="text-[11px] text-muted-foreground">
        Latest price {n2(sorted[sorted.length - 1]?.price)} €/MWh on {sorted[sorted.length - 1]?.date ?? "—"}
        {sorted[sorted.length - 1] && !sorted[sorted.length - 1].final ? " (provisional)" : ""}. Indicators
        describe momentum and stretch; they are context, not a forecast.
      </p>
    </div>
  );
}
