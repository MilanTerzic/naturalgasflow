import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { PALETTE } from "@/lib/gas/config";
import type { HuStorageRow } from "@/lib/gas/srbijagas-hu-storage";

const shortDay = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
const f2 = (v: number | null | undefined) => (v === null || v === undefined ? "—" : v.toFixed(2));

const BD_COLOR_HU = PALETTE.huOthers;

/** Withdrawal per gas day (total in Hungary), only on days whose total stock is known. */
function withdrawalSeries(rows: HuStorageRow[]) {
  let cum = 0;
  return rows
    .filter((r) => r.total !== null)
    .map((r) => {
      const out = r.metOut + (r.othersOut ?? 0);
      cum += out;
      return { date: r.date, daily: out, cumulative: cum, stock: r.total as number };
    });
}

/** Storage-tank gauge: the fill is today's stock against a reference ("was") level. */
function StorageTank({
  id,
  title,
  value,
  reference,
  referenceLabel,
  color,
  foot,
}: {
  id: string;
  title: string;
  value: number | null;
  reference: number;
  referenceLabel: string;
  color: string;
  foot?: string;
}) {
  const pct = value === null || reference <= 0 ? 0 : Math.max(0, Math.min(1, value / reference));
  const x = 14;
  const y = 16;
  const w = 92;
  const h = 120;
  const fillH = h * pct;
  return (
    <div className="flex flex-col items-center rounded-md border bg-background px-3 py-3">
      <div className="mb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
        {title}
      </div>
      <svg viewBox="0 0 150 156" className="h-[150px] w-[144px]" role="img" aria-label={title}>
        <defs>
          <clipPath id={`${id}-clip`}>
            <rect x={x} y={y} width={w} height={h} rx={14} />
          </clipPath>
        </defs>
        <rect x={x} y={y} width={w} height={h} rx={14} fill="var(--muted)" fillOpacity={0.5} />
        <g clipPath={`url(#${id}-clip)`}>
          <rect x={x} y={y + h - fillH} width={w} height={fillH} fill={color} fillOpacity={0.75} />
          <rect x={x} y={y + h - fillH} width={w} height={3} fill={color} />
        </g>
        <rect
          x={x}
          y={y}
          width={w}
          height={h}
          rx={14}
          fill="none"
          stroke="var(--border)"
          strokeWidth={2}
        />
        {[0.25, 0.5, 0.75].map((t) => (
          <g key={t}>
            <line
              x1={x + w}
              x2={x + w + 6}
              y1={y + h * (1 - t)}
              y2={y + h * (1 - t)}
              stroke="var(--muted-foreground)"
              strokeWidth={1}
            />
            <text x={x + w + 9} y={y + h * (1 - t) + 3} fontSize={9} fill="var(--muted-foreground)">
              {t * 100}%
            </text>
          </g>
        ))}
        <text
          x={x + w / 2}
          y={y + h / 2 + 6}
          textAnchor="middle"
          fontSize={22}
          fontWeight={700}
          fill="var(--foreground)"
        >
          {value === null ? "—" : `${(pct * 100).toFixed(0)}%`}
        </text>
      </svg>
      <div className="num text-[18px] font-semibold">
        {f2(value)} <span className="text-[12px] font-normal text-muted-foreground">mcm</span>
      </div>
      <div className="num text-center text-[11px] text-muted-foreground">
        {referenceLabel}: {reference.toFixed(0)} mcm
      </div>
      {foot && <div className="num text-center text-[11px] text-muted-foreground">{foot}</div>}
    </div>
  );
}

/** Daily withdrawal (bars, left axis) and cumulative withdrawal (line, right axis). */
export function HuWithdrawalChart({ rows }: { rows: HuStorageRow[] }) {
  const data = withdrawalSeries(rows);
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
        <CartesianGrid stroke="var(--border)" strokeOpacity={0.6} vertical={false} />
        <XAxis dataKey="date" tick={{ fontSize: 12 }} tickFormatter={shortDay} minTickGap={24} />
        <YAxis yAxisId="d" tick={{ fontSize: 12 }} width={36} />
        <YAxis yAxisId="c" orientation="right" tick={{ fontSize: 12 }} width={40} />
        <Tooltip
          labelFormatter={(l) => shortDay(String(l))}
          formatter={(v: number | string, n: string) => [
            typeof v === "number" ? `${v.toFixed(2)} mcm` : v,
            n,
          ]}
        />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Bar
          yAxisId="d"
          dataKey="daily"
          name="Daily withdrawal"
          fill={BD_COLOR_HU}
          fillOpacity={0.7}
          isAnimationActive={false}
        />
        <Line
          yAxisId="c"
          type="monotone"
          dataKey="cumulative"
          name="Cumulative withdrawal"
          stroke={PALETTE.huMet}
          strokeWidth={2}
          dot={false}
          isAnimationActive={false}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

function addDaysIso(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Total Srbijagas stock in Hungary (no MET / Others split) as a tank against the stock at the
 * start of the series, Banatski Dvor in Serbia as a tank at working capacity, and the daily +
 * cumulative withdrawal history beside them.
 */
export function HuStoragePanel({
  rows,
  height = 260,
}: {
  rows: HuStorageRow[];
  compact?: boolean;
  height?: number;
}) {
  const series = withdrawalSeries(rows);
  const first = rows.find((r) => r.total !== null);
  const last = [...rows].reverse().find((r) => r.total !== null);
  // Stock before the first gas day = its closing stock plus what left that day.
  const start = first ? (first.total as number) + first.metOut + (first.othersOut ?? 0) : 0;
  const cum = series.at(-1)?.cumulative ?? 0;
  const lastOut = series.at(-1)?.daily ?? null;
  const avg7 = series.length
    ? series.slice(-7).reduce((a, b) => a + b.daily, 0) / Math.min(7, series.length)
    : null;
  const ref = last ? rows.find((r) => r.date === addDaysIso(last.date, -7)) : undefined;
  const wow = last && ref?.total != null ? (last.total as number) - ref.total : null;
  const lastDay = last ? shortDay(last.date) : "—";
  const tiles = [
    {
      label: `Hungary · end of ${lastDay}`,
      value: f2(last?.total),
      foot: wow === null ? "" : `${wow >= 0 ? "+" : "−"}${Math.abs(wow).toFixed(2)} w/w`,
    },
    {
      label: "Withdrawn since start",
      value: f2(cum),
      foot: first ? `since ${shortDay(first.date)}` : "",
    },
    {
      label: `Last day · ${lastDay}`,
      value: f2(lastOut),
      foot: avg7 === null ? "" : `7-day avg ${avg7.toFixed(2)} mcm/d`,
    },
  ];
  return (
    <div>
      <div className="grid gap-4 md:grid-cols-[auto_1fr]">
        <div className="grid grid-cols-2 gap-3">
          <StorageTank
            id="hu"
            title="Hungary"
            value={last?.total ?? null}
            reference={start}
            referenceLabel={first ? `at start (${shortDay(first.date)})` : "at start"}
            color={PALETTE.huOthers}
          />
          <StorageTank
            id="bd"
            title="Banatski Dvor"
            value={BANATSKI_DVOR_CAPACITY_MCM}
            reference={BANATSKI_DVOR_CAPACITY_MCM}
            referenceLabel="working capacity"
            color={PALETTE.kalotina}
            foot="assumed full · no daily data"
          />
        </div>
        <div style={{ height: Math.max(height, 220) }}>
          <HuWithdrawalChart rows={rows} />
        </div>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-md border bg-background px-3 py-2">
            <div className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              {t.label}
            </div>
            <div className="num text-[18px] font-semibold">
              {t.value} <span className="text-[12px] font-normal text-muted-foreground">mcm</span>
            </div>
            <div className="num text-[12px] text-muted-foreground">{t.foot}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Banatski Dvor UGS (Serbia) working gas capacity, mcm. No daily stock is published, so the
 * newsletter shows it as full at this capacity. Raise to 750 once the expansion
 * (12 new wells, planned for end-2026) is confirmed in service.
 */
export const BANATSKI_DVOR_CAPACITY_MCM = 450;

const BD_COLOR = PALETTE.kalotina;

function StockArea({
  data,
  color,
  name,
  yMax,
}: {
  data: Array<{ date: string; v: number }>;
  color: string;
  name: string;
  yMax: number;
}) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid stroke="var(--border)" strokeOpacity={0.6} vertical={false} />
        <XAxis dataKey="date" tick={{ fontSize: 12 }} tickFormatter={shortDay} minTickGap={24} />
        <YAxis tick={{ fontSize: 12 }} width={40} domain={[0, yMax]} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Area
          type="stepAfter"
          dataKey="v"
          name={name}
          stroke={color}
          fill={color}
          fillOpacity={0.4}
          isAnimationActive={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

/**
 * Newsletter view: total Srbijagas stock in Hungary (no MET / Others split) next to
 * Banatski Dvor in Serbia, shown full at working capacity over the same days.
 */
export function SrbijagasStorageNewsletterPanel({
  rows,
  height = 240,
}: {
  rows: HuStorageRow[];
  height?: number;
}) {
  const hu = rows
    .filter((r) => r.total !== null)
    .map((r) => ({ date: r.date, v: r.total as number }));
  const bd = (hu.length ? hu : rows).map((r) => ({
    date: r.date,
    v: BANATSKI_DVOR_CAPACITY_MCM,
  }));
  const last = [...rows].reverse().find((r) => r.total !== null);
  const ref = last ? rows.find((r) => r.date === addDaysIso(last.date, -7)) : undefined;
  const huDelta = last && ref?.total != null ? last.total! - ref.total : null;
  const huMax = Math.max(60, ...hu.map((d) => d.v));
  const yHu = Math.ceil((huMax * 1.1) / 20) * 20;
  const yBd = Math.ceil((BANATSKI_DVOR_CAPACITY_MCM * 1.1) / 50) * 50;
  const lastDay = last ? shortDay(last.date) : "—";
  const tiles = [
    {
      label: `Hungary · end of ${lastDay}`,
      value: f2(last?.total),
      foot:
        huDelta === null ? "" : `${huDelta >= 0 ? "+" : "−"}${Math.abs(huDelta).toFixed(2)} w/w`,
    },
    {
      label: "Serbia · Banatski Dvor",
      value: BANATSKI_DVOR_CAPACITY_MCM.toFixed(0),
      foot: "100% full · working capacity",
    },
    {
      label: `Total · end of ${lastDay}`,
      value: last?.total != null ? f2(last.total + BANATSKI_DVOR_CAPACITY_MCM) : "—",
      foot: "",
    },
  ];
  return (
    <div>
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <div className="mb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
            In Hungary
          </div>
          <div style={{ height }}>
            <StockArea data={hu} color={PALETTE.huOthers} name="Srbijagas in Hungary" yMax={yHu} />
          </div>
        </div>
        <div>
          <div className="mb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
            In Serbia · Banatski Dvor
          </div>
          <div style={{ height }}>
            <StockArea data={bd} color={BD_COLOR} name="Banatski Dvor (full)" yMax={yBd} />
          </div>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-md border bg-background px-3 py-2">
            <div className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              {t.label}
            </div>
            <div className="num text-[18px] font-semibold">
              {t.value} <span className="text-[12px] font-normal text-muted-foreground">mcm</span>
            </div>
            <div className="num text-[12px] text-muted-foreground">{t.foot}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
