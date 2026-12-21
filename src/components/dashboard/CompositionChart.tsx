import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { bdKnownLabel, PALETTE } from "@/lib/gas/config";
import { fmtMcm, fmtShortDate } from "@/lib/gas/format";
import type { BalanceRow } from "@/lib/gas/types";
import {
  splitHungaryEntry,
  type MetHuNomination,
  type HungarySplit,
} from "@/lib/gas/met-nominations";
import { CONVERSION_MCM_TO_MWH } from "@/lib/gas/config";
import { useFlowUnit, type FlowUnitApi } from "@/state/use-flow-unit";

const BD_AREA = "#e0a33a";
const SYSTEM_AREA = "#94a3b8";

interface TooltipPayload {
  name?: string;
  value?: unknown;
  color?: string;
  dataKey?: string;
  payload?: BalanceRow & {
    chart_hungary_status?: HungarySplit["status"];
    chart_met_nominated_mwh?: number | null;
  };
}

interface LegendPayload {
  value?: string;
  color?: string;
}

export function CompositionChart({
  data,
  today,
  nominations,
}: {
  data: BalanceRow[];
  today: string;
  nominations: MetHuNomination[];
}) {
  const u = useFlowUnit();
  const todayTs = Date.parse(`${today}T00:00:00Z`);
  const nominationByDay = new Map(nominations.map((row) => [row.gas_day, row.nominated_mwh]));
  const chartData = data.map((row) => {
    const nominationMwh = nominationByDay.get(row.date) ?? null;
    const hungarySplit = splitHungaryEntry(
      row.supply_available ? row.kiskundorozsma_entry_mcm : null,
      nominationMwh,
    );
    return {
      ...row,
      chart_bg_available: row.supply_available
        ? u.conv(row.imports_from_bulgaria_available_mcm)
        : null,
      chart_kalotina: row.supply_available ? u.conv(row.kalotina_entry_mcm) : null,
      chart_hungary_met: u.conv(hungarySplit.metMcm),
      chart_hungary_others: u.conv(hungarySplit.othersMcm),
      chart_hungary_status: hungarySplit.status,
      chart_met_nominated_mwh: nominationMwh,
      chart_production: row.supply_available ? u.conv(row.domestic_production_mcm) : null,
      chart_bd_withdrawal:
        row.balance_available && !row.is_forecast ? u.conv(row.storage_withdrawal_mcm) : null,
      chart_system_gas:
        row.balance_available && !row.is_forecast ? u.conv(row.system_gas_mcm ?? 0) : null,
      chart_required_actual: u.conv(row.required_actual_mcm),
      chart_required_forecast: u.conv(row.required_forecast_mcm),
    };
  });

  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={chartData} margin={{ top: 18, right: 18, left: 0, bottom: 8 }}>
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
        <ReferenceLine
          x={todayTs}
          stroke={PALETTE.today}
          strokeWidth={1.5}
          strokeDasharray="3 3"
          label={{ value: "Today", position: "top", fill: PALETTE.today, fontSize: 11 }}
        />
        <Tooltip content={<CompositionTooltip u={u} />} />
        <Legend
          verticalAlign="bottom"
          align="left"
          wrapperStyle={{ paddingTop: 12 }}
          content={(props) => (
            <ChartLegend payload={props.payload as LegendPayload[] | undefined} />
          )}
        />
        <Area
          type="monotone"
          dataKey="chart_production"
          stackId="supply"
          name="Domestic production"
          stroke={PALETTE.production}
          fill={PALETTE.production}
          fillOpacity={0.72}
          isAnimationActive={false}
        />
        <Area
          type="monotone"
          dataKey="chart_bd_withdrawal"
          stackId="supply"
          name={`Banatski Dvor withdrawal (${bdKnownLabel()}; inferred before)`}
          stroke={BD_AREA}
          strokeDasharray="3 2"
          fill={BD_AREA}
          fillOpacity={0.45}
          isAnimationActive={false}
        />
        <Area
          type="monotone"
          dataKey="chart_bg_available"
          stackId="supply"
          name="Bulgaria available"
          stroke={PALETTE.bgImport}
          fill={PALETTE.bgImport}
          fillOpacity={0.72}
          isAnimationActive={false}
        />
        <Area
          type="monotone"
          dataKey="chart_kalotina"
          stackId="supply"
          name="Kalotina entry"
          stroke={PALETTE.kalotina}
          fill={PALETTE.kalotina}
          fillOpacity={0.72}
          isAnimationActive={false}
        />
        <Area
          type="monotone"
          dataKey="chart_hungary_others"
          stackId="supply"
          name="Hungary Entry Others"
          stroke={PALETTE.huOthers}
          fill={PALETTE.huOthers}
          fillOpacity={0.72}
          isAnimationActive={false}
        />
        <Area
          type="monotone"
          dataKey="chart_hungary_met"
          stackId="supply"
          name="Hungary entry MET (nominated)"
          stroke={PALETTE.huMet}
          fill={PALETTE.huMet}
          fillOpacity={0.82}
          isAnimationActive={false}
        />
        <Area
          type="monotone"
          dataKey="chart_system_gas"
          stackId="supply"
          name="System gas (linepack / balancing)"
          stroke={SYSTEM_AREA}
          strokeDasharray="2 2"
          fill={SYSTEM_AREA}
          fillOpacity={0.35}
          isAnimationActive={false}
        />
        <Line
          type="monotone"
          dataKey="chart_required_actual"
          name="Required demand - actual"
          stroke={PALETTE.demand}
          strokeWidth={2.6}
          dot={false}
          connectNulls={false}
          isAnimationActive={false}
        />
        <Line
          type="monotone"
          dataKey="chart_required_forecast"
          name="Required demand - forecast"
          stroke={PALETTE.demand}
          strokeWidth={2.4}
          strokeDasharray="6 5"
          dot={false}
          connectNulls={false}
          isAnimationActive={false}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

function ChartLegend({ payload }: { payload?: LegendPayload[] }) {
  if (!payload?.length) return null;

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-muted-foreground">
      {payload.map((item) => (
        <div key={item.value} className="inline-flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 rounded-sm"
            style={{ backgroundColor: item.color ?? PALETTE.axis }}
            aria-hidden="true"
          />
          <span>{item.value}</span>
        </div>
      ))}
    </div>
  );
}

function CompositionTooltip({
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
  const date = fmtShortDate(new Date(label).toISOString().slice(0, 10));
  const visibleRows = payload.filter((item) => typeof item.value === "number");

  return (
    <div className="min-w-56 rounded-lg border bg-popover p-3 text-popover-foreground text-xs shadow-lg">
      <div className="flex items-center justify-between gap-3 border-b pb-2">
        <div className="font-semibold text-foreground">{date}</div>
        <div className="flex gap-1">
          {row?.is_forecast && (
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">
              Demand forecast
            </span>
          )}
          {row?.source_type === "provisional" ? (
            <span className="rounded bg-blue-50 px-1.5 py-0.5 text-blue-800">
              Provisional ·{" "}
              {row.provisional_sources
                ?.map((source) =>
                  source === "renomination"
                    ? "Renomination"
                    : source === "rbp_booked"
                      ? "RBP day-ahead booking"
                      : "Nomination",
                )
                .join(" + ") ?? "ENTSOG nomination"}
            </span>
          ) : row?.is_estimated ? (
            <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800">Estimated</span>
          ) : row?.source_type === "actual" ? (
            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-800">
              ENTSOG Allocation
            </span>
          ) : null}
        </div>
      </div>
      {row?.chart_hungary_status === "over_nomination" && (
        <p className="mt-2 rounded bg-amber-50 px-2 py-1 text-amber-900">
          MET nomination exceeds observed Hungary entry. The full entry is shown under Others until
          the figures reconcile.
        </p>
      )}
      {row?.chart_hungary_status === "default_zero" && (
        <p className="mt-2 text-muted-foreground">
          No MET nomination entered. Default applies: MET 0, whole Hungary entry as Others.
        </p>
      )}
      {row?.chart_met_nominated_mwh != null && (
        <p className="mt-2 text-muted-foreground">
          Saved MET nomination:{" "}
          {row.chart_met_nominated_mwh.toLocaleString("en-GB", { maximumFractionDigits: 3 })}{" "}
          MWh/day ({fmtMcm(row.chart_met_nominated_mwh / CONVERSION_MCM_TO_MWH)} mcm/day)
        </p>
      )}
      <div className="mt-2 space-y-1.5">
        {visibleRows.map((item) => (
          <div key={item.dataKey} className="grid grid-cols-[auto_1fr_auto] items-center gap-2">
            <span
              className="h-2.5 w-2.5 rounded-sm"
              style={{ backgroundColor: item.color ?? PALETTE.axis }}
              aria-hidden="true"
            />
            <span className="text-muted-foreground">{item.name}</span>
            <span className="font-medium tabular-nums text-foreground">
              {typeof item.value === "number" ? `${u.fmtConverted(item.value)} ${u.rate}` : "-"}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
