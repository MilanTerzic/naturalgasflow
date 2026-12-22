// RBP (Regional Booking Platform) auction allocations for the Serbian border points.
// Pure module: parsing, unit conversion and per-gas-day aggregation. No framework imports.
//
// Units differ by offering TSO: Gastrans offers in kWh/h, Transportgas Srbija in kWh/d.
// The API states the unit in reservePriceUnitExitTSO / reservePriceUnitEntryTSO
// ("kWh/h/month", "kWh/d/day", …), which is what we read; we never guess from the TSO name.
// Allocated capacity is RBP's "unitsAllocated" ("Allocated capacity" in RBP exports),
// published on closed auctions. These are auction allocations only: long-term contracts
// signed outside RBP are not in them.

export const RBP_PRODUCTS = ["Yearly", "Quarterly", "Monthly", "Day ahead"] as const;
export type RbpProduct = (typeof RBP_PRODUCTS)[number];

export interface RbpPoint {
  /** RBP NetworkPointName, exactly as RBP spells it. */
  name: string;
  label: string;
  /** Balkan-map corridor this point belongs to, when there is one. */
  corridor: string | null;
}

export const RBP_SERBIAN_POINTS: RbpPoint[] = [
  {
    name: "Kireevo (BG) / Zaychar (RS)",
    label: "Kireevo / Zaychar",
    corridor: "bg_rs_kz",
  },
  { name: "Kiskundorozsma 2", label: "Kiskundorozsma 2 / Horgoš", corridor: "rs_hu_2" },
  {
    name: "Serbia Virtual Point Gastrans",
    label: "Serbia VP Gastrans ↔ Transportgas",
    corridor: null,
  },
  {
    name: "Kalotina (BG)/Dimitrovgrad (RS)",
    label: "Kalotina / Dimitrovgrad",
    corridor: "bg_rs_kal",
  },
  {
    name: "Kiskundorozsma (HU) / Kiskundorozsma (RS)",
    label: "Kiskundorozsma 1 (HU / RS)",
    corridor: "hu_rs_1",
  },
  { name: "IP Loznica", label: "Loznica / Zvornik RS→BA (Transportgas)", corridor: "rs_ba_zv" },
];

/** Subset of the RBP public API row we use. */
export interface RbpApiRow {
  auctionCode?: string;
  networkPointName?: string;
  productType?: string;
  status?: string;
  capacityValidFromUTC?: string;
  capacityValidToUTC?: string;
  offeredCapacity?: number | null;
  unitsAllocated?: number | null;
  reservePriceUnitExitTSO?: string;
  reservePriceUnitEntryTSO?: string;
  exitTSOName?: string;
  entryTSOName?: string;
  offeringTSO?: string;
  allocatedClearingUnitPriceExitTso?: number | null;
  allocatedClearingUnitPriceEntryTso?: number | null;
  reservePriceExitTSO?: number | null;
  reservePriceEntryTSO?: number | null;
  /** Reserve price converted by RBP, €/MWh (missing for some TSOs). */
  reservePriceEurMWh?: number | null;
  /** When bidding opened / closed, UTC. */
  openingTimeUTC?: string;
  closedTimeUTC?: string;
  /** RBP product name, e.g. "2026/2027 JAN". */
  instrument?: string;
  currencyExitTSO?: string;
  currencyEntryTSO?: string;
}

export interface RbpAllocation {
  auctionCode: string;
  point: string;
  product: string;
  status: string;
  /** Gas day the capacity starts (inclusive) and ends (exclusive), YYYY-MM-DD. */
  from: string;
  to: string;
  exitTso: string;
  entryTso: string;
  offeringTso: string;
  unit: "kWh/h" | "kWh/d";
  offeredMcm: number | null;
  /** null when RBP published no allocation for the auction. */
  allocatedMcm: number | null;
}

const MCM_TO_KWH = 10.55e6; // 1 mcm = 10.55 GWh

/** "kWh/h/month" → "kWh/h"; anything we do not recognise → null (row is skipped, not guessed). */
export function rbpUnit(row: RbpApiRow): "kWh/h" | "kWh/d" | null {
  const u = `${row.reservePriceUnitExitTSO ?? ""} ${row.reservePriceUnitEntryTSO ?? ""}`;
  const hasH = /kWh\/h/i.test(u);
  const hasD = /kWh\/d/i.test(u);
  if (hasH && !hasD) return "kWh/h";
  if (hasD && !hasH) return "kWh/d";
  return null;
}

export function toMcmPerDay(
  value: number | null | undefined,
  unit: "kWh/h" | "kWh/d",
): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  const kwhPerDay = unit === "kWh/h" ? value * 24 : value;
  return kwhPerDay / MCM_TO_KWH;
}

/** RBP validity starts at the gas-day start (04:00/05:00 UTC), so the date part is the gas day. */
const gasDay = (iso: string | undefined) => (iso ?? "").slice(0, 10);

export function parseRbpRow(row: RbpApiRow): RbpAllocation | null {
  const unit = rbpUnit(row);
  const from = gasDay(row.capacityValidFromUTC);
  const to = gasDay(row.capacityValidToUTC);
  if (!unit || !from || !to || !row.networkPointName) return null;
  return {
    auctionCode: row.auctionCode ?? "",
    point: row.networkPointName,
    product: row.productType ?? "",
    status: row.status ?? "",
    from,
    to,
    exitTso: row.exitTSOName ?? "",
    entryTso: row.entryTSOName ?? "",
    offeringTso: row.offeringTSO ?? "",
    unit,
    offeredMcm: toMcmPerDay(row.offeredCapacity, unit),
    allocatedMcm: row.unitsAllocated == null ? null : toMcmPerDay(Number(row.unitsAllocated), unit),
  };
}

export interface RbpDay {
  date: string;
  /** Sum of allocations in force on the gas day, by product. */
  byProduct: Partial<Record<RbpProduct, number>>;
  total: number;
}

function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Per gas day in [from, to): the allocated capacity of every closed auction whose validity
 * covers that day, split by product. Auctions without a published allocation are skipped
 * (they are counted in `unpublished`), never treated as zero.
 */
export function aggregateByDay(
  allocations: RbpAllocation[],
  from: string,
  to: string,
): { days: RbpDay[]; unpublished: number } {
  const days: RbpDay[] = [];
  const index = new Map<string, RbpDay>();
  for (let d = from; d < to; d = addDays(d, 1)) {
    const day: RbpDay = { date: d, byProduct: {}, total: 0 };
    days.push(day);
    index.set(d, day);
  }
  let unpublished = 0;
  for (const a of allocations) {
    if (a.allocatedMcm == null) {
      unpublished++;
      continue;
    }
    if (a.allocatedMcm <= 0) continue;
    const product = (RBP_PRODUCTS as readonly string[]).includes(a.product)
      ? (a.product as RbpProduct)
      : null;
    if (!product) continue;
    for (let d = a.from < from ? from : a.from; d < a.to && d < to; d = addDays(d, 1)) {
      const day = index.get(d);
      if (!day) continue;
      day.byProduct[product] = (day.byProduct[product] ?? 0) + a.allocatedMcm;
      day.total += a.allocatedMcm;
    }
  }
  for (const d of days) {
    d.total = +d.total.toFixed(4);
    for (const k of Object.keys(d.byProduct) as RbpProduct[])
      d.byProduct[k] = +(d.byProduct[k] as number).toFixed(4);
  }
  return { days, unpublished };
}

// ------------------------------------------------------------------ daily bookings by TSO

export type RbpTsoGroup = "Gastrans" | "Transportgas Srbija" | "FGSZ" | "Bulgartransgaz";

export interface DailyBooking {
  /** Gas day the capacity is valid for. */
  day: string;
  tso: RbpTsoGroup;
  point: string;
  /** Short flow description, e.g. "BG→RS (flow)" or "RS→BG (reverse)". */
  direction: string;
  reverse: boolean;
  mcm: number;
  auctions: number;
}

/** RBP spells KKD1 (Kiskundorozsma HU→RS into Transportgas) like this. */
export const RBP_KKD1 = "Kiskundorozsma (HU) / Kiskundorozsma (RS)";

/**
 * Offering TSO → tracker group. Each side of a border is its own RBP auction (exit side sold
 * by one TSO, entry side by the other), so both sides are tracked as separate lines:
 * Bulgartransgaz at Kireevo and Kalotina, FGSZ at both Kiskundorozsma points. A bundled
 * product shows the same energy on both sides; an unbundled one only on the side bought
 * (e.g. FGSZ RS→HU exit at KKD2 bought on top of Gastrans capacity held long term).
 * `bookingTotals` counts each point and direction once, so sides are never added up.
 */
const tsoGroup = (name: string, point: string): RbpTsoGroup | null =>
  /gastrans/i.test(name)
    ? "Gastrans"
    : /transportgas/i.test(name)
      ? "Transportgas Srbija"
      : /fgsz/i.test(name) && (point === RBP_KKD1 || point === "Kiskundorozsma 2")
        ? "FGSZ"
        : /bulgartransgaz/i.test(name) &&
            (point.startsWith("Kireevo") || point.startsWith("Kalotina"))
          ? "Bulgartransgaz"
          : null;

/** Which country's side of the point a TSO sells (null at the Serbian virtual point). */
export function bookingSide(tso: RbpTsoGroup, point: string): "BG" | "RS" | "HU" | null {
  if (point.startsWith("Serbia Virtual")) return null;
  return tso === "Bulgartransgaz" ? "BG" : tso === "FGSZ" ? "HU" : "RS";
}

/**
 * Tracker lines shown every day even with nothing booked: the flow direction of every Serbian
 * RBP point, one line per side (in flow order: exit TSO first, entry TSO second).
 * Reverse directions are added only when they were booked in the window.
 */
export const BOOKING_TRACKER_LINES: Array<{
  point: string;
  tso: RbpTsoGroup;
  direction: string;
}> = [
  { point: "Kireevo (BG) / Zaychar (RS)", tso: "Bulgartransgaz", direction: "BG→RS (flow)" },
  { point: "Kireevo (BG) / Zaychar (RS)", tso: "Gastrans", direction: "BG→RS (flow)" },
  { point: "Kiskundorozsma 2", tso: "Gastrans", direction: "RS→HU (flow)" },
  { point: "Kiskundorozsma 2", tso: "FGSZ", direction: "RS→HU (flow)" },
  {
    point: "Serbia Virtual Point Gastrans",
    tso: "Gastrans",
    direction: "Gastrans→Transportgas (flow)",
  },
  {
    point: "Serbia Virtual Point Gastrans",
    tso: "Transportgas Srbija",
    direction: "Gastrans→Transportgas (flow)",
  },
  { point: "Kalotina (BG)/Dimitrovgrad (RS)", tso: "Bulgartransgaz", direction: "BG→RS (flow)" },
  {
    point: "Kalotina (BG)/Dimitrovgrad (RS)",
    tso: "Transportgas Srbija",
    direction: "BG→RS (flow)",
  },
  { point: RBP_KKD1, tso: "FGSZ", direction: "HU→RS (flow)" },
  { point: RBP_KKD1, tso: "Transportgas Srbija", direction: "HU→RS (flow)" },
];

/**
 * Booked capacity per gas day with each point and direction counted once: the larger of its
 * sides. Both sides of a bundled product carry the same energy, so adding them would count
 * the gas twice; the larger side also covers capacity bought on one side only.
 */
export function bookingTotals(bookings: DailyBooking[], days: string[]): number[] {
  return days.map((d) => {
    const perLink = new Map<string, number>();
    for (const b of bookings) {
      if (b.day !== d) continue;
      const k = `${b.point}|${b.direction}`;
      perLink.set(k, Math.max(perLink.get(k) ?? 0, b.mcm));
    }
    return +[...perLink.values()].reduce((s, v) => s + v, 0).toFixed(4);
  });
}

const nameHas = (name: string, re: RegExp) => re.test(name);

/**
 * Direction of an auction from RBP's own exit/entry TSOs (capacity is bought from the exit
 * TSO's system into the entry TSO's). Unknown pairs return null: the booking is still listed
 * by point, just without a flow/reverse label, never guessed.
 */
export function rbpDirection(a: RbpAllocation): { label: string; reverse: boolean } | null {
  const ex = a.exitTso;
  const en = a.entryTso;
  const bg = (n: string) => nameHas(n, /bulgartransgaz/i);
  const hu = (n: string) => nameHas(n, /fgsz/i);
  const gt = (n: string) => nameHas(n, /gastrans/i);
  const tg = (n: string) => nameHas(n, /transportgas/i);
  if (a.point.startsWith("Kireevo")) {
    if (bg(ex) && gt(en)) return { label: "BG→RS", reverse: false };
    if (gt(ex) && bg(en)) return { label: "RS→BG", reverse: true };
  }
  if (a.point === "Kiskundorozsma 2") {
    if (gt(ex) && hu(en)) return { label: "RS→HU", reverse: false };
    if (hu(ex) && gt(en)) return { label: "HU→RS", reverse: true };
  }
  if (a.point === RBP_KKD1) {
    if (hu(ex) && tg(en)) return { label: "HU→RS", reverse: false };
    if (tg(ex) && hu(en)) return { label: "RS→HU", reverse: true };
  }
  if (a.point.startsWith("Kalotina")) {
    if (bg(ex) && tg(en)) return { label: "BG→RS", reverse: false };
    if (tg(ex) && bg(en)) return { label: "RS→BG", reverse: true };
  }
  if (a.point === "IP Loznica") {
    if (tg(ex)) return { label: "RS→BA", reverse: false };
    if (tg(en)) return { label: "BA→RS", reverse: true };
  }
  if (a.point === "Serbia Virtual Point Gastrans") {
    if (gt(ex) && tg(en)) return { label: "Gastrans→Transportgas", reverse: false };
    if (tg(ex) && gt(en)) return { label: "Transportgas→Gastrans", reverse: true };
  }
  return null;
}

/**
 * Closed Day-ahead (daily) auctions with a published allocation > 0, per gas day in
 * [from, to] inclusive of listed days, grouped by TSO, point and direction. The TSO is the
 * offering TSO: Gastrans, Transportgas Srbija, Bulgartransgaz (Kireevo, Kalotina) and FGSZ
 * (both Kiskundorozsma points), one line per side. Auctions with no published allocation are left out (not zero).
 */
export function dailyBookings(allocations: RbpAllocation[], days: string[]): DailyBooking[] {
  const want = new Set(days);
  const map = new Map<string, DailyBooking>();
  for (const a of allocations) {
    if (a.product !== "Day ahead" || a.allocatedMcm == null || a.allocatedMcm <= 0) continue;
    const tso = tsoGroup(a.offeringTso, a.point);
    if (!tso) continue;
    const dir = rbpDirection(a);
    for (let d = a.from; d < a.to; d = addDays(d, 1)) {
      if (!want.has(d)) continue;
      const direction = dir
        ? `${dir.label} (${dir.reverse ? "reverse" : "flow"})`
        : "direction n/a";
      const key = `${d}|${tso}|${a.point}|${direction}`;
      const cur = map.get(key) ?? {
        day: d,
        tso,
        point: a.point,
        direction,
        reverse: dir?.reverse ?? false,
        mcm: 0,
        auctions: 0,
      };
      cur.mcm += a.allocatedMcm;
      cur.auctions += 1;
      map.set(key, cur);
    }
  }
  return [...map.values()]
    .map((b) => ({ ...b, mcm: +b.mcm.toFixed(4) }))
    .sort(
      (a, b) =>
        a.day.localeCompare(b.day) || a.tso.localeCompare(b.tso) || a.point.localeCompare(b.point),
    );
}

// ------------------------------------------------------------------ day-ahead results readiness

export interface DayAheadStatus {
  /** Gas day the readiness is for (normally D+1). */
  day: string;
  /** Day-ahead auctions for `day` that are closed or cancelled (results final). */
  done: number;
  /** Day-ahead auctions for `day` still open, scheduled or otherwise not final. */
  pending: number;
  /** Closed or cancelled day-ahead auctions for the day before, as the expected count. */
  expected: number;
  /** True once every expected auction for `day` is final and none is pending. */
  final: boolean;
}

const DONE = /closed|finished|allocated|cancel/i;

/**
 * Whether the RBP day-ahead results for `day` are all out, across the given points.
 * RBP runs two rounds (closing ~17:00 and ~18:00 CET); the second round's auctions may only
 * appear after the first closes. So "final" needs no pending auction AND at least as many
 * finished auctions as the previous gas day had: the same auction set as yesterday.
 */
export function dayAheadStatus(rows: RbpApiRow[], day: string): DayAheadStatus {
  const prev = addDays(day, -1);
  const seen = new Set<string>();
  let done = 0;
  let pending = 0;
  let expected = 0;
  for (const r of rows) {
    if (r.productType !== "Day ahead") continue;
    const d = gasDay(r.capacityValidFromUTC);
    if (d !== day && d !== prev) continue;
    const key = `${r.auctionCode}|${r.offeringTSO}|${r.exitTSOName}|${r.entryTSOName}|${d}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const isDone = DONE.test(r.status ?? "");
    if (d === prev) {
      if (isDone) expected++;
    } else if (isDone) done++;
    else pending++;
  }
  return { day, done, pending, expected, final: done > 0 && pending === 0 && done >= expected };
}

/**
 * Day-ahead status with the points whose RBP day-ahead read failed. A point that could not be
 * read must never look like "nothing booked": the results are not final until every point
 * was read, so the newsletter keeps waiting (and says which points are missing if time runs out).
 */
export function dayAheadWithFailures(
  status: DayAheadStatus,
  failedPoints: string[],
): DayAheadStatus & { failedPoints: string[] } {
  return { ...status, final: status.final && failedPoints.length === 0, failedPoints };
}

/**
 * Runs `fn`, retrying up to `retries` more times when it throws (RBP times out under load,
 * e.g. on monthly auction days). Waits `delayMs` × attempt between tries; rethrows the last error.
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  retries = 2,
  delayMs = 1500,
): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      last = err;
      if (attempt < retries && delayMs > 0)
        await new Promise((r) => setTimeout(r, delayMs * (attempt + 1)));
    }
  }
  throw last;
}

// ------------------------------------------------------------------ per-point totals, sides once

/**
 * Like `aggregateByDay`, but each side of a border is counted once. RBP sells the exit and
 * entry sides in separate auctions (Bulgartransgaz / Gastrans at Kireevo, Gastrans / FGSZ at
 * KKD2, Bulgartransgaz / Transportgas at Kalotina, FGSZ / Transportgas at KKD1, Gastrans /
 * Transportgas at the virtual point), and a bundled product appears on both. Per gas day and
 * direction the side with the larger total is taken, with its product split; directions are
 * then added.
 */
export function aggregatePointByDay(
  allocations: RbpAllocation[],
  from: string,
  to: string,
): { days: RbpDay[]; unpublished: number } {
  const groups = new Map<string, Map<string, RbpAllocation[]>>(); // direction → side → allocations
  let unpublished = 0;
  for (const a of allocations) {
    if (a.allocatedMcm == null) {
      unpublished++;
      continue;
    }
    const dir = rbpDirection(a)?.label ?? "n/a";
    const side = tsoGroup(a.offeringTso, a.point) ?? (a.offeringTso || "unknown");
    const bySide = groups.get(dir) ?? new Map<string, RbpAllocation[]>();
    bySide.set(side, [...(bySide.get(side) ?? []), a]);
    groups.set(dir, bySide);
  }
  const days = aggregateByDay([], from, to).days;
  for (const bySide of groups.values()) {
    const sides = [...bySide.values()].map((list) => aggregateByDay(list, from, to).days);
    days.forEach((day, i) => {
      let best: RbpDay | null = null;
      for (const s of sides) if (!best || s[i].total > best.total) best = s[i];
      if (!best || best.total <= 0) return;
      for (const [k, v] of Object.entries(best.byProduct) as [RbpProduct, number][])
        day.byProduct[k] = +((day.byProduct[k] ?? 0) + v).toFixed(4);
      day.total = +(day.total + best.total).toFixed(4);
    });
  }
  return { days, unpublished };
}

// ------------------------------------------------------------------ auction-day results

export interface AuctionDayResult {
  point: string;
  tso: RbpTsoGroup;
  /** Country side the TSO sells; null at the virtual point. */
  side: "BG" | "RS" | "HU" | null;
  direction: string;
  reverse: boolean;
  /** RBP product name, e.g. "2026/2027 JAN". */
  instrument: string;
  offeredMcm: number;
  /** 0 when the auction closed with nothing allocated (RBP leaves the field out). */
  allocatedMcm: number;
  /** Reserve price in €/MWh as RBP converts it; null where RBP gives none. */
  reserveEurMwh: number | null;
  /** Clearing price over reserve, %; null when nothing was allocated. */
  premiumPct: number | null;
}

/**
 * Results of the auctions of one product (normally Monthly) that ran on `day` (bidding opened
 * that UTC day), one line per point, direction and offering TSO (side). Only closed auctions.
 * Offered and allocated are summed over the TSO's auctions on that line; the premium is the
 * clearing price over the reserve price in the TSO's own currency and unit.
 */
export function auctionDayResults(
  rows: RbpApiRow[],
  day: string,
  product: RbpProduct = "Monthly",
): AuctionDayResult[] {
  const map = new Map<string, AuctionDayResult & { _clr: number; _res: number }>();
  const seen = new Set<string>();
  for (const r of rows) {
    if (r.productType !== product) continue;
    if ((r.openingTimeUTC ?? "").slice(0, 10) !== day) continue;
    if (!/closed|finished|allocated/i.test(r.status ?? "")) continue;
    const key0 = `${r.auctionCode}|${r.offeringTSO}`;
    if (seen.has(key0)) continue;
    seen.add(key0);
    const a = parseRbpRow({ ...r, unitsAllocated: r.unitsAllocated ?? 0 });
    if (!a) continue;
    const tso = tsoGroup(a.offeringTso, a.point);
    if (!tso && a.point !== "IP Loznica") continue;
    const group = tso ?? "Transportgas Srbija";
    const dir = rbpDirection(a);
    const direction = dir ? `${dir.label} (${dir.reverse ? "reverse" : "flow"})` : "direction n/a";
    const key = `${a.point}|${direction}|${group}`;
    const cur = map.get(key) ?? {
      point: a.point,
      tso: group,
      side: bookingSide(group, a.point),
      direction,
      reverse: dir?.reverse ?? false,
      instrument: r.instrument ?? "",
      offeredMcm: 0,
      allocatedMcm: 0,
      reserveEurMwh: null,
      premiumPct: null,
      _clr: 0,
      _res: 0,
    };
    cur.offeredMcm += a.offeredMcm ?? 0;
    cur.allocatedMcm += a.allocatedMcm ?? 0;
    if (cur.reserveEurMwh == null && typeof r.reservePriceEurMWh === "number")
      cur.reserveEurMwh = r.reservePriceEurMWh;
    const clearing = r.allocatedClearingUnitPriceExitTso ?? r.allocatedClearingUnitPriceEntryTso;
    const reserve = r.reservePriceExitTSO ?? r.reservePriceEntryTSO;
    if (
      (a.allocatedMcm ?? 0) > 0 &&
      typeof clearing === "number" &&
      typeof reserve === "number" &&
      reserve > 0
    ) {
      // Volume-weighted over the line's allocated auctions.
      cur._clr += (clearing / reserve) * (a.allocatedMcm as number);
      cur._res += a.allocatedMcm as number;
    }
    map.set(key, cur);
  }
  return [...map.values()].map(({ _clr, _res, ...r }) => ({
    ...r,
    offeredMcm: +r.offeredMcm.toFixed(4),
    allocatedMcm: +r.allocatedMcm.toFixed(4),
    premiumPct: _res > 0 ? +((_clr / _res - 1) * 100).toFixed(1) : null,
  }));
}

// ------------------------------------------------------------------ product reserve prices

export interface ProductReserve {
  point: string;
  side: RbpTsoGroup;
  direction: string;
  /** Native reserve price and its unit/currency, as the offering TSO states it. */
  native: number;
  unit: string;
  currency: string;
  /** RBP's own €/MWh conversion, when it gives one. */
  rbpEurMwh: number | null;
  instrument: string;
}

/**
 * Reserve price of one product (e.g. Monthly from 2027-01-01) per point, side and direction,
 * from RBP auction rows (any status but cancelled). The TSO's own side is the one it prices.
 */
export function productReserves(
  rows: RbpApiRow[],
  product: RbpProduct,
  from: string,
): ProductReserve[] {
  const out = new Map<string, ProductReserve>();
  for (const r of rows) {
    if (r.productType !== product || gasDay(r.capacityValidFromUTC) !== from) continue;
    if (/cancel/i.test(r.status ?? "")) continue;
    const a = parseRbpRow({ ...r, unitsAllocated: r.unitsAllocated ?? 0 });
    if (!a) continue;
    const side = tsoGroup(a.offeringTso, a.point);
    if (!side) continue;
    const dir = rbpDirection(a);
    if (!dir) continue;
    const exitSide = r.reservePriceExitTSO != null;
    const native = (exitSide ? r.reservePriceExitTSO : r.reservePriceEntryTSO) ?? null;
    if (native == null || !(native > 0)) continue;
    const direction = `${dir.label} (${dir.reverse ? "reverse" : "flow"})`;
    const key = `${a.point}|${side}|${direction}`;
    if (out.has(key)) continue;
    out.set(key, {
      point: a.point,
      side,
      direction,
      native,
      unit: (exitSide ? r.reservePriceUnitExitTSO : r.reservePriceUnitEntryTSO) ?? "",
      currency: ((exitSide ? r.currencyExitTSO : r.currencyEntryTSO) ?? "").toUpperCase(),
      rbpEurMwh: typeof r.reservePriceEurMWh === "number" ? r.reservePriceEurMWh : null,
      instrument: r.instrument ?? "",
    });
  }
  return [...out.values()];
}

// ------------------------------------------------------------------ monthly bookings

/** "2026-12-21" → "2026-12"; month arithmetic on "YYYY-MM". */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

/**
 * Whether `day` is RBP's monthly auction day: the third Monday of the month (CAM calendar),
 * when capacity for the next month is auctioned. Results are out around 17:00 CET.
 */
export function isMonthlyAuctionDay(day: string): boolean {
  const d = new Date(`${day}T12:00:00Z`);
  return d.getUTCDay() === 1 && d.getUTCDate() >= 15 && d.getUTCDate() <= 21;
}

export interface MonthlyBookingLine {
  point: string;
  tso: RbpTsoGroup;
  side: "BG" | "RS" | "HU" | null;
  direction: string;
  reverse: boolean;
  /** Allocated capacity by month ("YYYY-MM"), mcm/d. Months with nothing booked are absent. */
  byMonth: Record<string, number>;
  /** Clearing price over reserve, %, by month (volume-weighted); absent when not computable. */
  premiumByMonth: Record<string, number>;
  /**
   * Capacity offered in the line's closed auctions by month, mcm/d, including auctions where
   * nothing was booked. Absent when there was no auction or RBP gave no offered volume.
   */
  offeredByMonth: Record<string, number>;
}

export interface MonthlyAuctionState {
  /** Closed or cancelled monthly auctions for the month. */
  done: number;
  /** Monthly auctions for the month still open or scheduled. */
  pending: number;
}

/**
 * Capacity booked in RBP Monthly auctions for the given months, one line per point, direction
 * and offering TSO (side). Only lines with an allocation > 0 in at least one month are returned:
 * a border where nothing was booked is left out. Also returns, per month, how many auctions are
 * final and how many are still pending (to know when the newest month's results are out).
 */
export function monthlyBookings(
  rows: RbpApiRow[],
  months: string[],
): { lines: MonthlyBookingLine[]; state: Record<string, MonthlyAuctionState> } {
  const want = new Set(months);
  const state: Record<string, MonthlyAuctionState> = {};
  for (const m of months) state[m] = { done: 0, pending: 0 };
  const map = new Map<
    string,
    MonthlyBookingLine & { _clr: Record<string, number>; _w: Record<string, number> }
  >();
  // Offered per line and month; null once an auction of that line had no offered volume.
  const offered = new Map<string, Record<string, number | null>>();
  const seen = new Set<string>();
  for (const r of rows) {
    if (r.productType !== "Monthly") continue;
    const month = (r.capacityValidFromUTC ?? "").slice(0, 7);
    if (!want.has(month)) continue;
    const key0 = `${r.auctionCode}|${r.offeringTSO}`;
    if (seen.has(key0)) continue;
    seen.add(key0);
    if (!DONE.test(r.status ?? "")) {
      state[month].pending++;
      continue;
    }
    state[month].done++;
    if (/cancel/i.test(r.status ?? "")) continue;
    const a = parseRbpRow({ ...r, unitsAllocated: r.unitsAllocated ?? 0 });
    if (!a) continue;
    const tso = tsoGroup(a.offeringTso, a.point);
    if (!tso) continue;
    const dir = rbpDirection(a);
    const direction = dir ? `${dir.label} (${dir.reverse ? "reverse" : "flow"})` : "direction n/a";
    const key = `${a.point}|${direction}|${tso}`;
    const off = offered.get(key) ?? {};
    const before = off[month];
    off[month] = before === null || a.offeredMcm == null ? null : (before ?? 0) + a.offeredMcm;
    offered.set(key, off);
    if (!a.allocatedMcm || a.allocatedMcm <= 0) continue;
    const cur = map.get(key) ?? {
      point: a.point,
      tso,
      side: bookingSide(tso, a.point),
      direction,
      reverse: dir?.reverse ?? false,
      byMonth: {},
      premiumByMonth: {},
      offeredByMonth: {},
      _clr: {},
      _w: {},
    };
    cur.byMonth[month] = (cur.byMonth[month] ?? 0) + a.allocatedMcm;
    const clearing = r.allocatedClearingUnitPriceExitTso ?? r.allocatedClearingUnitPriceEntryTso;
    const reserve = r.reservePriceExitTSO ?? r.reservePriceEntryTSO;
    if (typeof clearing === "number" && typeof reserve === "number" && reserve > 0) {
      cur._clr[month] = (cur._clr[month] ?? 0) + (clearing / reserve) * a.allocatedMcm;
      cur._w[month] = (cur._w[month] ?? 0) + a.allocatedMcm;
    }
    map.set(key, cur);
  }
  const lines = [...map.entries()].map(([key, { _clr, _w, ...l }]) => {
    const byMonth: Record<string, number> = {};
    const premiumByMonth: Record<string, number> = {};
    for (const [m, v] of Object.entries(l.byMonth)) {
      byMonth[m] = +v.toFixed(4);
      if (_w[m] > 0) premiumByMonth[m] = +((_clr[m] / _w[m] - 1) * 100).toFixed(1);
    }
    const offeredByMonth: Record<string, number> = {};
    for (const [m, v] of Object.entries(offered.get(key) ?? {}))
      if (v != null && v > 0) offeredByMonth[m] = +v.toFixed(4);
    return { ...l, byMonth, premiumByMonth, offeredByMonth };
  });
  return { lines, state };
}
