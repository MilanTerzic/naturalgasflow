// Pure helpers for the daily gas newsletter: which gas day to report, price rows,
// storage rows and the summary sentences. Relative imports only (unit-tested in
// tests/newsletter-compute.test.mjs). Missing data stays missing: every figure is
// null when its source did not publish, and sentences are left out rather than guessed.

import { serbiaBalanceForRow } from "../region/serbia-balance";
import { pointSource } from "../region/map-model";
import { DEMAND_V2 } from "../gas/config";
import type { BalanceRow, FlowPointName, FlowRow } from "../gas/types";
import type { DailyBooking } from "../rbp/bookings";

export const FLOW_POINTS: FlowPointName[] = [
  "kalotina",
  "kireevo",
  "kiskundorozsma_hu",
  "kiskundorozsma_2",
];

export const addDaysISO = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const mean = (values: number[]) =>
  values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;

/** True when every Serbian border point carries the primary (non-nomination) series. */
export function isCompleteFlowDay(
  row: FlowRow | undefined,
  primary: "physical_flow" | "allocation",
) {
  return !!row && FLOW_POINTS.every((p) => pointSource(row, p, primary) === primary);
}

/**
 * Gas day the newsletter reports flows for: the newest day before `today` on which all
 * four Serbian points published the primary series. Falls back to the newest day before
 * today with any data, flagged as incomplete.
 */
export function pickFlowDay(
  rows: FlowRow[],
  today: string,
  primary: "physical_flow" | "allocation" = "physical_flow",
): { date: string | null; complete: boolean } {
  const past = rows.filter((r) => r.date < today).sort((a, b) => b.date.localeCompare(a.date));
  const full = past.find((r) => isCompleteFlowDay(r, primary));
  if (full) return { date: full.date, complete: true };
  return { date: past[0]?.date ?? null, complete: false };
}

export interface PointRow {
  point: FlowPointName;
  /** mcm/day on the flow day; null when not published. */
  value: number | null;
  /** Mean over the seven gas days before the flow day (published days only). */
  avg7: number | null;
  change: number | null;
}

export function pointRows(
  rows: FlowRow[],
  flowDay: string | null,
  primary: "physical_flow" | "allocation" = "physical_flow",
): PointRow[] {
  const day = rows.find((r) => r.date === flowDay);
  const from = flowDay ? addDaysISO(flowDay, -7) : "";
  const window = rows.filter((r) => flowDay && r.date >= from && r.date < flowDay);
  return FLOW_POINTS.map((point) => {
    const value = day && pointSource(day, point, primary) === primary ? day[point] : null;
    const avg7 = mean(
      window.filter((r) => pointSource(r, point, primary) === primary).map((r) => r[point]),
    );
    return { point, value, avg7, change: value !== null && avg7 !== null ? value - avg7 : null };
  });
}

export interface NetIntoSerbia {
  net: number | null;
  avg7: number | null;
  change: number | null;
}

/** Net into Serbia (same definition as the Balkan map) on the flow day and its 7-day mean. */
export function netIntoSerbia(
  rows: FlowRow[],
  balance: Pick<BalanceRow, "date" | "bosnia_consumption_mcm">[],
  flowDay: string | null,
): NetIntoSerbia {
  const bosnia = new Map(balance.map((b) => [b.date, b.bosnia_consumption_mcm]));
  const netFor = (r: FlowRow | undefined) =>
    r ? serbiaBalanceForRow(r, bosnia.get(r.date) ?? null).net : null;
  const net = netFor(rows.find((r) => r.date === flowDay));
  const from = flowDay ? addDaysISO(flowDay, -7) : "";
  const avg7 = mean(
    rows
      .filter((r) => flowDay && r.date >= from && r.date < flowDay)
      .map(netFor)
      .filter((v): v is number => v !== null),
  );
  return { net, avg7, change: net !== null && avg7 !== null ? net - avg7 : null };
}

export interface PriceInputPoint {
  date: string | null;
  label: string;
  price: number;
  final: boolean;
}

export interface PriceRow {
  hub: string;
  latest: PriceInputPoint | null;
  previous: PriceInputPoint | null;
  change: number | null;
  /** latest − TTF on the same delivery day; null when TTF has no price for that day. */
  spreadTtf: number | null;
}

const dated = (points: PriceInputPoint[]) =>
  points
    .filter((p): p is PriceInputPoint & { date: string } => !!p.date && Number.isFinite(p.price))
    .sort((a, b) => a.date.localeCompare(b.date));

/** Latest, previous and same-day TTF spread per hub. Hubs without prices keep null fields. */
export function priceRows(hubs: Record<string, PriceInputPoint[] | undefined>): PriceRow[] {
  const ttfByDay = new Map(dated(hubs.TTF ?? []).map((p) => [p.date, p.price]));
  return Object.entries(hubs).map(([hub, points]) => {
    const list = dated(points ?? []);
    const latest = list.at(-1) ?? null;
    const previous = list.at(-2) ?? null;
    const ttf = latest ? ttfByDay.get(latest.date) : undefined;
    return {
      hub,
      latest,
      previous,
      change: latest && previous ? latest.price - previous.price : null,
      spreadTtf: hub !== "TTF" && latest && ttf !== undefined ? latest.price - ttf : null,
    };
  });
}

export interface PriceDayRow {
  hub: string;
  /** Price for delivery on dayA / dayB exactly; null when the hub has not published it. */
  a: PriceInputPoint | null;
  b: PriceInputPoint | null;
  /** b − a, only when both delivery days are published. */
  change: number | null;
  /** Spread vs TTF on the same delivery day: dayB when both have it, else dayA. */
  spreadTtf: number | null;
  spreadDay: string | null;
}

/**
 * Every hub priced for the same two delivery days (today and tomorrow), so the table never
 * mixes delivery days. A hub that has not published a day shows that day as pending.
 */
export function priceDayRows(
  hubs: Record<string, PriceInputPoint[] | undefined>,
  dayA: string,
  dayB: string,
): PriceDayRow[] {
  const on = (points: PriceInputPoint[] | undefined, day: string) =>
    dated(points ?? []).find((p) => p.date === day) ?? null;
  const ttfA = on(hubs.TTF, dayA);
  const ttfB = on(hubs.TTF, dayB);
  return Object.entries(hubs).map(([hub, points]) => {
    const a = on(points, dayA);
    const b = on(points, dayB);
    let spreadTtf: number | null = null;
    let spreadDay: string | null = null;
    if (hub !== "TTF") {
      if (b && ttfB) [spreadTtf, spreadDay] = [b.price - ttfB.price, dayB];
      else if (a && ttfA) [spreadTtf, spreadDay] = [a.price - ttfA.price, dayA];
    }
    return { hub, a, b, change: a && b ? b.price - a.price : null, spreadTtf, spreadDay };
  });
}

/** Rows for a multi-hub price chart: one row per delivery day, null where a hub is missing. */
export function priceChartRows(
  hubs: Record<string, PriceInputPoint[] | undefined>,
  from: string,
): Array<Record<string, number | string | null>> {
  const byDay = new Map<string, Record<string, number | string | null>>();
  for (const [hub, points] of Object.entries(hubs)) {
    for (const p of dated(points ?? [])) {
      if (p.date < from) continue;
      const row = byDay.get(p.date) ?? { date: p.date };
      row[hub] = p.price;
      byDay.set(p.date, row);
    }
  }
  const keys = Object.keys(hubs);
  return [...byDay.values()]
    .map((row) => {
      for (const k of keys) if (!(k in row)) row[k] = null;
      return row;
    })
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

export interface StorageInputRow {
  gasDayStart: string;
  gasInStorage: number | null;
  full: number | null;
  injection: number | null;
  withdrawal: number | null;
}

export interface StorageRow {
  date: string | null;
  full: number | null;
  /** TWh. */
  gasInStorage: number | null;
  /** Percentage points against the newest day at least seven days earlier. */
  changeWeek: number | null;
  /** GWh/d, injection − withdrawal. */
  netInjection: number | null;
}

export function storageRow(data: StorageInputRow[] | undefined): StorageRow {
  const list = [...(data ?? [])]
    .filter((r) => r.full !== null)
    .sort((a, b) => a.gasDayStart.localeCompare(b.gasDayStart));
  const last = list.at(-1);
  if (!last)
    return { date: null, full: null, gasInStorage: null, changeWeek: null, netInjection: null };
  const weekAgo = [...list]
    .reverse()
    .find((r) => r.gasDayStart <= addDaysISO(last.gasDayStart, -7));
  return {
    date: last.gasDayStart,
    full: last.full,
    gasInStorage: last.gasInStorage,
    changeWeek: weekAgo?.full != null && last.full != null ? last.full - weekAgo.full : null,
    netInjection:
      last.injection !== null && last.withdrawal !== null ? last.injection - last.withdrawal : null,
  };
}

const f1 = (v: number) => v.toFixed(1);
const f2 = (v: number) => v.toFixed(2);
const signed = (v: number, digits = 1) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(digits)}`;

export interface SummaryInput {
  flowDay: string | null;
  flowComplete: boolean;
  net: NetIntoSerbia;
  points: PointRow[];
  deliveryDay: string;
  demandD1: {
    demand: number | null;
    temperature: number | null;
    /** Comparison: demand with the ENTSO-E gas-to-power forecast in place of the fixed average. */
    withPower?: number | null;
    /** Gas-to-power burn forecast for the day, mcm/d. */
    powerBurn?: number | null;
  } | null;
  today: string;
  priceDays: PriceDayRow[];
  storageRs: StorageRow | null;
  /** Which storage storageRs is: Serbia is usually not on AGSI+, then the EU aggregate is used. */
  storageScope?: "rs" | "eu";
}

const POINT_LABEL: Record<FlowPointName, string> = {
  kalotina: "Kalotina",
  kireevo: "Kireevo/Zaječar",
  kiskundorozsma_hu: "Kiskundorozsma (HU→RS)",
  kiskundorozsma_2: "Horgoš transit to HU",
};

/** Plain-language summary lines for the email body. A line is dropped when its data is missing. */
export function summarySentences(s: SummaryInput): string[] {
  const out: string[] = [];
  if (s.flowDay && s.net.net !== null) {
    out.push(
      `Net into Serbia on gas day ${s.flowDay}: ${f1(s.net.net)} mcm/d` +
        (s.net.change !== null ? ` (${signed(s.net.change)} vs 7-day average).` : "."),
    );
  } else if (!s.flowDay) {
    out.push("No ENTSOG physical flow for the Serbian border points was available at send time.");
  } else if (s.flowDay) {
    out.push(
      `Gas day ${s.flowDay}: not every Serbian border point has published ENTSOG physical flow yet.`,
    );
  }
  const moves = s.points
    .filter((p) => p.change !== null && Math.abs(p.change) >= 0.5)
    .sort((a, b) => Math.abs(b.change!) - Math.abs(a.change!))
    .slice(0, 2);
  if (moves.length) {
    out.push(
      `Largest moves vs 7-day average: ${moves
        .map((p) => `${POINT_LABEL[p.point]} ${f1(p.value!)} mcm/d (${signed(p.change!)})`)
        .join("; ")}.`,
    );
  }
  if (s.demandD1?.demand != null) {
    out.push(
      `Serbian demand forecast for ${s.deliveryDay}: ${f1(s.demandD1.demand)} mcm/d` +
        (s.demandD1.temperature != null
          ? ` at ${f1(s.demandD1.temperature)} °C average temperature (Belgrade).`
          : ".") +
        (s.demandD1.withPower != null && s.demandD1.powerBurn != null
          ? ` With the gas-to-power forecast (${f2(s.demandD1.powerBurn)} mcm/d) in place of the model's fixed ${f2(DEMAND_V2.embeddedPowerBurnMcm)}: ${f1(s.demandD1.withPower)} mcm/d (comparison only).`
          : ""),
    );
  }
  const dayText = (day: string, pick: (r: PriceDayRow) => PriceInputPoint | null) => {
    const parts = s.priceDays
      .filter((r) => ["TTF", "CEGH", "BGH", "CEEGEX", "BRM"].includes(r.hub))
      .map((r) => {
        const p = pick(r);
        // BGH trades the day-ahead continuously until ~02:00 CET on the delivery day.
        if (!p) return null;
        const tag = r.hub === "BGH" ? " (running VWAP)" : p.final ? "" : " (prov.)";
        return `${r.hub} €${f2(p.price)}${tag}`;
      })
      .filter(Boolean);
    return parts.length ? `Day-ahead for delivery ${day} (€/MWh): ${parts.join("; ")}.` : null;
  };
  const tomorrow = dayText(s.deliveryDay, (r) => r.b);
  const todayLine = dayText(s.today, (r) => r.a);
  if (tomorrow) out.push(tomorrow);
  else if (todayLine) out.push(todayLine);
  if (s.storageRs?.full != null) {
    out.push(
      `${s.storageScope === "eu" ? "EU storage" : "Serbian storage"} (AGSI+, ${s.storageRs.date}): ${f1(s.storageRs.full)}% full` +
        (s.storageRs.changeWeek !== null
          ? ` (${signed(s.storageRs.changeWeek)} pp week on week)`
          : "") +
        (s.storageScope === "eu"
          ? "; Serbian storage (Banatski Dvor) is not reported on AGSI+."
          : "."),
    );
  }
  return out;
}

export interface D1Expectation {
  day: string;
  demand: number | null;
  temperature: number | null;
  /** Expected Banatski Dvor withdrawal, mcm/d (null = no recent complete balance to go on). */
  bdWithdrawal: number | null;
  /** Expected import need = demand − domestic production − Banatski Dvor withdrawal. */
  net: number | null;
  /** Firm capacity allocated on RBP at Kiskundorozsma HU→RS for the day, mcm/d. */
  kkdBooked: number | null;
  /** Saved MET nomination for the day, mcm/d (null = none saved). */
  metNominated: number | null;
  /** net − KKD booked: what the Bulgarian route (Kireevo net + Kalotina) has to bring. */
  bgImplied: number | null;
  /** Days behind the Banatski Dvor figure. */
  bdDays: number;
}

/**
 * Banatski Dvor withdrawal expected for D+1: the reported rate when there is one (capped by the
 * stock left only), otherwise the mean of the last `days` complete balance days before today
 * (supply-gap rule), capped by the cap and by the estimated stock left.
 */
export function bdD1Withdrawal(
  rows: {
    date: string;
    is_forecast: boolean;
    balance_available?: boolean;
    storage_withdrawal_mcm: number;
  }[],
  today: string,
  stockLeft: number | null,
  cap: number,
  days = 3,
  reported: number | null = null,
): { mcm: number | null; days: number } {
  if (reported !== null)
    return { mcm: Math.max(0, Math.min(reported, stockLeft ?? reported)), days: 0 };
  const recent = rows
    .filter((r) => r.date < today && !r.is_forecast && r.balance_available)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, days);
  if (!recent.length) return { mcm: null, days: 0 };
  const mean = recent.reduce((s, r) => s + r.storage_withdrawal_mcm, 0) / recent.length;
  const limit = Math.min(cap, stockLeft ?? cap);
  return { mcm: Math.max(0, Math.min(mean, limit)), days: recent.length };
}

export function d1Expectation(args: {
  day: string;
  demand: number | null;
  temperature: number | null;
  domestic: number;
  bdWithdrawal?: number | null;
  bdDays?: number;
  kkdBooked: number | null;
  metNominated: number | null;
}): D1Expectation {
  const bd = args.bdWithdrawal ?? null;
  const net =
    args.demand !== null && args.temperature !== null
      ? args.demand - args.domestic - (bd ?? 0)
      : null;
  return {
    day: args.day,
    demand: args.temperature !== null ? args.demand : null,
    temperature: args.temperature,
    bdWithdrawal: bd,
    bdDays: args.bdDays ?? 0,
    net,
    kkdBooked: args.kkdBooked,
    metNominated: args.metNominated,
    bgImplied: net !== null && args.kkdBooked !== null ? net - args.kkdBooked : null,
  };
}

/**
 * The import need for D+1, written as the sum it is so it reads next to the demand forecast:
 * demand − domestic production − Banatski Dvor = what has to come in over the borders.
 */
export function d1Sentence(e: D1Expectation, domestic: number): string | null {
  if (e.net === null) return null;
  const bd =
    e.bdWithdrawal === null
      ? "; Banatski Dvor not deducted, no complete recent balance to estimate it"
      : ` − ${f1(e.bdWithdrawal)} Banatski Dvor withdrawal`;
  // The demand figure itself is in the demand line just above; not repeated here.
  let text =
    `Import need for ${e.day}: ≈ ${f1(e.net)} mcm/d net into Serbia ` +
    `(demand − ${f1(domestic)} domestic production${bd}).`;
  if (e.kkdBooked !== null) {
    text +=
      ` Kiskundorozsma HU→RS booked on RBP: ${f2(e.kkdBooked)} mcm/d` +
      (e.metNominated !== null ? ` (MET nominated ${f2(e.metNominated)})` : "") +
      (e.bgImplied !== null
        ? `, leaving ≈ ${f1(e.bgImplied)} mcm/d for the Bulgarian route (Kireevo net + Kalotina).`
        : ".");
  } else {
    text += " Kiskundorozsma HU→RS booking on RBP for that day is not published yet.";
  }
  return text;
}

// ------------------------------------------------------------------ D+1 check and alerts

export interface D1Check {
  forDay: string;
  madeOn: string;
  expected: number;
  actual: number;
  /** actual − expected, mcm/d. */
  error: number;
}

/** Yesterday's D+1 expectation against the actual net into Serbia on that gas day. */
export function d1Check(
  stored: { made_on: string; forecast_for: string; net_mcm: number } | null,
  flowDay: string | null,
  actualNet: number | null,
): D1Check | null {
  if (!stored || !flowDay || stored.forecast_for !== flowDay || actualNet === null) return null;
  return {
    forDay: flowDay,
    madeOn: stored.made_on,
    expected: stored.net_mcm,
    actual: actualNet,
    error: actualNet - stored.net_mcm,
  };
}

export function d1CheckSentence(c: D1Check | null): string | null {
  if (!c) return null;
  const sign = c.error >= 0 ? "+" : "−";
  return (
    `D+1 check, gas day ${c.forDay}: expected ${f1(c.expected)} mcm/d, actual ${f1(c.actual)} mcm/d ` +
    `(${sign}${f1(Math.abs(c.error))}).`
  );
}

/** D+1 misses on cold vs milder gas days (temperature of the stored expectation). */
export interface D1MissStats {
  n: number;
  /** Mean of actual − expected, mcm/d. */
  meanError: number;
  /** Mean absolute miss, mcm/d. */
  mae: number;
}

export interface D1TempAccuracy {
  days: number;
  coldMaxC: number;
  cold: D1MissStats | null;
  mild: D1MissStats | null;
}

const missStats = (errors: number[]): D1MissStats | null =>
  errors.length
    ? {
        n: errors.length,
        meanError: errors.reduce((a, b) => a + b, 0) / errors.length,
        mae: errors.reduce((a, b) => a + Math.abs(b), 0) / errors.length,
      }
    : null;

/**
 * Daily accuracy of the stored D+1 expectations, split into cold days (expectation made at
 * ≤ coldMaxC) and milder days. The demand model is fitted on monthly data, so this is the only
 * check of how it behaves day by day in a cold spell. A miss mixes demand-model error with
 * unpublished Banatski Dvor storage action, which the expectation assumes is zero.
 */
export function d1AccuracyByTemp(
  stored: { forecast_for: string; net_mcm: number; temperature_c: number | null }[],
  actualNet: (day: string) => number | null,
  opts: { coldMaxC?: number; days?: number } = {},
): D1TempAccuracy {
  const coldMaxC = opts.coldMaxC ?? 0;
  const cold: number[] = [];
  const mild: number[] = [];
  for (const s of stored) {
    if (s.temperature_c === null || !Number.isFinite(s.net_mcm)) continue;
    const a = actualNet(s.forecast_for);
    if (a === null || !Number.isFinite(a)) continue;
    (s.temperature_c <= coldMaxC ? cold : mild).push(a - s.net_mcm);
  }
  return {
    days: opts.days ?? stored.length,
    coldMaxC,
    cold: missStats(cold),
    mild: missStats(mild),
  };
}

/** One summary line; null until there are at least 2 checked cold days. */
export function d1AccuracySentence(acc: D1TempAccuracy, minCold = 2): string | null {
  const c = acc.cold;
  if (!c || c.n < minCold) return null;
  const signed = (v: number) => `${v >= 0 ? "+" : "−"}${f1(Math.abs(v))}`;
  let text =
    `D+1 accuracy, last ${acc.days} days: on cold days (≤${acc.coldMaxC.toFixed(0)} °C, n=${c.n}) ` +
    `actual net into Serbia was ${signed(c.meanError)} mcm/d vs expected on average ` +
    `(mean miss ${f1(c.mae)})`;
  if (acc.mild)
    text +=
      `; milder days (n=${acc.mild.n}) ${signed(acc.mild.meanError)} ` +
      `(mean miss ${f1(acc.mild.mae)})`;
  text += ".";
  if (c.meanError <= -1)
    text +=
      " A persistent shortfall on cold days means model demand runs high or Banatski Dvor is covering it.";
  return text;
}

export const ALERT_THRESHOLDS = {
  /** flow ÷ technical at a Serbian border point. */
  utilHigh: 0.95,
  utilWatch: 0.9,
  /** booked ÷ technical: no firm capacity left to buy. */
  bookedFull: 0.95,
  /** mcm/d: net into Serbia vs 7-day average, D+1 vs actual, forecast miss. */
  netMove: 2,
  /** €/MWh: TTF day-on-day and hub spread vs TTF. */
  ttfMove: 3,
  hubSpread: 5,
} as const;

export const shortPoint = (p: string) =>
  p.startsWith("Kireevo")
    ? "Kireevo"
    : p === "Kiskundorozsma 2"
      ? "Kiskundorozsma 2"
      : p.startsWith("Serbia Virtual")
        ? "Serbia VP"
        : p.startsWith("Kalotina")
          ? "Kalotina"
          : p.startsWith("Kiskundorozsma")
            ? "Kiskundorozsma 1"
            : p === "IP Loznica"
              ? "Loznica"
              : p;

/**
 * Daily (RBP Day-ahead) bookings of Gastrans and Transportgas Srbija, one line per gas day
 * and TSO, listing every point and direction (flow or reverse) that was booked. Days or TSOs
 * with no booking produce no line: an empty list means "nothing booked", not "unknown".
 */
export function dailyBookingLines(
  bookings: DailyBooking[],
): Array<{ tso: string; day: string; text: string }> {
  const groups = new Map<string, DailyBooking[]>();
  for (const b of bookings) {
    const k = `${b.day}|${b.tso}`;
    groups.set(k, [...(groups.get(k) ?? []), b]);
  }
  return [...groups.entries()].map(([k, list]) => {
    const [day, tso] = k.split("|");
    const parts = list.map((b) => `${shortPoint(b.point)} ${b.direction} ${f2(b.mcm)} mcm/d`);
    return { tso, day, text: `Daily booking on RBP, ${tso}, gas day ${day}: ${parts.join("; ")}.` };
  });
}

export interface Alert {
  level: "high" | "watch";
  text: string;
}

export interface AlertInput {
  flowDay: string | null;
  borderPoints: Array<{
    name: string;
    flow: number | null;
    technical: number | null;
    booked: number | null;
  }>;
  net: { net: number | null; avg7: number | null; change: number | null };
  d1Net: number | null;
  d1Day: string;
  check: D1Check | null;
  /** Routes whose net margin clears the arbitrage threshold. */
  arbitrage: Array<{ short: string; netMargin: number; day: string }>;
  priceDays: Array<{
    hub: string;
    change: number | null;
    spreadTtf: number | null;
    spreadDay: string | null;
  }>;
  /** RBP Day-ahead bookings (Gastrans, Transportgas Srbija) for the days to report. */
  dailyBookings?: DailyBooking[];
}

/** Only what crossed a threshold; an empty list means "nothing unusual". */
export function buildAlerts(i: AlertInput): Alert[] {
  const T = ALERT_THRESHOLDS;
  const out: Alert[] = [];
  for (const a of i.arbitrage)
    out.push({
      level: "high",
      text: `Arbitrage open: ${a.short} nets €${f2(a.netMargin)}/MWh for ${a.day} (indicative, capacity not checked).`,
    });
  for (const p of i.borderPoints) {
    if (p.technical === null || p.technical <= 0) continue;
    const util = p.flow !== null ? Math.abs(p.flow) / p.technical : null;
    const booked = p.booked !== null ? p.booked / p.technical : null;
    if (util !== null && util >= T.utilWatch)
      out.push({
        level: util >= T.utilHigh ? "high" : "watch",
        text: `${p.name} running at ${(util * 100).toFixed(0)}% of technical capacity (${f1(Math.abs(p.flow!))} of ${f1(p.technical)} mcm/d) on ${i.flowDay}.`,
      });
    else if (booked !== null && booked >= T.bookedFull)
      out.push({
        level: "watch",
        text: `${p.name} firm capacity ${(booked * 100).toFixed(0)}% booked: little firm capacity left.`,
      });
  }
  if (i.net.change !== null && Math.abs(i.net.change) >= T.netMove)
    out.push({
      level: "watch",
      text: `Net into Serbia ${f1(i.net.net!)} mcm/d on ${i.flowDay}, ${i.net.change > 0 ? "+" : "−"}${f1(Math.abs(i.net.change))} vs 7-day average.`,
    });
  if (i.d1Net !== null && i.net.net !== null && Math.abs(i.d1Net - i.net.net) >= T.netMove)
    out.push({
      level: "watch",
      text: `D+1 (${i.d1Day}) import need ${f1(i.d1Net)} mcm/d vs net ${f1(i.net.net)} on ${i.flowDay}: a ${i.d1Net > i.net.net ? "rise" : "drop"} of ${f1(Math.abs(i.d1Net - i.net.net))}.`,
    });
  if (i.check && Math.abs(i.check.error) >= T.netMove)
    out.push({
      level: "watch",
      text: `Yesterday's D+1 import need missed by ${f1(Math.abs(i.check.error))} mcm/d (expected ${f1(i.check.expected)}, actual ${f1(i.check.actual)}).`,
    });
  const ttf = i.priceDays.find((p) => p.hub === "TTF");
  if (ttf?.change != null && Math.abs(ttf.change) >= T.ttfMove)
    out.push({
      level: "watch",
      text: `TTF day-ahead ${ttf.change > 0 ? "up" : "down"} €${f2(Math.abs(ttf.change))}/MWh day on day.`,
    });
  for (const p of i.priceDays) {
    if (p.hub === "TTF" || p.spreadTtf === null || Math.abs(p.spreadTtf) < T.hubSpread) continue;
    out.push({
      level: "watch",
      text: `${p.hub} ${p.spreadTtf > 0 ? "premium" : "discount"} to TTF €${f2(Math.abs(p.spreadTtf))}/MWh (${p.spreadDay}).`,
    });
  }
  for (const l of dailyBookingLines(i.dailyBookings ?? []))
    out.push({ level: "watch", text: l.text });
  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === "high" ? -1 : 1));
}
