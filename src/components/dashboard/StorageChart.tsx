import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { PALETTE } from "@/lib/gas/config";
import { fmtShortDate } from "@/lib/gas/format";
import { useFlowUnit, type FlowUnitApi } from "@/state/use-flow-unit";
import type { BalanceRow } from "@/lib/gas/types";
import { reportedBdMcm } from "@/lib/gas/banatski-dvor";

type ChartRow = BalanceRow & { system_balance_display: number | null };

interface TooltipPayload {
  value?: unknown;
  payload?: ChartRow;
}

export function StorageChart({ data, today }: { data: BalanceRow[]; today: string }) {
  const u = useFlowUnit();
  const todayTs = Date.parse(`${today}T00:00:00Z`);
  const chartData: ChartRow[] = data.map((row) => ({
    ...row,
    system_balance_display:
      (row.balance_available ?? row.supply_available)
        ? u.conv(row.storage_imbalance_raw_mcm + reportedBdMcm(row))
        : null,
  }));

  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={chartData} margin={{ top: 16, right: 18, left: 0, bottom: 8 }}>
        <CartesianGrid stroke={PALETTE.grid} vertical={false} />
        <XAxis
          dataKey="ts"
          type="number"
          domain={["dataMin", "dataMax"]}
          scale="time"
          tickFormatter={(v) => fmtShortDate(new Date(v).toISOString().slice(0, 10))}
          tick={{ fontSize: 11 }}
          stroke={PALETTE.axis}
          minTickGap={18}
        />
        <YAxis
          tick={{ fontSize: 11 }}
          stroke={PALETTE.axis}
          width={48}
          tickFormatter={(v: number) => u.axis(v)}
          label={{
            value: u.rate,
            angle: -90,
            position: "insideLeft",
            offset: 8,
            style: { fontSize: 11, fill: PALETTE.axis },
          }}
        />
        <ReferenceLine y={0} stroke="rgba(71,85,105,0.75)" strokeWidth={1.5} />
        <ReferenceLine
          x={todayTs}
          stroke={PALETTE.today}
          strokeWidth={1.5}
          strokeDasharray="3 3"
          label={{ value: "Today", position: "top", fill: PALETTE.today, fontSize: 11 }}
        />
        <Tooltip content={<StorageTooltip u={u} />} />
        <Bar
          dataKey="system_balance_display"
          name="System balance"
          radius={[3, 3, 0, 0]}
          isAnimationActive={false}
        >
          {chartData.map((r, i) => (
            <Cell
              key={`${r.date}-${i}`}
              fill={(r.system_balance_display ?? 0) >= 0 ? PALETTE.storagePos : PALETTE.storageNeg}
              fillOpacity={0.88}
            />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

function StorageTooltip({
  u,
  active,
  label,
  payload,
}: {
  u: FlowUnitApi;
  active?: boolean;
  label?: unknown;
  payload?: TooltipPayload[];
}) {
  if (!active || !payload?.length || typeof label !== "number") return null;

  const row = payload[0]?.payload;
  const value = typeof payload[0]?.value === "number" ? payload[0].value : undefined;
  const date = fmtShortDate(new Date(label).toISOString().slice(0, 10));
  if (!row || !(row.balance_available ?? row.supply_available) || value == null) {
    return (
      <div className="min-w-60 rounded-lg border bg-popover p-3 text-popover-foreground text-xs shadow-lg">
        <div className="font-semibold text-foreground">{date}</div>
        <p className="mt-2 text-muted-foreground">
          Supply or temperature inputs are unavailable, so no system balance is calculated.
        </p>
      </div>
    );
  }

  const positive = value >= 0;
  const action = row.storage_withdrawal_reported
    ? `Incl. Banatski Dvor ${u.fmt(row.storage_withdrawal_mcm)} ${u.rate} (reported, flat) · pipeline only ${u.fmt(row.storage_imbalance_raw_mcm)} ${u.rate}`
    : row.storage_imbalance_mcm >= 0
      ? `Inject up to ${u.fmt(row.storage_imbalance_mcm)} ${u.rate}`
      : `Banatski Dvor withdrawal ${u.fmt(-row.storage_imbalance_mcm)} ${u.rate} (${row.storage_withdrawal_reported ? "reported, flat" : "inferred"})`;
  const residual =
    Math.abs(row.residual_gap_mcm) < 0.005
      ? "No residual gap"
      : row.residual_gap_mcm > 0
        ? `Residual surplus ${u.fmt(row.residual_gap_mcm)} ${u.rate}`
        : `System gas ${u.fmt(-row.residual_gap_mcm)} ${u.rate} (linepack / balancing)`;

  return (
    <div className="min-w-64 rounded-lg border bg-popover p-3 text-popover-foreground text-xs shadow-lg">
      <div className="flex items-center justify-between gap-3 border-b pb-2">
        <div className="font-semibold text-foreground">{date}</div>
        {row.is_estimated && (
          <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800">Estimated inputs</span>
        )}
      </div>
      <div className="mt-2 grid grid-cols-[1fr_auto] gap-3">
        <span className="text-muted-foreground">
          {positive ? "System surplus" : "System deficit"}
        </span>
        <span
          className={
            positive
              ? "font-semibold tabular-nums text-emerald-700"
              : "font-semibold tabular-nums text-rose-700"
          }
        >
          {u.fmtConverted(Math.abs(value))} {u.rate}
        </span>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
        {row.storage_withdrawal_reported ? action : `${action} · ${residual}`}
      </p>
    </div>
  );
}
