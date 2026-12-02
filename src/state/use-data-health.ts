// Data freshness for every live source. Core sources (ENTSOG, weather) reuse the dashboard's
// own queries, so the header pill costs no extra requests; prices and storage are fetched only
// on the Data health page (pass { extended: true }).
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { fetchAgsiStorage } from "@/lib/data/agsi.functions";
import { fetchGasPrices, type PriceStatus } from "@/lib/data/gas-prices.functions";
import { ENTSOG_POINT_DIRECTIONS, POINTS, type FlowPoint } from "@/lib/gas/config";
import type { FlowPointOperationalSource, FlowRow } from "@/lib/gas/types";
import {
  addDaysIso,
  assessSource,
  sortByConcern,
  type HealthStatus,
  type SourceHealth,
  type SourceHealthInput,
} from "@/lib/health/freshness";
import { HUBS, type HubId } from "@/lib/prices/hubs";
import { useDashboardData, type FetchMeta } from "./use-dashboard-data";

/**
 * Normal publication delays, in days after the gas day.
 * ENTSOG allocation and physical flow for gas day D arrive on D+1, often only in the
 * afternoon (FGSZ published 30 Nov at 14:37 on 1 Dec), so D−1 is expected only from
 * 16:00 Belgrade time; before that the latest expected day is D−2.
 * AGSI publishes D on D+1 at ~18:00 CET, so a two-day allowance applies all day.
 */
const ENTSOG_DUE_HOUR_BELGRADE = 16;
const AGSI_LAG_DAYS = 2;

function belgradeHour(now = new Date()): number {
  return Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Belgrade", hour: "2-digit", hourCycle: "h23" }).format(now),
  );
}

export function entsogLagDays(now = new Date()): number {
  return belgradeHour(now) >= ENTSOG_DUE_HOUR_BELGRADE ? 1 : 2;
}
/** Open-Meteo forecasts 16 days ahead; the dashboard asks for rangeFutureDays. */
const WEATHER_MAX_AHEAD = 15;

const FLOW_POINTS = Object.keys(POINTS) as FlowPoint[];
const AGSI_COUNTRIES = [
  { code: "hu", label: "Hungary" },
  { code: "bg", label: "Bulgaria" },
  { code: "at", label: "Austria" },
] as const;

function entsogPointDays(rows: FlowRow[], key: FlowPoint, source: FlowPointOperationalSource) {
  return rows.filter((r) => r.point_source?.[key] === source).map((r) => r.date);
}

function entsogRows(
  kind: "Allocation" | "Physical flow",
  rows: FlowRow[],
  meta: FetchMeta,
  source: FlowPointOperationalSource,
  from: string,
): SourceHealthInput[] {
  const stale = meta.warnings.find((w) => w.includes("showing data fetched"));
  const otherNotes = meta.warnings.filter((w) => w !== stale);
  return FLOW_POINTS.map((key) => ({
    id: `entsog-${source}-${key}`,
    label: `${kind} · ${POINTS[key]}`,
    group: "Flows" as const,
    observedDays: entsogPointDays(rows, key, source),
    expectedFrom: from,
    lagDays: entsogLagDays(),
    fetchedAt: meta.fetchedAt,
    sourceUpdatedAt: meta.sourceUpdatedAt,
    error: meta.error,
    fallback: stale ?? null,
    // ENTSOG notes name the point direction, so each row keeps only its own.
    notes: otherNotes.filter((w) => w.includes(ENTSOG_POINT_DIRECTIONS[key])),
  }));
}

const PRICE_STATUS: Record<PriceStatus, HealthStatus> = {
  live: "ok",
  cache: "fallback",
  stale: "late",
  error: "error",
  unavailable: "unavailable",
};

export interface DataHealth {
  rows: SourceHealth[];
  loading: boolean;
  demo: boolean;
  today: string;
}

export function useDataHealth({ extended = false }: { extended?: boolean } = {}): DataHealth {
  const { allocations, flows, temps, today, sourceMeta } = useDashboardData();
  const live = sourceMeta.mode === "live";

  const pricesQ = useQuery({
    queryKey: ["gas-prices"],
    queryFn: () => fetchGasPrices({ data: {} }),
    enabled: live && extended,
    staleTime: 30 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const storageFrom = addDaysIso(today, -30);
  const agsiQ = useQuery({
    queryKey: ["agsi-health", storageFrom, today],
    queryFn: () =>
      Promise.all(
        AGSI_COUNTRIES.map((c) =>
          fetchAgsiStorage({ data: { country: c.code, from: storageFrom, to: today } }),
        ),
      ),
    enabled: live && extended,
    staleTime: 60 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const rows = useMemo(() => {
    if (!live) return [];
    const inputs: SourceHealthInput[] = [
      ...entsogRows("Allocation", allocations, sourceMeta.allocations, "allocation", sourceMeta.from),
      ...entsogRows("Physical flow", flows, sourceMeta.physicalFlows, "physical_flow", sourceMeta.from),
    ];

    const t = sourceMeta.temperatures;
    const ahead = Math.min(sourceMeta.rangeFutureDays, WEATHER_MAX_AHEAD);
    inputs.push({
      id: "weather",
      label: "Belgrade temperature (actuals + forecast)",
      group: "Weather",
      observedDays: temps.filter((r) => r.temperature_c != null).map((r) => r.date),
      expectedFrom: sourceMeta.from,
      lagDays: -ahead,
      fetchedAt: t.fetchedAt,
      error: t.error,
      fallback:
        t.provider && t.provider !== "open-meteo"
          ? `Provider: ${t.provider}${t.warnings.length ? ` (${t.warnings.join(" ")})` : ""}`
          : t.warnings.length
            ? t.warnings.join(" ")
            : null,
    });

    if (extended && pricesQ.data) {
      for (const hub of Object.keys(pricesQ.data.hubs) as HubId[]) {
        const h = pricesQ.data.hubs[hub];
        const days = h.points.map((p) => p.date).filter((d): d is string => Boolean(d));
        const latest = [...days].sort().pop() ?? today;
        inputs.push({
          id: `price-${hub}`,
          label: `${HUBS[hub]?.name ?? hub} price`,
          group: "Prices",
          observedDays: days,
          // Exchanges skip weekends and holidays, so gaps are judged by the feed's own
          // schedule-aware status rather than by counting calendar days.
          expectedFrom: latest,
          lagDays: 0,
          fetchedAt: h.fetchedAt,
          error: h.status === "error" ? h.reason ?? "fetch failed" : null,
          unavailable: h.status === "unavailable" ? h.reason ?? "not available" : null,
          fallback: h.status === "cache" ? "Served from cache" : null,
          statusOverride: PRICE_STATUS[h.status],
        });
      }
    } else if (extended && pricesQ.isError) {
      inputs.push({
        id: "prices",
        label: "Hub prices",
        group: "Prices",
        observedDays: [],
        expectedFrom: today,
        lagDays: 0,
        error: "Price service unreachable",
      });
    }

    if (extended && agsiQ.data) {
      agsiQ.data.forEach((res, i) => {
        const c = AGSI_COUNTRIES[i];
        const days = res.data.filter((r) => r.gasInStorage != null).map((r) => r.gasDayStart);
        inputs.push({
          id: `agsi-${c.code}`,
          label: `Storage (AGSI) · ${c.label}`,
          group: "Storage",
          observedDays: days,
          expectedFrom: storageFrom,
          lagDays: AGSI_LAG_DAYS,
          fetchedAt: res.fetchedAt,
          unavailable: res.missingKey ? "AGSI API key not configured" : null,
          error: days.length ? null : res.error ?? null,
          fallback: days.length && res.error ? res.error : null,
        });
      });
    }

    return sortByConcern(inputs.map((i) => assessSource(i, today)));
  }, [live, allocations, flows, temps, today, sourceMeta, extended, pricesQ.data, pricesQ.isError, agsiQ.data, storageFrom]);

  const loading =
    live &&
    (sourceMeta.allocations.loading ||
      sourceMeta.physicalFlows.loading ||
      sourceMeta.temperatures.loading ||
      (extended && (pricesQ.isLoading || agsiQ.isLoading)));

  return { rows, loading, demo: !live, today };
}
