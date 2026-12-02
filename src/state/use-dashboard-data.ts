import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { buildBalance, dateRangeIso, todayIso } from "@/lib/gas/demand";
import { biasFromResiduals, cleanResiduals } from "@/lib/gas/demand-adjust";
import { fetchEntsoeGasGeneration } from "@/lib/data/historical.functions";
import { gasBurnMcm } from "@/lib/gas/gas-to-power";
import { dummyFlows, dummyTemperatures } from "@/lib/gas/dummy";
import { fetchBelgradeTemperaturesWithBrowserFallback } from "@/lib/data/temperatures-browser";
import { fetchEntsogAllocations, fetchEntsogFlows } from "@/lib/data/entsog.functions";
import type { BalanceRow, FlowRow, TempRow } from "@/lib/gas/types";
import { gastransAfterHungaryMcm, isGastransResidualOutlier } from "@/lib/gas/flow-metrics";
import { useDashboard } from "./dashboard-context";

export interface DashboardData {
  balance: BalanceRow[];
  flows: FlowRow[];
  allocations: FlowRow[];
  temps: TempRow[];
  dates: string[];
  today: string;
  warnings: string[];
  isLoading: boolean;
  todayFallback: boolean; // true when today's allocation inputs were carried over
  refreshedAt: string;
  /** Raw fetch status of each live source, for the data-health view. */
  sourceMeta: SourceMeta;
}

export interface FetchMeta {
  loading: boolean;
  fetchedAt: string | null;
  sourceUpdatedAt: string | null;
  error: string | null;
  warnings: string[];
}

export interface SourceMeta {
  mode: "live" | "dummy";
  from: string;
  rangeFutureDays: number;
  allocations: FetchMeta;
  physicalFlows: FetchMeta;
  temperatures: FetchMeta & { provider: string | null };
}

/** Optional fixed range for views that need a different window from the sidebar setting. */
export interface DashboardRange {
  pastDays?: number;
  futureDays?: number;
}

export function useDashboardData(range: DashboardRange = {}): DashboardData {
  const s = useDashboard();
  const pastDays = range.pastDays ?? s.rangePastDays;
  const futureDays = range.futureDays ?? s.rangeFutureDays;
  const queryClient = useQueryClient();
  const today = todayIso();

  const dates = useMemo(() => {
    const start = new Date(`${today}T00:00:00Z`);
    start.setUTCDate(start.getUTCDate() - pastDays);
    const end = new Date(`${today}T00:00:00Z`);
    end.setUTCDate(end.getUTCDate() + futureDays);
    return dateRangeIso(start, end);
  }, [today, pastDays, futureDays]);

  const from = dates[0];
  const to = dates[dates.length - 1];

  const tempQuery = useQuery({
    queryKey: ["temps", from, to],
    queryFn: () => fetchBelgradeTemperaturesWithBrowserFallback({ from, to }),
    enabled: s.mode === "live",
    staleTime: 60 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const flowQuery = useQuery({
    queryKey: ["flows", from, to],
    queryFn: async () => {
      const saved = await fetchEntsogFlows({ data: { from, to, savedOnly: true } });
      if (saved.data.length) queryClient.setQueryData(["flows", from, to], saved);
      return fetchEntsogFlows({ data: { from, to } });
    },
    enabled: s.mode === "live",
    staleTime: 30 * 60 * 1000,
  });

  const allocationQuery = useQuery({
    queryKey: ["allocations", from, to],
    queryFn: async () => {
      const saved = await fetchEntsogAllocations({ data: { from, to, savedOnly: true } });
      if (saved.data.length) queryClient.setQueryData(["allocations", from, to], saved);
      return fetchEntsogAllocations({ data: { from, to } });
    },
    enabled: s.mode === "live",
    staleTime: 30 * 60 * 1000,
  });

  const warnings: string[] = [];
  let temps: TempRow[];
  let flows: FlowRow[];
  let balanceFlows: FlowRow[];

  if (s.mode === "live") {
    // Temperatures: live only. No silent dummy mix.
    if (tempQuery.data?.error) {
      warnings.push(`${tempQuery.data.error}. Temperature unavailable.`);
      temps = tempQuery.data.data ?? [];
    } else if (tempQuery.isError) {
      warnings.push("Weather providers unreachable. Temperature unavailable.");
      temps = [];
    } else {
      if (tempQuery.data?.warning) warnings.push(tempQuery.data.warning);
      temps = tempQuery.data?.data ?? [];
    }
    // Physical flows feed the Balkan Map (per-point chart and map links).
    if (flowQuery.data?.error || flowQuery.isError) {
      flows = flowQuery.data?.data ?? [];
    } else {
      flows = flowQuery.data?.data ?? [];
    }

    // Serbian balance uses ENTSOG Allocation actuals. Current-day gaps may still
    // use ENTSOG renomination/nomination as explicitly provisional substitutes.
    if (allocationQuery.data?.error) {
      warnings.push(
        `ENTSOG Allocation: ${allocationQuery.data.error}. Allocation data unavailable.`,
      );
      balanceFlows = allocationQuery.data.data ?? [];
    } else if (allocationQuery.isError) {
      warnings.push("ENTSOG Allocation unreachable. Allocation data unavailable.");
      balanceFlows = [];
    } else {
      balanceFlows = allocationQuery.data?.data ?? [];
    }
    for (const w of allocationQuery.data?.warnings ?? []) warnings.push(w);
  } else {
    temps = dummyTemperatures(dates);
    flows = dummyFlows(dates);
    balanceFlows = flows;
  }

  // Flag implausible cross-TSO residuals; do not silently cap source values.
  const suspicious = balanceFlows
    .filter((row) => row.date <= today && isGastransResidualOutlier(row))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 3);
  for (const row of suspicious) {
    const residual = gastransAfterHungaryMcm(row);
    warnings.push(
      `ENTSOG Allocation reconciliation warning on ${row.date}: Kireevo minus Horgoš is ` +
        `${residual?.toFixed(2)} mcm/day, above the ~11.5 mcm/day indicative Gastrans ` +
        `exit-to-Serbian-network reference. Check matched gas-day TSO data, ` +
        `publication timing and linepack before treating this as Serbian supply.`,
    );
  }

  // A published zero is real data. Current-day ENTSOG nominations/renominations
  // also count as operational coverage, but remain explicitly provisional.
  const todayFallback = useMemo(() => {
    const hasCompleteOperationalCoverage = (row: FlowRow | undefined) => {
      if (!row) return false;
      if (row.point_source) {
        return Boolean(
          row.point_source.kiskundorozsma_hu &&
          row.point_source.kireevo &&
          row.point_source.kiskundorozsma_2 &&
          row.point_source.kalotina,
        );
      }
      return !row.published_points || row.published_points.length === 4;
    };

    const todayRow = balanceFlows.find((f) => f.date === today);
    if (hasCompleteOperationalCoverage(todayRow)) return false;

    const yIdx = dates.indexOf(today) - 1;
    if (yIdx < 0) return false;
    const yesterdayRow = balanceFlows.find((f) => f.date === dates[yIdx]);
    return (
      !!yesterdayRow &&
      (!yesterdayRow.published_points || yesterdayRow.published_points.length === 4)
    );
  }, [balanceFlows, today, dates]);

  const dataThrough = useMemo(() => {
    return (
      [...balanceFlows]
        .filter((f) => f.date <= today && (!f.published_points || f.published_points.length === 4))
        .sort((a, b) => b.date.localeCompare(a.date))[0]?.date ?? ""
    );
  }, [balanceFlows, today]);

  // ENTSO-E gas-fired generation, only for the "hdd_power" demand model. A failed or empty
  // feed leaves that model on the plain HDD curve (the embedded average burn).
  const powerFrom = useMemo(() => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 60);
    return d.toISOString().slice(0, 10);
  }, [today]);
  const powerTo = useMemo(() => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
  }, [today]);
  const powerQuery = useQuery({
    queryKey: ["entsoe-gas-generation", powerFrom, powerTo],
    queryFn: () => fetchEntsoeGasGeneration({ data: { fromISO: powerFrom, toISO: powerTo } }),
    enabled: s.demandModel === "hdd_power",
    staleTime: 6 * 60 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const powerBurnByDate = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [date, gwh] of Object.entries(powerQuery.data?.data ?? {})) {
      if (Number.isFinite(gwh)) out[date] = gasBurnMcm(gwh);
    }
    return out;
  }, [powerQuery.data]);

  const balance = useMemo(() => {
    const args = {
      dates,
      todayIso: today,
      flows: balanceFlows,
      temps,
      demandModel: s.demandModel,
      usePolynomial: s.usePolynomial,
      curveShift: s.curveShift,
      curveDistortion: s.curveDistortion,
      bihShare: s.bihShare,
      domesticProduction: s.domesticProduction,
      powerBurnByDate,
    };
    const first = buildBalance(args);
    if (s.demandModel !== "hdd_power") return first;
    // Second pass: the bias comes from how far recent clean-day supply exceeded this model's
    // own demand, so it is measured on the first pass and applied to today and later only.
    const { biasMcm } = biasFromResiduals(cleanResiduals(first), today);
    return biasMcm === 0 ? first : buildBalance({ ...args, biasMcm });
  }, [
    dates,
    today,
    balanceFlows,
    temps,
    s.demandModel,
    s.usePolynomial,
    s.curveShift,
    s.curveDistortion,
    s.bihShare,
    s.domesticProduction,
    powerBurnByDate,
  ]);

  // Validation: warn on day-over-day total-supply jumps > 50%.
  for (let i = 1; i < balance.length; i++) {
    if (!balance[i - 1].supply_available || !balance[i].supply_available) continue;
    const a = balance[i - 1].serbian_available_supply_mcm;
    const b = balance[i].serbian_available_supply_mcm;
    if (a > 1 && Math.abs(b - a) / a > 0.5 && !balance[i].is_forecast) {
      const dir = b > a ? "↑" : "↓";
      warnings.push(
        `Supply jump ${dir} ${(((b - a) / a) * 100).toFixed(0)}% on ${balance[i].date} ` +
          `(${a.toFixed(2)} → ${b.toFixed(2)} mcm). Check ENTSOG inputs for this day.`,
      );
    }
  }

  const entsogMeta = (q: typeof allocationQuery): FetchMeta => ({
    loading: q.isLoading,
    fetchedAt: q.data?.fetchedAt ?? null,
    sourceUpdatedAt: q.data?.sourceUpdatedAt || null,
    error: q.data?.error ?? (q.isError ? "unreachable" : null),
    warnings: q.data?.warnings ?? [],
  });
  const sourceMeta: SourceMeta = {
    mode: s.mode,
    from,
    rangeFutureDays: futureDays,
    allocations: entsogMeta(allocationQuery),
    physicalFlows: entsogMeta(flowQuery),
    temperatures: {
      loading: tempQuery.isLoading,
      fetchedAt: tempQuery.data?.fetchedAt ?? null,
      sourceUpdatedAt: null,
      error: tempQuery.data?.error ?? (tempQuery.isError ? "unreachable" : null),
      warnings: tempQuery.data?.warning ? [tempQuery.data.warning] : [],
      provider: tempQuery.data?.provider ?? null,
    },
  };

  return {
    sourceMeta,
    balance,
    flows,
    allocations: balanceFlows,
    temps,
    dates,
    today,
    warnings,
    isLoading: s.mode === "live" && (tempQuery.isLoading || allocationQuery.isLoading),
    todayFallback,
    refreshedAt: dataThrough,
  };
}
