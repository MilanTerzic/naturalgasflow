// RBP auction allocations (booked via RBP) for the Serbian border points, from RBP's
// public capacity-auction API. Closed yearly, quarterly, monthly and day-ahead auctions;
// within-day auctions are left out (hundreds per day, negligible volumes).
import { createServerFn } from "@tanstack/react-start";
import {
  productReserves,
  type ProductReserve,
  auctionDayResults,
  type AuctionDayResult,
  aggregatePointByDay,
  dailyBookings,
  dayAheadStatus,
  addMonths,
  isMonthlyAuctionDay,
  monthlyBookings,
  type MonthlyAuctionState,
  type MonthlyBookingLine,
  dayAheadWithFailures,
  withRetry,
  parseRbpRow,
  RBP_PRODUCTS,
  RBP_SERBIAN_POINTS,
  type RbpAllocation,
  type RbpApiRow,
  type DayAheadStatus,
  type RbpDay,
} from "@/lib/rbp/bookings";

const RBP_URL = "https://ipnew.rbp.eu/Rbp.eu/api/RBPPublic/GetCapacityAuctionList";
const PAGE = 500;
const MAX_PAGES = 8;
const TIMEOUT_MS = 15_000;
const TTL_MS = 30 * 60 * 1000;
// While the last day's day-ahead results are not final, re-read RBP every few minutes so
// the newsletter's wait loop sees them as soon as they are published.
const TTL_PENDING_MS = 2 * 60 * 1000;

export interface RbpPointBookings {
  name: string;
  label: string;
  corridor: string | null;
  days: RbpDay[];
  /** Closed auctions with a published allocation > 0, newest first. */
  auctions: RbpAllocation[];
  /** All closed Day-ahead allocations > 0 in the window (uncapped), for daily-booking alerts. */
  daily: RbpAllocation[];
  unpublished: number;
}

export interface RbpBookingsResponse {
  points: RbpPointBookings[];
  /** False when RBP returned closed auctions but none carried an allocation field. */
  allocationPublished: boolean;
  /**
   * Day-ahead results status for the last gas day of the window (to − 1, normally D+1).
   * Not final while any point's day-ahead rows could not be read (`failedPoints`, labels).
   */
  dayAhead: DayAheadStatus & { failedPoints: string[] };
  warnings: string[];
  fetchedAt: string;
}

const cache = new Map<string, { at: number; ttl: number; res: RbpBookingsResponse }>();

function shiftDay(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

async function post(body: unknown): Promise<{ success?: boolean; data?: RbpApiRow[] }> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(RBP_URL, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(body),
      signal: ctrl.signal,
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as { success?: boolean; data?: RbpApiRow[] };
  } finally {
    clearTimeout(t);
  }
}

async function fetchAll(filter: unknown[]): Promise<RbpApiRow[]> {
  const out: RbpApiRow[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const json = await withRetry(async () => {
      const res = await post({
        start: page * PAGE,
        limit: PAGE,
        sort: [{ property: "CapacityValidFromUTC", direction: "DESC" }],
        filter,
      });
      if (!res.success) throw new Error("unsuccessful response");
      return res;
    });
    const rows = json.data ?? [];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

async function fetchPoint(
  point: string,
  from: string,
  to: string,
  warnings: string[],
  failed: Set<string>,
) {
  const window = [
    { property: "NetworkPointName", comparison: "eq", value: point },
    { property: "CapacityValidFromUTC", comparison: "lt", value: `${to}T00:00:00` },
    { property: "CapacityValidToUTC", comparison: "gt", value: `${from}T00:00:00` },
  ];
  // Products are read in parallel: with retries, sequential reads of a point that keeps
  // timing out would exceed the newsletter's 3-minute RBP deadline (4 × ~50 s).
  const perProduct = await Promise.all(
    RBP_PRODUCTS.map(async (product) => {
      try {
        return await fetchAll([
          ...window,
          { property: "ProductType", comparison: "eq", value: product },
        ]);
      } catch (err) {
        failed.add(product);
        warnings.push(
          `RBP ${point} ${product}: ${err instanceof Error ? err.message : "unavailable"}`,
        );
        return [] as RbpApiRow[];
      }
    }),
  );
  return perProduct.flat();
}

/**
 * Day-ahead capacity booked on RBP for one point, flow direction and gas day (the auction is
 * held the day before), mcm/d: the larger of the two sides, closed auctions with a published
 * allocation only. null when nothing was booked or RBP could not be read.
 */
export async function rbpDayAheadBookedMcm(
  point: string,
  direction: string,
  day: string,
): Promise<number | null> {
  try {
    const rows = await fetchAll([
      { property: "NetworkPointName", comparison: "eq", value: point },
      { property: "ProductType", comparison: "eq", value: "Day ahead" },
      { property: "CapacityValidFromUTC", comparison: "lt", value: `${shiftDay(day, 1)}T00:00:00` },
      { property: "CapacityValidToUTC", comparison: "gt", value: `${day}T00:00:00` },
    ]);
    const allocs = rows
      .filter((r) => /closed|finished|allocated/i.test(r.status ?? ""))
      .map(parseRbpRow)
      .filter((a): a is RbpAllocation => a !== null && a.point === point);
    const seen = new Set<string>();
    const unique = allocs.filter((a) =>
      seen.has(a.auctionCode) ? false : (seen.add(a.auctionCode), true),
    );
    const lines = dailyBookings(unique, [day]).filter((b) => b.direction === direction);
    return lines.length ? Math.max(...lines.map((b) => b.mcm)) : null;
  } catch {
    return null;
  }
}

export const fetchRbpBookings = createServerFn({ method: "POST" })
  .inputValidator((d: { from: string; to: string; force?: number | boolean }) => d)
  .handler(async ({ data }): Promise<RbpBookingsResponse> => {
    const key = `${data.from}|${data.to}`;
    const hit = cache.get(key);
    if (!data.force && hit && Date.now() - hit.at < hit.ttl) return hit.res;

    const warnings: string[] = [];
    let closedSeen = 0;
    let fieldSeen = false;
    const allRaw: RbpApiRow[] = [];
    const failedPoints: string[] = [];
    const points = await Promise.all(
      RBP_SERBIAN_POINTS.map(async (p) => {
        const failed = new Set<string>();
        const raw = await fetchPoint(p.name, data.from, data.to, warnings, failed);
        if (failed.has("Day ahead")) failedPoints.push(p.label);
        allRaw.push(...raw.filter((r) => r.networkPointName === p.name));
        for (const r of raw) {
          if (/closed|finished|allocated/i.test(r.status ?? "")) {
            closedSeen++;
            if (r.unitsAllocated !== undefined) fieldSeen = true;
          }
        }
        const parsed = raw
          .filter((r) => /closed|finished|allocated/i.test(r.status ?? ""))
          .map(parseRbpRow)
          .filter((a): a is RbpAllocation => a !== null && a.point === p.name);
        const seen = new Set<string>();
        const unique = parsed.filter((a) =>
          seen.has(a.auctionCode) ? false : (seen.add(a.auctionCode), true),
        );
        const { days, unpublished } = aggregatePointByDay(unique, data.from, data.to);
        return {
          ...p,
          days,
          unpublished,
          daily: unique.filter((a) => a.product === "Day ahead" && (a.allocatedMcm ?? 0) > 0),
          auctions: unique
            .filter((a) => (a.allocatedMcm ?? 0) > 0)
            .sort((a, b) => b.from.localeCompare(a.from))
            .slice(0, 60),
        };
      }),
    );

    const dayAhead = dayAheadWithFailures(
      dayAheadStatus(allRaw, shiftDay(data.to, -1)),
      failedPoints,
    );
    if (warnings.length) console.warn(`[rbp] ${warnings.join(" | ")}`);
    const res: RbpBookingsResponse = {
      points,
      allocationPublished: closedSeen === 0 || fieldSeen,
      dayAhead,
      warnings,
      fetchedAt: new Date().toISOString(),
    };
    // Short TTL only while tomorrow's (or today's) results are still coming in.
    const tomorrow = shiftDay(new Date().toISOString().slice(0, 10), 1);
    const waiting = !dayAhead.final && dayAhead.day <= tomorrow;
    // A partial read is never cached: the next request must try RBP again.
    if (closedSeen > 0 && warnings.length === 0)
      cache.set(key, { at: Date.now(), ttl: waiting ? TTL_PENDING_MS : TTL_MS, res });
    return res;
  });

const auctionDayCache = new Map<string, { at: number; res: RbpAuctionDayResponse }>();

export interface RbpAuctionDayResponse {
  day: string;
  product: "Monthly";
  /** Empty when no such auction ran on the day (the newsletter then shows nothing). */
  results: AuctionDayResult[];
  warnings: string[];
}

/**
 * Monthly auctions that ran on `day` (CAM calendar: the third Monday of the month for the
 * next month) at the Serbian RBP points, both sides, with offered, allocated and premium.
 */
export const fetchRbpAuctionDay = createServerFn({ method: "POST" })
  .inputValidator((d: { day: string }) => d)
  .handler(async ({ data }): Promise<RbpAuctionDayResponse> => {
    const hit = auctionDayCache.get(data.day);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.res;
    const warnings: string[] = [];
    const rows: RbpApiRow[] = [];
    await Promise.all(
      RBP_SERBIAN_POINTS.map(async (p) => {
        try {
          const got = await fetchAll([
            { property: "NetworkPointName", comparison: "eq", value: p.name },
            { property: "ProductType", comparison: "eq", value: "Monthly" },
            { property: "CapacityValidFromUTC", comparison: "gt", value: `${data.day}T00:00:00` },
          ]);
          rows.push(...got.filter((r) => r.networkPointName === p.name));
        } catch (err) {
          warnings.push(
            `RBP ${p.name} Monthly: ${err instanceof Error ? err.message : "unavailable"}`,
          );
        }
      }),
    );
    const res: RbpAuctionDayResponse = {
      day: data.day,
      product: "Monthly",
      results: auctionDayResults(rows, data.day, "Monthly"),
      warnings,
    };
    if (!warnings.length) auctionDayCache.set(data.day, { at: Date.now(), res });
    return res;
  });

const reserveCache = new Map<string, { at: number; res: RbpProductReservesResponse }>();

export interface RbpProductReservesResponse {
  product: "Monthly" | "Quarterly";
  from: string;
  reserves: ProductReserve[];
  warnings: string[];
}

/** Reserve prices of one forward product (Monthly or Quarterly starting `from`) at the Serbian points. */
export const fetchRbpProductReserves = createServerFn({ method: "POST" })
  .inputValidator((d: { product: "Monthly" | "Quarterly"; from: string }) => d)
  .handler(async ({ data }): Promise<RbpProductReservesResponse> => {
    const key = `${data.product}|${data.from}`;
    const hit = reserveCache.get(key);
    if (hit && Date.now() - hit.at < 6 * 60 * 60 * 1000) return hit.res;
    const warnings: string[] = [];
    const rows: RbpApiRow[] = [];
    await Promise.all(
      RBP_SERBIAN_POINTS.map(async (p) => {
        try {
          const got = await fetchAll([
            { property: "NetworkPointName", comparison: "eq", value: p.name },
            { property: "ProductType", comparison: "eq", value: data.product },
            {
              property: "CapacityValidFromUTC",
              comparison: "gt",
              value: `${shiftDay(data.from, -1)}T00:00:00`,
            },
            {
              property: "CapacityValidFromUTC",
              comparison: "lt",
              value: `${shiftDay(data.from, 1)}T00:00:00`,
            },
          ]);
          rows.push(...got.filter((r) => r.networkPointName === p.name));
        } catch (err) {
          warnings.push(
            `RBP ${p.name} ${data.product}: ${err instanceof Error ? err.message : "unavailable"}`,
          );
        }
      }),
    );
    const res = {
      product: data.product,
      from: data.from,
      reserves: productReserves(rows, data.product, data.from),
      warnings,
    };
    if (!warnings.length) reserveCache.set(key, { at: Date.now(), res });
    return res;
  });

const monthlyCache = new Map<string, { at: number; ttl: number; res: RbpMonthlyBookingsResponse }>();

export interface RbpMonthlyBookingsResponse {
  /** Current month and the next one ("YYYY-MM"). */
  months: string[];
  /** Lines with capacity booked in a Monthly auction; borders with nothing booked are left out. */
  lines: MonthlyBookingLine[];
  state: Record<string, MonthlyAuctionState>;
  /** True on the monthly auction day (third Monday) once the next month's results are final. */
  auctionDay: boolean;
  nextMonthFinal: boolean;
  warnings: string[];
}

/**
 * Capacity booked in RBP Monthly auctions for the current and the next month at the Serbian
 * points, both sides. On the auction day (third Monday, results ~17:00 CET) RBP is re-read
 * every few minutes until the next month's auctions are all closed.
 */
export const fetchRbpMonthlyBookings = createServerFn({ method: "POST" })
  .inputValidator((d: { today: string; force?: number | boolean }) => d)
  .handler(async ({ data }): Promise<RbpMonthlyBookingsResponse> => {
    const hit = monthlyCache.get(data.today);
    if (!data.force && hit && Date.now() - hit.at < hit.ttl) return hit.res;
    const cur = data.today.slice(0, 7);
    const months = [cur, addMonths(cur, 1)];
    const warnings: string[] = [];
    const rows: RbpApiRow[] = [];
    await Promise.all(
      RBP_SERBIAN_POINTS.map(async (p) => {
        try {
          const got = await fetchAll([
            { property: "NetworkPointName", comparison: "eq", value: p.name },
            { property: "ProductType", comparison: "eq", value: "Monthly" },
            {
              property: "CapacityValidFromUTC",
              comparison: "gt",
              value: `${shiftDay(`${cur}-01`, -1)}T00:00:00`,
            },
            {
              property: "CapacityValidFromUTC",
              comparison: "lt",
              value: `${addMonths(cur, 2)}-01T00:00:00`,
            },
          ]);
          rows.push(...got.filter((r) => r.networkPointName === p.name));
        } catch (err) {
          warnings.push(
            `RBP ${p.name} Monthly: ${err instanceof Error ? err.message : "unavailable"}`,
          );
        }
      }),
    );
    const { lines, state } = monthlyBookings(rows, months);
    const next = state[months[1]];
    const nextMonthFinal = next.done > 0 && next.pending === 0 && warnings.length === 0;
    const auctionDay = isMonthlyAuctionDay(data.today);
    const res: RbpMonthlyBookingsResponse = {
      months,
      lines,
      state,
      auctionDay,
      nextMonthFinal,
      warnings,
    };
    if (warnings.length) console.warn(`[rbp monthly] ${warnings.join(" | ")}`);
    else
      monthlyCache.set(data.today, {
        at: Date.now(),
        ttl: auctionDay && !nextMonthFinal ? TTL_PENDING_MS : TTL_MS,
        res,
      });
    return res;
  });
