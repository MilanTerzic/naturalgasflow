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
    label: "Kireevo / Zaychar (Gastrans)",
    corridor: "bg_rs_kz",
  },
  { name: "Kiskundorozsma 2", label: "Kiskundorozsma 2 / Horgoš (Gastrans)", corridor: "rs_hu_2" },
  {
    name: "Serbia Virtual Point Gastrans",
    label: "Serbia VP Gastrans ↔ Transportgas",
    corridor: null,
  },
  {
    name: "Kalotina (BG)/Dimitrovgrad (RS)",
    label: "Kalotina / Dimitrovgrad (Transportgas)",
    corridor: "bg_rs_kal",
  },
  {
    name: "Kiskundorozsma (HU) / Kiskundorozsma (RS)",
    label: "Kiskundorozsma HU→RS (Transportgas)",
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

export type RbpTsoGroup = "Gastrans" | "Transportgas Srbija";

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

const tsoGroup = (name: string): RbpTsoGroup | null =>
  /gastrans/i.test(name) ? "Gastrans" : /transportgas/i.test(name) ? "Transportgas Srbija" : null;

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
  if (a.point === "Serbia Virtual Point Gastrans") {
    if (gt(ex) && tg(en)) return { label: "Gastrans→Transportgas", reverse: false };
    if (tg(ex) && gt(en)) return { label: "Transportgas→Gastrans", reverse: true };
  }
  return null;
}

/**
 * Closed Day-ahead (daily) auctions with a published allocation > 0, per gas day in
 * [from, to] inclusive of listed days, grouped by TSO, point and direction. The TSO is the
 * offering TSO. Auctions with no published allocation are left out (not zero).
 */
export function dailyBookings(allocations: RbpAllocation[], days: string[]): DailyBooking[] {
  const want = new Set(days);
  const map = new Map<string, DailyBooking>();
  for (const a of allocations) {
    if (a.product !== "Day ahead" || a.allocatedMcm == null || a.allocatedMcm <= 0) continue;
    const tso = tsoGroup(a.offeringTso);
    if (!tso) continue;
    const dir = rbpDirection(a);
    for (let d = a.from; d < a.to; d = addDays(d, 1)) {
      if (!want.has(d)) continue;
      const direction = dir ? `${dir.label} (${dir.reverse ? "reverse" : "flow"})` : "direction n/a";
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
    .sort((a, b) => a.day.localeCompare(b.day) || a.tso.localeCompare(b.tso) || a.point.localeCompare(b.point));
}
