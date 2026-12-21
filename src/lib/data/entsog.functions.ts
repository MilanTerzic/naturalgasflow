// ENTSOG Transparency Platform — operational data, no token.
import { createServerFn } from "@tanstack/react-start";
import { ENTSOG_POINT_DIRECTIONS, mwhPerDayToMcmPerDay, type FlowPoint } from "@/lib/gas/config";
import { energyPerDayToMwh, isPlausiblePointMcm, MAX_PLAUSIBLE_POINT_MCM } from "@/lib/gas/units";
import type { FlowPointOperationalSource, FlowRow } from "@/lib/gas/types";

interface FetchFlowArgs {
  from: string;
  to: string;
  savedOnly?: boolean;
}

interface EntsogOperationalRow {
  pointKey?: string;
  pointDirection?: string;
  periodFrom?: string;
  periodTo?: string;
  periodType?: string;
  value?: number | null;
  unit?: string;
  indicator?: string;
  lastUpdateDateTime?: string;
}

type OperationalIndicator = "Physical Flow" | "Allocation" | "Renomination" | "Nomination";

type PrimaryOperationalSource = Extract<FlowPointOperationalSource, "physical_flow" | "allocation">;

const POINT_KEYS = Object.keys(ENTSOG_POINT_DIRECTIONS) as FlowPoint[];

interface DailyPick {
  value_mcm: number;
  unit: string;
  raw_value: number;
  last_update: string;
  period_type: string;
}

interface PointBundle {
  actual: Map<string, DailyPick>;
  renomination: Map<string, DailyPick>;
  nomination: Map<string, DailyPick>;
  /** Today's RBP day-ahead booking, set only when the renomination request failed. */
  rbpToday?: number | null;
}

interface CacheEntry {
  at: number;
  rows: FlowRow[];
  fetchedAt: string;
  sourceUpdatedAt: string;
}

const physicalFlowCache = new Map<string, CacheEntry>();
const allocationCache = new Map<string, CacheEntry>();

// Split [from,to] into ≤ chunkDays windows. ENTSOG rejects long ranges (HTTP 404)
// so we chunk into ~1-year slices and merge.
function isoChunks(from: string, to: string, chunkDays = 365): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  const start = new Date(`${from}T00:00:00Z`).getTime();
  const end = new Date(`${to}T00:00:00Z`).getTime();
  const step = chunkDays * 86_400_000;
  let s = start;
  while (s <= end) {
    const e = Math.min(s + step - 86_400_000, end);
    out.push([new Date(s).toISOString().slice(0, 10), new Date(e).toISOString().slice(0, 10)]);
    s = e + 86_400_000;
  }
  return out;
}

async function fetchPointChunk(
  pd: string,
  from: string,
  to: string,
  indicator: OperationalIndicator,
  savedOnly = false,
): Promise<EntsogOperationalRow[]> {
  const url =
    `https://transparency.entsog.eu/api/v1/operationaldata.json` +
    `?pointDirection=${encodeURIComponent(pd)}` +
    `&from=${from}&to=${to}` +
    `&indicator=${encodeURIComponent(indicator)}&periodType=day&limit=-1`;
  const { cachedEntsogFetch } = await import("./entsog-cache.server");
  const res = await cachedEntsogFetch(url, { headers: { accept: "application/json" } }, savedOnly);
  if (!res.ok) throw new Error(`ENTSOG ${pd} ${indicator} [${from}→${to}]: HTTP ${res.status}`);
  const json = (await res.json()) as {
    operationaldata?: EntsogOperationalRow[];
    operationalData?: EntsogOperationalRow[];
  };
  return json.operationaldata ?? json.operationalData ?? [];
}

async function fetchPoint(
  pd: string,
  from: string,
  to: string,
  indicator: OperationalIndicator,
  savedOnly = false,
  issues: string[] = [],
): Promise<Map<string, DailyPick>> {
  const chunks = isoChunks(from, to, 365);
  const results = await Promise.all(
    chunks.map(async ([f, t]) => {
      try {
        return await fetchPointChunk(pd, f, t, indicator, savedOnly);
      } catch (err) {
        console.warn(`[ENTSOG] chunk failed ${pd} ${indicator} ${f}→${t}:`, err);
        // A failed window is a gap, not an empty period: report it.
        issues.push(`ENTSOG ${indicator} ${pd} ${f}→${t} unavailable; those days are missing.`);
        return [] as EntsogOperationalRow[];
      }
    }),
  );
  const rows = results.flat();

  // De-duplication: group by gas day and retain the latest revision.
  const byDate = new Map<string, DailyPick>();
  const droppedUnits = new Set<string>();
  let dropped = 0;
  const implausible: string[] = [];
  for (const r of rows) {
    if (r.value == null || !r.periodFrom) continue;
    const date = r.periodFrom.slice(0, 10);
    // Explicit units only (kWh/d, MWh/d, GWh/d). Missing or unknown units are dropped and
    // reported, never assumed to be kWh/d.
    const mwh = energyPerDayToMwh(r.value, r.unit);
    if (mwh == null) {
      dropped += 1;
      droppedUnits.add(r.unit ?? "(none)");
      continue;
    }
    const mcm = mwhPerDayToMcmPerDay(mwh);
    // A publication error (e.g. a wrong unit or scale at the TSO) is dropped, so an earlier
    // revision or the next source (allocation, nomination) is used instead of an absurd number.
    if (!isPlausiblePointMcm(mcm)) {
      implausible.push(`${date} ${Math.round(mcm).toLocaleString("en-US")}`);
      continue;
    }

    const lastUpdate = r.lastUpdateDateTime ?? "";
    const prev = byDate.get(date);
    if (!prev || lastUpdate >= prev.last_update) {
      byDate.set(date, {
        value_mcm: mcm,
        unit: r.unit as string,
        raw_value: r.value,
        last_update: lastUpdate,
        period_type: r.periodType ?? "day",
      });
    }
  }
  if (dropped > 0) {
    issues.push(
      `ENTSOG ${indicator} ${pd}: ${dropped} value(s) dropped, unknown unit ${Array.from(droppedUnits).join(", ")}.`,
    );
  }
  if (implausible.length > 0) {
    issues.push(
      `ENTSOG ${indicator} ${pd}: implausible value(s) dropped (> ${MAX_PLAUSIBLE_POINT_MCM} mcm/d): ${implausible.join(", ")}.`,
    );
  }
  return byDate;
}

function belgradeDateIso() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Belgrade",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function pickForDate(
  bundle: PointBundle,
  date: string,
  today: string,
  primarySource: PrimaryOperationalSource,
  rbpToday: number | null = null,
): {
  pick?: DailyPick;
  source?: FlowPointOperationalSource;
} {
  // Physical Flow for the current gas day is an intraday running total (e.g. Horgoš
  // 70.9 GWh at 14:21 vs ~238 GWh for the full day), so it is never a daily value:
  // today falls through to the nomination substitutes below.
  const partialToday = primarySource === "physical_flow" && date === today;
  const actual = partialToday ? undefined : bundle.actual.get(date);
  if (actual) return { pick: actual, source: primarySource };

  // Nomination data is a provisional substitute only for the current day.
  if (date !== today) return {};
  const renomination = bundle.renomination.get(date);
  if (renomination) return { pick: renomination, source: "renomination" };
  // Renomination request failed (Kiskundorozsma HU only): the morning nomination predates the
  // day-ahead auction, so today's RBP day-ahead booking is the better stand-in.
  if (rbpToday != null)
    return {
      pick: {
        value_mcm: rbpToday,
        unit: "mcm/d",
        raw_value: rbpToday,
        last_update: "",
        period_type: "day",
      },
      source: "rbp_booked",
    };
  const nomination = bundle.nomination.get(date);
  if (nomination) return { pick: nomination, source: "nomination" };
  return {};
}

function inferPointSource(
  row: FlowRow | undefined,
  key: FlowPoint,
  primarySource: PrimaryOperationalSource,
): FlowPointOperationalSource | undefined {
  if (!row) return undefined;
  const explicit = row.point_source?.[key];
  if (explicit) return explicit;
  if (row.published_points?.includes(key)) return primarySource;
  return undefined;
}

function sourceRank(
  source: FlowPointOperationalSource | undefined,
  primarySource: PrimaryOperationalSource,
) {
  if (source === primarySource) return 3;
  if (source === "renomination") return 2;
  if (source === "rbp_booked") return 1.5;
  if (source === "nomination") return 1;
  return 0;
}

async function fetchEntsogOperationalSeries({
  data,
  primaryIndicator,
  primarySource,
  cache,
}: {
  data: FetchFlowArgs;
  primaryIndicator: Extract<OperationalIndicator, "Physical Flow" | "Allocation">;
  primarySource: PrimaryOperationalSource;
  cache: Map<string, CacheEntry>;
}): Promise<{
  data: FlowRow[];
  error: string | null;
  /** Gaps, dropped values and stale-cache use; shown to the user, never hidden. */
  warnings: string[];
  fetchedAt: string;
  sourceUpdatedAt: string;
}> {
  const cacheKey = `${data.from}|${data.to}`;
  const cached = cache.get(cacheKey);
  const now = Date.now();
  const issues: string[] = [];

  try {
    const today = belgradeDateIso();
    const includesToday = data.from <= today && today <= data.to;

    const perPoint = await Promise.all(
      POINT_KEYS.map(async (key) => {
        const pd = ENTSOG_POINT_DIRECTIONS[key];
        const renominationIssues: string[] = [];
        const [actual, renomination, nomination] = await Promise.all([
          fetchPoint(pd, data.from, data.to, primaryIndicator, data.savedOnly, issues),
          includesToday
            ? fetchPoint(pd, today, today, "Renomination", data.savedOnly, renominationIssues)
            : Promise.resolve(new Map<string, DailyPick>()),
          includesToday
            ? fetchPoint(pd, today, today, "Nomination", data.savedOnly, issues)
            : Promise.resolve(new Map<string, DailyPick>()),
        ]);

        console.log(
          `[ENTSOG ${primaryIndicator}] ${key}: actual=${actual.size}, ` +
            `renomination=${renomination.size}, nomination=${nomination.size} ` +
            `(window ${data.from} → ${data.to})`,
        );
        issues.push(...renominationIssues);
        // Kiskundorozsma HU: when the renomination request fails, today's RBP day-ahead
        // booking stands in (the nomination is made before the day-ahead auction).
        let rbpToday: number | null = null;
        if (key === "kiskundorozsma_hu" && renominationIssues.length && !renomination.has(today)) {
          const { rbpDayAheadBookedMcm } = await import("./rbp-bookings.functions");
          const { RBP_KKD1 } = await import("@/lib/rbp/bookings");
          rbpToday = await rbpDayAheadBookedMcm(RBP_KKD1, "HU→RS (flow)", today);
          if (rbpToday != null)
            issues.push(
              `ENTSOG Renomination Kiskundorozsma HU ${today} unavailable; using the RBP day-ahead booking ${rbpToday.toFixed(2)} mcm/d instead of the nomination.`,
            );
        }
        return [key, { actual, renomination, nomination, rbpToday } as PointBundle] as const;
      }),
    );

    const allDates = new Set<string>();
    for (const [, bundle] of perPoint) {
      for (const d of bundle.actual.keys()) allDates.add(d);
      for (const d of bundle.renomination.keys()) allDates.add(d);
      for (const d of bundle.nomination.keys()) allDates.add(d);
    }
    const dates = Array.from(allDates).sort();
    const fetchedAt = new Date().toISOString();
    let sourceUpdatedAt = "";

    const rows: FlowRow[] = dates.map((date) => {
      const publishedPoints: FlowPoint[] = [];
      const provisionalPoints: FlowPoint[] = [];
      const pointSource: Partial<Record<FlowPoint, FlowPointOperationalSource>> = {};
      const pointLastUpdate: Partial<Record<FlowPoint, string>> = {};
      const row: FlowRow = {
        date,
        kiskundorozsma_hu: 0,
        kireevo: 0,
        kiskundorozsma_2: 0,
        kalotina: 0,
        published_points: publishedPoints,
        provisional_points: provisionalPoints,
        point_source: pointSource,
        point_last_update: pointLastUpdate,
        fetched_at: fetchedAt,
      };

      for (const [key, bundle] of perPoint) {
        const { pick, source } = pickForDate(bundle, date, today, primarySource, bundle.rbpToday);
        if (!pick || !source) continue;
        row[key] = +pick.value_mcm.toFixed(4);
        pointSource[key] = source;
        pointLastUpdate[key] = pick.last_update;
        if (source === primarySource) publishedPoints.push(key);
        else provisionalPoints.push(key);
        if (pick.last_update > sourceUpdatedAt) sourceUpdatedAt = pick.last_update;
      }
      return row;
    });

    // Treat an empty result as a soft failure and prefer stale cache.
    if (rows.length === 0 && cached) {
      console.warn(
        `[ENTSOG ${primaryIndicator}] empty response, serving stale cache fetched ${cached.fetchedAt}`,
      );
      return {
        data: cached.rows,
        error: null,
        warnings: [
          ...issues,
          `ENTSOG ${primaryIndicator} returned no rows; showing data fetched ${cached.fetchedAt}.`,
        ],
        fetchedAt: cached.fetchedAt,
        sourceUpdatedAt: cached.sourceUpdatedAt,
      };
    }

    // Merge point-by-point with the previous cache. Preserve the strongest
    // evidence for the selected series: primary actual > renomination > nomination.
    let merged = rows;
    if (cached) {
      const byDate = new Map<string, FlowRow>();
      for (const r of cached.rows) byDate.set(r.date, r);

      for (const fresh of rows) {
        const prev = byDate.get(fresh.date);
        if (!prev) {
          byDate.set(fresh.date, fresh);
          continue;
        }

        const combined: FlowRow = {
          ...prev,
          ...fresh,
          published_points: [],
          provisional_points: [],
          point_source: {},
          point_last_update: {},
          fetched_at: fetchedAt,
        };

        for (const key of POINT_KEYS) {
          const freshSource = inferPointSource(fresh, key, primarySource);
          const prevSource = inferPointSource(prev, key, primarySource);
          const freshUpdated = fresh.point_last_update?.[key] ?? "";
          const prevUpdated = prev.point_last_update?.[key] ?? "";

          let useFresh = false;
          if (freshSource && !prevSource) useFresh = true;
          else if (freshSource && prevSource) {
            const freshRank = sourceRank(freshSource, primarySource);
            const prevRank = sourceRank(prevSource, primarySource);
            useFresh =
              freshRank > prevRank || (freshRank === prevRank && freshUpdated >= prevUpdated);
          }

          const chosenRow = useFresh ? fresh : prev;
          const chosenSource = useFresh ? freshSource : prevSource;
          const chosenUpdate = useFresh ? freshUpdated : prevUpdated;
          if (!chosenSource) continue;

          combined[key] = chosenRow[key];
          if (combined.point_source) combined.point_source[key] = chosenSource;
          if (combined.point_last_update) combined.point_last_update[key] = chosenUpdate;
          if (chosenSource === primarySource) combined.published_points?.push(key);
          else combined.provisional_points?.push(key);
          if (chosenUpdate > sourceUpdatedAt) sourceUpdatedAt = chosenUpdate;
        }

        byDate.set(fresh.date, combined);
      }

      merged = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
      if (cached.sourceUpdatedAt > sourceUpdatedAt) sourceUpdatedAt = cached.sourceUpdatedAt;
    }

    cache.set(cacheKey, {
      at: now,
      rows: merged,
      fetchedAt,
      sourceUpdatedAt,
    });
    return { data: merged, error: null, warnings: issues, fetchedAt, sourceUpdatedAt };
  } catch (err) {
    console.error(`ENTSOG ${primaryIndicator} fetch failed`, err);
    if (cached) {
      console.warn(
        `[ENTSOG ${primaryIndicator}] serving stale cache fetched ${cached.fetchedAt} after error`,
      );
      return {
        data: cached.rows,
        error: null,
        warnings: [
          ...issues,
          `ENTSOG ${primaryIndicator} request failed; showing data fetched ${cached.fetchedAt}.`,
        ],
        fetchedAt: cached.fetchedAt,
        sourceUpdatedAt: cached.sourceUpdatedAt,
      };
    }
    return {
      data: [],
      error: err instanceof Error ? err.message : "Unknown error",
      warnings: issues,
      fetchedAt: new Date().toISOString(),
      sourceUpdatedAt: "",
    };
  }
}

export const fetchEntsogFlows = createServerFn({ method: "POST" })
  .inputValidator((d: FetchFlowArgs) => d)
  .handler(async ({ data }) =>
    fetchEntsogOperationalSeries({
      data,
      primaryIndicator: "Physical Flow",
      primarySource: "physical_flow",
      cache: physicalFlowCache,
    }),
  );

export const fetchEntsogAllocations = createServerFn({ method: "POST" })
  .inputValidator((d: FetchFlowArgs) => d)
  .handler(async ({ data }) =>
    fetchEntsogOperationalSeries({
      data,
      primaryIndicator: "Allocation",
      primarySource: "allocation",
      cache: allocationCache,
    }),
  );
