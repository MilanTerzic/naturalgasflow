import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchEntsoeGasGeneration } from "@/lib/data/historical.functions";
import { GAS_TO_POWER_EFFICIENCY, PALETTE } from "@/lib/gas/config";
import { fmtShortDate } from "@/lib/gas/format";
import { gasToPowerRows, recentMean, type GasToPowerRow } from "@/lib/gas/gas-to-power";
import { useFlowUnit, type FlowUnitApi } from "@/state/use-flow-unit";
import { ChartCard } from "./ChartCard";

const DAYS = 60;

const isoDaysBefore = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};

/** Serbian gas-fired generation (ENTSO-E) and the gas it burns, last 60 complete days. */
export function GasToPowerCard({ today }: { today: string }) {
  const u = useFlowUnit();
  const from = isoDaysBefore(today, DAYS);
  const to = isoDaysBefore(today, 1);
  const q = useQuery({
    queryKey: ["entsoe-gas-generation", from, to],
    queryFn: () => fetchEntsoeGasGeneration({ data: { fromISO: from, toISO: to } }),
    staleTime: 6 * 60 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const rows = useMemo(() => {
    const dates: string[] = [];
    for (let i = DAYS; i >= 1; i--) dates.push(isoDaysBefore(today, i));
    return gasToPowerRows(dates, today, q.data?.data ?? {}).map((r) => ({
      ...r,
      chart_burn: u.conv(r.gasBurnMcm),
    }));
  }, [q.data, today, u]);

  const error = q.data?.error ?? (q.isError ? "request failed" : null);
  const week = recentMean(rows, 7);
  const missing = rows.filter((r) => r.generationGwh == null).length;

  return (
    <ChartCard
      title="Gas-to-power"
      description={`Estimated gas burn of Serbian gas-fired plants, ${u.rate}, last ${DAYS} complete days.${
        week ? ` Last 7 days: ${u.fmt(week.burnMcm)} ${u.rate} on average.` : ""
      }`}
      info={`From ENTSO-E actual generation, production type Fossil Gas, Serbia. Gas burn assumes ${Math.round(
        GAS_TO_POWER_EFFICIENCY * 100,
      )}% electrical efficiency, so it is an estimate. It is already part of demand: the fitted demand model includes average gas-to-power in its base, so this series is shown alongside demand, not added to it. Today is left out because ENTSO-E publishes it hour by hour.`}
      status={
        error ? (
          <Badge variant="destructive">ENTSO-E unavailable: {error}</Badge>
        ) : missing > 0 && !q.isLoading ? (
          <Badge variant="outline">{missing} days without data</Badge>
        ) : undefined
      }
      height={240}
    >
      {q.isLoading ? (
        <Skeleton className="h-full w-full" />
      ) : error ? (
        <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
          No gas-to-power data. The other figures on this page do not depend on it.
        </div>
      ) : (
        <GasToPowerChart rows={rows} u={u} />
      )}
    </ChartCard>
  );
}

function GasToPowerChart({
  rows,
  u,
}: {
  rows: (GasToPowerRow & { chart_burn: number | null })[];
  u: FlowUnitApi;
}) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={rows} margin={{ top: 12, right: 12, left: 0, bottom: 4 }}>
        <CartesianGrid stroke={PALETTE.grid} vertical={false} />
        <XAxis
          dataKey="date"
          tickFormatter={(d) => fmtShortDate(d)}
          tick={{ fontSize: 11 }}
          stroke={PALETTE.axis}
          minTickGap={24}
        />
        <YAxis tick={{ fontSize: 11 }} stroke={PALETTE.axis} width={44} tickFormatter={u.axis} />
        <Tooltip
          cursor={{ fill: "rgba(148,163,184,0.12)" }}
          content={({ active, payload }) => {
            const r = active ? (payload?.[0]?.payload as GasToPowerRow | undefined) : undefined;
            if (!r) return null;
            return (
              <div className="rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
                <div className="font-medium">{fmtShortDate(r.date)}</div>
                {r.generationGwh == null ? (
                  <div className="text-muted-foreground">No ENTSO-E data</div>
                ) : (
                  <>
                    <div>Gas burn (est.): {u.fmt(r.gasBurnMcm)} {u.rate}</div>
                    <div className="text-muted-foreground">
                      Electricity: {r.generationGwh.toFixed(1)} GWh
                    </div>
                  </>
                )}
              </div>
            );
          }}
        />
        <Bar dataKey="chart_burn" name="Gas burn (est.)" fill={PALETTE.production} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
