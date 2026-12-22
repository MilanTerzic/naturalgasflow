// The newsletter "brief": every figure the email shows, computed once from plain inputs and
// passed to the email renderer as typed data (never parsed back out of sentences).
// Pure; no imports (unit-tested in tests/newsletter-brief.test.mjs).
//
// Rules kept throughout:
// - Missing stays missing (null), never zero; a zero is only shown when it was observed.
// - Values are computed unrounded and only formatted by the renderer.
// - Every figure carries its day; figures of different delivery or gas days are not mixed.
// - Booked capacity, nominated gas and physical flow are separate quantities.

export type Badge = "ACTUAL" | "FORECAST" | "ESTIMATED" | "PROVISIONAL" | "PENDING" | "UNAVAILABLE";

const ok = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// ------------------------------------------------------------------ demand outlook

export interface DemandDayInput {
  date: string;
  /** Modelled demand, mcm/d; null when there is no temperature for the day. */
  demand: number | null;
  /** Belgrade daily mean temperature used by the model, °C. */
  temperature: number | null;
}

export interface DemandRow {
  date: string;
  temperature: number | null;
  demand: number | null;
  /** Demand − previous day's demand, mcm/d (null on the first row or when either is missing). */
  dod: number | null;
  /** (demand − today) ÷ today, %. */
  vsTodayPct: number | null;
  isToday: boolean;
  isD1: boolean;
  isPeak: boolean;
  /** This forecast − the previous issue's forecast for the same gas day, mcm/d. */
  revision: number | null;
}

export interface DemandOutlook {
  from: string;
  to: string;
  rows: DemandRow[];
  /** Over the days that have a forecast; `complete` says whether that is all of them. */
  avg: number | null;
  total: number | null;
  peak: { date: string; demand: number } | null;
  peakVsTodayPct: number | null;
  complete: boolean;
  /** Mean modelled demand over the 7 days before today (same model, observed temperatures). */
  hist7Avg: number | null;
  /** Issue date the revisions compare against; null when no earlier forecast is stored. */
  revisedAgainst: string | null;
}

export function demandOutlook(args: {
  today: string;
  days: DemandDayInput[];
  /** Modelled demand of the days before today, any order. */
  history: DemandDayInput[];
  /** Previous issue's forecasts by gas day (earlier vintage), if stored. */
  previous?: { madeOn: string; byDay: Record<string, number> } | null;
  horizon?: number;
}): DemandOutlook {
  const horizon = args.horizon ?? 7;
  const byDay = new Map(args.days.map((d) => [d.date, d]));
  const dates = Array.from({ length: horizon }, (_, k) => addDays(args.today, k));
  const todayDemand = byDay.get(args.today)?.demand ?? null;
  const rows: DemandRow[] = dates.map((date, k) => {
    const d = byDay.get(date);
    const demand = ok(d?.demand) && ok(d?.temperature) ? d!.demand! : null;
    const prevDay = k > 0 ? byDay.get(dates[k - 1]) : undefined;
    const prevDemand = ok(prevDay?.demand) && ok(prevDay?.temperature) ? prevDay!.demand! : null;
    const prev = args.previous?.byDay[date];
    return {
      date,
      temperature: ok(d?.temperature) ? d!.temperature! : null,
      demand,
      dod: k > 0 && ok(demand) && ok(prevDemand) ? demand - prevDemand : null,
      vsTodayPct:
        k > 0 && ok(demand) && ok(todayDemand) && todayDemand > 0
          ? ((demand - todayDemand) / todayDemand) * 100
          : null,
      isToday: k === 0,
      isD1: k === 1,
      isPeak: false,
      revision: ok(demand) && ok(prev) ? demand - prev : null,
    };
  });
  const have = rows.filter((r): r is DemandRow & { demand: number } => ok(r.demand));
  let peak: DemandOutlook["peak"] = null;
  for (const r of have) if (!peak || r.demand > peak.demand) peak = { date: r.date, demand: r.demand };
  if (peak) rows.find((r) => r.date === peak!.date)!.isPeak = true;
  const hist = args.history
    .filter((h) => h.date < args.today && h.date >= addDays(args.today, -7))
    .map((h) => h.demand)
    .filter(ok);
  const revisions = rows.some((r) => r.revision !== null);
  return {
    from: dates[0],
    to: dates[dates.length - 1],
    rows,
    avg: mean(have.map((r) => r.demand)),
    total: have.length ? have.reduce((s, r) => s + r.demand, 0) : null,
    peak,
    peakVsTodayPct:
      peak && ok(todayDemand) && todayDemand > 0
        ? ((peak.demand - todayDemand) / todayDemand) * 100
        : null,
    complete: have.length === horizon,
    hist7Avg: hist.length === 7 ? mean(hist) : null,
    revisedAgainst: revisions ? (args.previous?.madeOn ?? null) : null,
  };
}

// ------------------------------------------------------------------ gas balance / import need

export interface BalanceLine {
  key: "demand" | "domestic" | "storage" | "imports";
  label: string;
  /** Signed contribution: demand positive, supply items negative, result positive. */
  value: number | null;
  badge: Badge;
  note?: string;
}

export interface ImportBalance {
  day: string;
  lines: BalanceLine[];
  imports: number | null;
  /** Gas nominated by MET at Kiskundorozsma HU→RS for the day (gas, not capacity). */
  huNominated: number | null;
  /** RBP day-ahead capacity at KKD1 HU→RS for the day (capacity, not gas); null = not published. */
  huDayAheadBooked: number | null;
  huDayAheadStatus: "published" | "pending" | "unavailable";
  /** imports − HU nominations: still to come via other routes, storage or linepack (assumption). */
  uncoveredAfterHu: number | null;
}

export function importBalance(a: {
  day: string;
  demand: number | null;
  domestic: number;
  /** Banatski Dvor withdrawal for the day, mcm/d (positive = withdrawal). */
  storage: number | null;
  storageBasis: "reported" | "inferred" | "none";
  huNominated: number | null;
  huDayAheadBooked: number | null;
  huDayAheadStatus: ImportBalance["huDayAheadStatus"];
}): ImportBalance {
  const imports = ok(a.demand) ? a.demand - a.domestic - (ok(a.storage) ? a.storage : 0) : null;
  return {
    day: a.day,
    lines: [
      { key: "demand", label: "Expected demand", value: a.demand, badge: "FORECAST" },
      { key: "domestic", label: "Domestic production", value: -a.domestic, badge: "ESTIMATED" },
      {
        key: "storage",
        label: "Banatski Dvor withdrawal",
        value: ok(a.storage) ? -a.storage : null,
        badge: a.storageBasis === "none" ? "UNAVAILABLE" : "ESTIMATED",
        note:
          a.storageBasis === "reported"
            ? "reported rate, assumed flat"
            : a.storageBasis === "inferred"
              ? "inferred from recent balance (model, not observed)"
              : "not deducted: no basis to estimate",
      },
      { key: "imports", label: "Required net imports", value: imports, badge: "ESTIMATED" },
    ],
    imports,
    huNominated: a.huNominated,
    huDayAheadBooked: a.huDayAheadBooked,
    huDayAheadStatus: a.huDayAheadStatus,
    uncoveredAfterHu: ok(imports) && ok(a.huNominated) ? imports - a.huNominated : null,
  };
}

export interface ImportCurveRow {
  date: string;
  demand: number | null;
  /** demand − domestic production, before any storage withdrawal (which is not modelled ahead). */
  grossImports: number | null;
  cumulative: number | null;
}

/** Gross import requirement per gas day (before storage) and its running total. */
export function importCurve(rows: DemandRow[], domestic: number): ImportCurveRow[] {
  let cum: number | null = 0;
  return rows.map((r) => {
    const gross = ok(r.demand) ? r.demand - domestic : null;
    cum = cum !== null && ok(gross) ? cum + gross : null;
    return { date: r.date, demand: r.demand, grossImports: gross, cumulative: cum };
  });
}

// ------------------------------------------------------------------ delivered prices into Serbia

export interface DeliveredRouteInput {
  id: string;
  label: string;
  hub: string;
  commodity: number | null;
  commodityFinal: boolean;
  transport: number | null;
  delivered: number | null;
  /** Worst tariff status on the route (VERIFIED / STALE / ESTIMATED / UNAVAILABLE). */
  tariffStatus: string;
}

export interface DeliveredRow extends DeliveredRouteInput {
  rank: number | null;
  diff: number | null;
  cheapest: boolean;
}

export interface DeliveredRanking {
  day: string;
  rows: DeliveredRow[];
  cheapestChanged: { from: string; to: string; fromDay: string } | null;
  provisional: boolean;
}

export function deliveredRanking(
  day: string,
  routes: DeliveredRouteInput[],
  previous?: { day: string; cheapestId: string | null } | null,
): DeliveredRanking {
  const priced = routes
    .filter((r) => ok(r.delivered) && r.tariffStatus !== "UNAVAILABLE")
    .sort((a, b) => a.delivered! - b.delivered!);
  const best = priced[0] ?? null;
  const rows: DeliveredRow[] = [
    ...priced.map((r, i) => ({
      ...r,
      rank: i + 1,
      diff: r.delivered! - best!.delivered!,
      cheapest: i === 0,
    })),
    ...routes
      .filter((r) => !priced.includes(r))
      .map((r) => ({ ...r, rank: null, diff: null, cheapest: false })),
  ];
  const prevId = previous?.cheapestId ?? null;
  return {
    day,
    rows,
    cheapestChanged:
      best && prevId && prevId !== best.id
        ? {
            from: routes.find((r) => r.id === prevId)?.label ?? prevId,
            to: best.label,
            fromDay: previous!.day,
          }
        : null,
    provisional: priced.some((r) => !r.commodityFinal),
  };
}

// ------------------------------------------------------------------ hub board

export interface HubInput {
  hub: string;
  /** Prices by delivery day (any order). */
  points: Array<{ date: string; price: number; final: boolean }>;
}

export interface HubRow {
  hub: string;
  date: string | null;
  price: number | null;
  provisional: boolean;
  /** Price − the hub's previous delivery day, €/MWh. */
  change: number | null;
  /** Price − TTF for the same delivery day; null when TTF has none for that day. */
  spreadTtf: number | null;
  /** Up to 7 latest delivery-day prices, oldest first. */
  spark: number[];
}

export interface SpreadRow {
  label: string;
  date: string;
  value: number;
  change: number | null;
}

export function hubBoard(
  hubs: HubInput[],
  latestDay: string,
): { rows: HubRow[]; spreads: SpreadRow[] } {
  const sorted = (h: HubInput | undefined) =>
    [...(h?.points ?? [])]
      .filter((p) => p.date <= latestDay && ok(p.price))
      .sort((a, b) => a.date.localeCompare(b.date));
  const ttf = new Map(sorted(hubs.find((h) => h.hub === "TTF")).map((p) => [p.date, p.price]));
  const rows = hubs.map((h) => {
    const xs = sorted(h);
    const last = xs.at(-1) ?? null;
    const prev = xs.at(-2) ?? null;
    const t = last ? ttf.get(last.date) : undefined;
    return {
      hub: h.hub,
      date: last?.date ?? null,
      price: last?.price ?? null,
      provisional: last ? !last.final : false,
      change: last && prev ? last.price - prev.price : null,
      spreadTtf: h.hub !== "TTF" && last && t !== undefined ? last.price - t : null,
      spark: xs.slice(-7).map((p) => p.price),
    };
  });
  // Spreads only on delivery days both hubs priced: latest common day and the one before.
  const spread = (label: string, a: string, b: string): SpreadRow | null => {
    const pa = new Map(sorted(hubs.find((h) => h.hub === a)).map((p) => [p.date, p.price]));
    const pb = new Map(sorted(hubs.find((h) => h.hub === b)).map((p) => [p.date, p.price]));
    const common = [...pa.keys()].filter((d) => pb.has(d)).sort();
    const d = common.at(-1);
    if (!d) return null;
    const p = common.at(-2);
    const v = pa.get(d)! - pb.get(d)!;
    return { label, date: d, value: v, change: p ? v - (pa.get(p)! - pb.get(p)!) : null };
  };
  const spreads = [
    spread("CEEGEX − BGH (HU–BG)", "CEEGEX", "BGH"),
    spread("CEEGEX − TTF (HU–TTF)", "CEEGEX", "TTF"),
    spread("BGH − TTF (BG–TTF)", "BGH", "TTF"),
  ].filter((s): s is SpreadRow => s !== null);
  return { rows, spreads };
}

// ------------------------------------------------------------------ flows and capacity

export interface FlowPointInput {
  id: string;
  label: string;
  direction: string;
  flow: number | null;
  avg7: number | null;
  technical: number | null;
  booked: number | null;
  /** RBP day-ahead result for D+1 at this point and direction (larger side, mcm/d). */
  d1: { status: "booked" | "none" | "pending" | "unavailable"; mcm: number | null };
}

export interface FlowPointRow extends FlowPointInput {
  dev: number | null;
  bookedPct: number | null;
  utilPct: number | null;
}

export function flowRows(points: FlowPointInput[]): FlowPointRow[] {
  return points.map((p) => ({
    ...p,
    dev: ok(p.flow) && ok(p.avg7) ? p.flow - p.avg7 : null,
    bookedPct:
      ok(p.booked) && ok(p.technical) && p.technical > 0 ? (p.booked / p.technical) * 100 : null,
    utilPct:
      ok(p.flow) && ok(p.technical) && p.technical > 0
        ? (Math.abs(p.flow) / p.technical) * 100
        : null,
  }));
}

// ------------------------------------------------------------------ storage

export interface StorageSiteView {
  key: string;
  label: string;
  date: string | null;
  /** mcm (Serbian sites) or % full (AGSI countries). */
  stock: number | null;
  pctFull: number | null;
  weekChange: number | null;
  /** Latest daily net flow: withdrawal positive, mcm/d. */
  withdrawal: number | null;
  spark: number[];
  badge: Badge;
  source: string;
}

export interface SerbianStorage {
  sites: StorageSiteView[];
  /** Banatski Dvor + Srbijagas in Hungary, only when both are for the same gas day. */
  total: { date: string; stock: number } | null;
}

export function serbianStorage(sites: StorageSiteView[]): SerbianStorage {
  const bd = sites.find((s) => s.key === "bd");
  const hu = sites.find((s) => s.key === "hu");
  return {
    sites,
    total:
      bd && hu && ok(bd.stock) && ok(hu.stock) && bd.date && bd.date === hu.date
        ? { date: bd.date, stock: bd.stock + hu.stock }
        : null,
  };
}

// ------------------------------------------------------------------ transit arbitrage

export interface TransitInput {
  label: string;
  day: string;
  spread: number | null;
  breakEven: number | null;
  netMargin: number | null;
  spark: number[];
}

export interface TransitView {
  rows: Array<TransitInput & { distance: number | null }>;
  /** True when every route is materially below break-even: one summary row is enough. */
  collapsed: boolean;
}

/** €/MWh below break-even from which a route counts as "materially" out of the money. */
export const TRANSIT_COLLAPSE_EUR = 2;

export function transitView(routes: TransitInput[]): TransitView {
  const rows = routes.map((r) => ({
    ...r,
    distance: ok(r.netMargin) && r.netMargin < 0 ? -r.netMargin : ok(r.netMargin) ? 0 : null,
  }));
  return {
    rows,
    collapsed:
      rows.length > 0 && rows.every((r) => ok(r.netMargin) && r.netMargin <= -TRANSIT_COLLAPSE_EUR),
  };
}

// ------------------------------------------------------------------ forecast performance

export interface ForecastQuality {
  /** What is compared: the D+1 net-import expectation vs ENTSOG net inflow into Serbia. */
  latest: { day: string; forecast: number; actual: number; error: number } | null;
  mae7: number | null;
  mae30: number | null;
  /** Mean (actual − forecast) over 30 days; positive = forecasts too low. */
  bias30: number | null;
  n7: number;
  n30: number;
}

/**
 * Stored D+1 net-import expectations against the actual net inflow on the same gas day.
 * Only gas days up to `lastActualDay` with both values count; windows end at that day.
 */
export function forecastQuality(
  stored: Array<{ forecast_for: string; made_on: string; net_mcm: number }>,
  actual: (day: string) => number | null,
  lastActualDay: string | null,
): ForecastQuality {
  const empty = { latest: null, mae7: null, mae30: null, bias30: null, n7: 0, n30: 0 };
  if (!lastActualDay) return empty;
  const pairs = stored
    .filter((s) => s.made_on < s.forecast_for && s.forecast_for <= lastActualDay)
    .map((s) => {
      const a = actual(s.forecast_for);
      return ok(a) && ok(s.net_mcm)
        ? { day: s.forecast_for, forecast: s.net_mcm, actual: a, error: a - s.net_mcm }
        : null;
    })
    .filter((p): p is NonNullable<typeof p> => p !== null)
    .sort((a, b) => b.day.localeCompare(a.day));
  if (!pairs.length) return empty;
  const within = (days: number) => pairs.filter((p) => p.day > addDays(lastActualDay, -days));
  const p7 = within(7);
  const p30 = within(30);
  return {
    latest: pairs[0].day === lastActualDay ? pairs[0] : null,
    mae7: mean(p7.map((p) => Math.abs(p.error))),
    mae30: mean(p30.map((p) => Math.abs(p.error))),
    bias30: mean(p30.map((p) => p.error)),
    n7: p7.length,
    n30: p30.length,
  };
}

// ------------------------------------------------------------------ KPIs

export interface KpiCard {
  id: string;
  label: string;
  value: number | null;
  unit: string;
  digits: number;
  /** Change and what it is against, e.g. "vs today". */
  delta: number | null;
  deltaDigits: number;
  deltaUnit: string;
  deltaLabel: string;
  /** Second, relative change (%), when meaningful. */
  deltaPct: number | null;
  sub: string;
  badge: Badge;
}

// ------------------------------------------------------------------ signals

export interface Signal {
  key: string;
  level: "critical" | "watch" | "info";
  text: string;
  /** Size relative to its threshold; ranks the non-critical signals. */
  score: number;
}

export const SIGNAL_LIMITS = {
  /** mcm/d: demand step from today to the week's peak, forecast revisions, flow drops. */
  demandMcm: 0.5,
  revisionMcm: 0.5,
  netMcm: 1.5,
  pointMcm: 1,
  /** flow ÷ technical. */
  utilisation: 0.9,
  /** mcm/d: D+1 import forecast error. */
  forecastErrorMcm: 1.5,
  /** pp week on week. */
  storagePp: 2,
  /** €/MWh within break-even that counts as "approaching". */
  transitNear: 1,
  maxSignals: 3,
} as const;

const s1 = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(1)}`;
const dm = (iso: string) => {
  const d = new Date(`${iso}T12:00:00Z`);
  return `${d.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" })} ${d.getUTCDate()} ${d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" })}`;
};
export const shortDate = dm;

export interface SignalInput {
  today: string;
  demand: DemandOutlook;
  balance: ImportBalance;
  delivered: DeliveredRanking;
  flowDay: string | null;
  net: { net: number | null; avg7: number | null; change: number | null };
  flows: FlowPointRow[];
  quality: ForecastQuality;
  storageWeekPp: { label: string; value: number | null } | null;
  transit: TransitView;
  /** Operational problems that must always be shown (failed reads, unpublished data). */
  critical: string[];
}

/**
 * Up to `maxSignals` commercially relevant moves, each one sentence with its number, plus every
 * critical warning. Nothing is returned when nothing material changed (no filler).
 */
export function buildSignals(i: SignalInput): Signal[] {
  const L = SIGNAL_LIMITS;
  const out: Signal[] = [];
  const today = i.demand.rows[0]?.demand ?? null;
  const peak = i.demand.peak;
  if (peak && ok(today) && peak.date !== i.today && peak.demand - today >= L.demandMcm) {
    out.push({
      key: "demand-peak",
      level: "info",
      score: (peak.demand - today) / L.demandMcm,
      text: `Demand rises to a ${peak.demand.toFixed(1)} mcm/d peak on ${dm(peak.date)}, ${s1(peak.demand - today)} vs today.`,
    });
  }
  const d1 = i.demand.rows[1];
  if (d1 && ok(d1.revision) && Math.abs(d1.revision) >= L.revisionMcm)
    out.push({
      key: "demand-revision",
      level: "info",
      score: Math.abs(d1.revision) / L.revisionMcm,
      text: `D+1 demand revised ${s1(d1.revision)} mcm/d since the previous issue.`,
    });
  if (i.delivered.cheapestChanged)
    out.push({
      key: "cheapest-route",
      level: "watch",
      score: 3,
      text: `Cheapest delivered route is now ${i.delivered.cheapestChanged.to} (was ${i.delivered.cheapestChanged.from}).`,
    });
  for (const f of i.flows) {
    if (ok(f.utilPct) && f.utilPct / 100 >= L.utilisation)
      out.push({
        key: `util-${f.id}`,
        level: f.utilPct >= 95 ? "watch" : "info",
        score: (f.utilPct / 100 / L.utilisation) * 2,
        text: `${f.label} ${f.direction} ran at ${Math.round(f.utilPct)}% of technical capacity on ${i.flowDay ? dm(i.flowDay) : "the flow day"}.`,
      });
  }
  if (ok(i.net.change) && i.net.change <= -L.netMcm) {
    const lead = [...i.flows]
      .filter((f) => ok(f.dev))
      .sort((a, b) => a.dev! - b.dev!)[0];
    out.push({
      key: "net-drop",
      level: "watch",
      score: Math.abs(i.net.change) / L.netMcm,
      text:
        `Net inflow ${s1(i.net.change)} mcm/d vs 7-day average on ${i.flowDay ? dm(i.flowDay) : "the flow day"}` +
        (lead && lead.dev! <= -L.pointMcm ? `, led by ${lead.label} (${s1(lead.dev!)}).` : "."),
    });
  }
  if (i.quality.latest && Math.abs(i.quality.latest.error) >= L.forecastErrorMcm)
    out.push({
      key: "forecast-miss",
      level: "watch",
      score: Math.abs(i.quality.latest.error) / L.forecastErrorMcm,
      text: `D+1 import forecast for ${dm(i.quality.latest.day)} missed by ${s1(i.quality.latest.error)} mcm/d (actual ${i.quality.latest.actual.toFixed(1)}).`,
    });
  if (i.storageWeekPp && ok(i.storageWeekPp.value) && Math.abs(i.storageWeekPp.value) >= L.storagePp)
    out.push({
      key: "storage",
      level: "info",
      score: Math.abs(i.storageWeekPp.value) / L.storagePp,
      text: `${i.storageWeekPp.label} ${s1(i.storageWeekPp.value)} pp week on week.`,
    });
  for (const t of i.transit.rows) {
    if (!ok(t.netMargin) || t.netMargin < -L.transitNear) continue;
    out.push({
      key: `transit-${t.label}`,
      level: t.netMargin >= 0 ? "watch" : "info",
      score: 2 + t.netMargin,
      text:
        t.netMargin >= 0
          ? `${t.label} transit nets €${t.netMargin.toFixed(2)}/MWh for ${dm(t.day)} (indicative, capacity not checked).`
          : `${t.label} transit within €${Math.abs(t.netMargin).toFixed(2)}/MWh of break-even for ${dm(t.day)}.`,
    });
  }
  const ranked = out.sort((a, b) => b.score - a.score).slice(0, L.maxSignals);
  return [
    ...i.critical.map((text, k) => ({ key: `critical-${k}`, level: "critical" as const, score: 99, text })),
    ...ranked,
  ];
}

// ------------------------------------------------------------------ subject and preheader

export function subjectLine(a: {
  d1Demand: number | null;
  d1VsTodayPct: number | null;
  ttf: { price: number; provisional: boolean } | null;
  imports: number | null;
}): string {
  const parts = ["Serbia Gas"];
  if (ok(a.d1Demand)) {
    const pct = ok(a.d1VsTodayPct)
      ? ` ${a.d1VsTodayPct >= 0 ? "↑" : "↓"}${Math.abs(Math.round(a.d1VsTodayPct))}%`
      : "";
    parts.push(`D+1 demand ${a.d1Demand.toFixed(1)}${pct}`);
  } else if (ok(a.imports)) parts.push(`D+1 imports ${a.imports.toFixed(1)}`);
  if (a.ttf) parts.push(`TTF €${a.ttf.price.toFixed(2)}${a.ttf.provisional ? " prov." : ""}`);
  return parts.join(" | ");
}

export function preheader(signals: Signal[], balance: ImportBalance): string {
  const top = signals.find((s) => s.level !== "critical") ?? signals[0];
  if (top) return top.text;
  return ok(balance.imports)
    ? `Required net imports ${balance.imports.toFixed(1)} mcm/d for ${dm(balance.day)}.`
    : "Serbian gas balance, prices and flows.";
}

// ------------------------------------------------------------------ the brief

export const BRIEF_SECTIONS = [
  { id: "snapshot", title: "Market snapshot and key signals" },
  { id: "bookings", title: "Capacity bookings, daily and monthly" },
  { id: "demand", title: "Serbian demand outlook" },
  { id: "balance", title: "Serbian gas balance and import requirements" },
  { id: "flows", title: "Physical flows and capacity" },
  { id: "storage", title: "Serbian and regional gas storage" },
  { id: "delivered", title: "Delivered gas prices into Serbia" },
  { id: "hubs", title: "Regional hub prices and spreads" },
  { id: "arbitrage", title: "Regional arbitrage opportunities" },
  { id: "news", title: "Market news and additional signals" },
] as const;
export type BriefSectionId = (typeof BRIEF_SECTIONS)[number]["id"];

export interface MonthlyCapacity {
  months: Array<{ key: string; label: string }>;
  /** Points RBP could not be read for: borders may be missing from `lines`. */
  incomplete?: string[];
  lines: Array<{
    label: string;
    /** Offering TSO and side, e.g. "FGSZ · HU side". */
    sub?: string;
    reverse?: boolean;
    byMonth: Record<string, number | null>;
    /** Capacity offered for the newest month, mcm/d; null when not offered or not known. */
    offered?: number | null;
  }>;
}

// ------------------------------------------------------------------ daily bookings tracker

export interface TrackerBooking {
  day: string;
  tso: string;
  point: string;
  direction: string;
  reverse: boolean;
  mcm: number;
}

export interface TrackerLine {
  key: string;
  /** Short point name, e.g. "Kiskundorozsma 1". */
  point: string;
  tso: string;
  side: string | null;
  /** "HU→RS", without the flow/reverse suffix. */
  direction: string;
  reverse: boolean;
  /** One value per tracker day; null = no daily booking that day. */
  values: Array<number | null>;
}

export interface BookingTracker {
  days: string[];
  today: string;
  deliveryDay: string;
  d1Status: "published" | "pending" | "unavailable";
  /** Points RBP could not be read for (their empty cells are unknown, not zero). */
  failed: string[];
  lines: TrackerLine[];
  /** Per day, each point and direction once (larger side). */
  totals: number[];
  max: number;
}

/**
 * RBP day-ahead bookings per point, direction and side for the tracker days. Every default
 * line (each point's flow direction, both sides) is listed even when nothing was booked;
 * other lines (e.g. reverse) only when booked. Totals count a point and direction once.
 */
export function bookingTracker(a: {
  days: string[];
  today: string;
  deliveryDay: string;
  d1Status: BookingTracker["d1Status"];
  failed: string[];
  defaults: Array<{ tso: string; point: string; direction: string }>;
  bookings: TrackerBooking[];
  shortPoint: (point: string) => string;
  sideOf: (tso: string, point: string) => string | null;
  pointOrder: string[];
  tsoOrder: string[];
}): BookingTracker {
  const lines = new Map<string, Omit<TrackerLine, "values">>();
  const add = (tso: string, point: string, direction: string, reverse: boolean) => {
    const key = `${tso}|${point}|${direction}`;
    if (!lines.has(key))
      lines.set(key, {
        key,
        point: a.shortPoint(point),
        tso,
        side: a.sideOf(tso, point),
        direction: direction.replace(/ \((flow|reverse)\)$/, ""),
        reverse,
      });
  };
  for (const d of a.defaults) add(d.tso, d.point, d.direction, false);
  for (const b of a.bookings) if (a.days.includes(b.day)) add(b.tso, b.point, b.direction, b.reverse);
  const cell = new Map(a.bookings.map((b) => [`${b.tso}|${b.point}|${b.direction}|${b.day}`, b.mcm]));
  const rank = (p: string) => {
    const i = a.pointOrder.findIndex((x) => p.startsWith(x));
    return i < 0 ? a.pointOrder.length : i;
  };
  const sorted = [...lines.values()].sort(
    (x, y) =>
      rank(x.point) - rank(y.point) ||
      Number(x.reverse) - Number(y.reverse) ||
      a.tsoOrder.indexOf(x.tso) - a.tsoOrder.indexOf(y.tso) ||
      x.key.localeCompare(y.key),
  );
  const totals = a.days.map((d) => {
    const perLink = new Map<string, number>();
    for (const b of a.bookings) {
      if (b.day !== d) continue;
      const k = `${b.point}|${b.direction}`;
      perLink.set(k, Math.max(perLink.get(k) ?? 0, b.mcm));
    }
    return [...perLink.values()].reduce((s, v) => s + v, 0);
  });
  const out = sorted.map((l) => ({
    ...l,
    values: a.days.map((d) => cell.get(`${l.key}|${d}`) ?? null),
  }));
  return {
    days: a.days,
    today: a.today,
    deliveryDay: a.deliveryDay,
    d1Status: a.d1Status,
    failed: a.failed,
    lines: out,
    totals,
    max: Math.max(0, ...out.flatMap((l) => l.values.filter(ok))),
  };
}

export interface NewsItem {
  title: string;
  source: string | null;
  link: string;
  implication: string;
}

export interface Brief {
  version: 1;
  dates: {
    publication: string;
    deliveryDay: string;
    flowDay: string | null;
    flowComplete: boolean;
    priceDay: string | null;
    demandFrom: string;
    demandTo: string;
  };
  subject: string;
  preheader: string;
  kpis: KpiCard[];
  signals: Signal[];
  demand: DemandOutlook;
  balance: ImportBalance;
  importCurve: ImportCurveRow[];
  delivered: DeliveredRanking;
  hubs: { rows: HubRow[]; spreads: SpreadRow[] };
  flows: { rows: FlowPointRow[]; net: { day: string | null; net: number | null; avg7: number | null; change: number | null } };
  storage: { serbian: SerbianStorage; regional: StorageSiteView[] };
  transit: TransitView;
  quality: ForecastQuality;
  news: NewsItem[];
  gasToPower: { day: string | null; mcm: number | null; note: string } | null;
  /** RBP monthly capacity, booked borders only (current and, once auctioned, next month). */
  monthly: MonthlyCapacity | null;
  /** RBP day-ahead bookings tracker (last 7 gas days and D+1). */
  tracker: BookingTracker | null;
  /** Visible sections in order, numbered 1..n (empty sections are left out). */
  sections: Array<{ id: BriefSectionId; n: number; title: string }>;
  /** Sources that failed or were not published at render time. */
  dataStatus: string[];
  model: { demand: string; weather: string };
}

/** Numbers the sections that have something to show, in the fixed order. */
export function visibleSections(has: Record<BriefSectionId, boolean>): Brief["sections"] {
  return BRIEF_SECTIONS.filter((s) => has[s.id]).map((s, i) => ({ ...s, n: i + 1 }));
}

export interface AssembleInput {
  today: string;
  deliveryDay: string;
  flowDay: string | null;
  flowComplete: boolean;
  demand: DemandOutlook;
  balance: ImportBalance;
  domestic: number;
  delivered: DeliveredRanking;
  hubs: { rows: HubRow[]; spreads: SpreadRow[] };
  flows: FlowPointRow[];
  net: { net: number | null; avg7: number | null; change: number | null };
  storage: { serbian: SerbianStorage; regional: StorageSiteView[] };
  transit: TransitView;
  quality: ForecastQuality;
  news: NewsItem[];
  gasToPower: Brief["gasToPower"];
  monthly?: MonthlyCapacity | null;
  tracker?: BookingTracker | null;
  critical: string[];
  dataStatus: string[];
  model: Brief["model"];
}

export function assembleBrief(i: AssembleInput): Brief {
  const d0 = i.demand.rows[0];
  const d1 = i.demand.rows[1];
  const ttf = i.hubs.rows.find((r) => r.hub === "TTF") ?? null;
  const cheapest = i.delivered.rows.find((r) => r.cheapest) ?? null;
  // Storage card: AGSI Serbia when published (actual), else the EU aggregate.
  const agsiRs = i.storage.regional.find((s) => s.key === "rs" && ok(s.pctFull)) ?? null;
  const eu = i.storage.regional.find((s) => s.key === "eu") ?? null;
  const storageCard = agsiRs ?? eu;
  const kpis: KpiCard[] = [
    {
      id: "demand-d1",
      label: `Serbia demand · ${dm(i.deliveryDay)}`,
      value: d1?.demand ?? null,
      unit: "mcm/d",
      digits: 1,
      delta: ok(d1?.demand) && ok(d0?.demand) ? d1!.demand! - d0!.demand! : null,
      deltaDigits: 1,
      deltaUnit: "",
      deltaLabel: "vs today",
      deltaPct: d1?.vsTodayPct ?? null,
      sub: ok(d1?.temperature) ? `${d1!.temperature!.toFixed(1)} °C Belgrade` : "no temperature",
      badge: ok(d1?.demand) ? "FORECAST" : "UNAVAILABLE",
    },
    {
      id: "imports-d1",
      label: `Net import need · ${dm(i.deliveryDay)}`,
      value: i.balance.imports,
      unit: "mcm/d",
      digits: 1,
      delta: ok(i.balance.imports) && ok(i.net.net) ? i.balance.imports - i.net.net : null,
      deltaDigits: 1,
      deltaUnit: "",
      deltaLabel: i.flowDay ? `vs actual ${dm(i.flowDay)}` : "",
      deltaPct: null,
      sub: "demand − production − storage",
      badge: ok(i.balance.imports) ? "ESTIMATED" : "UNAVAILABLE",
    },
    {
      id: "ttf",
      label: `TTF day-ahead · ${ttf?.date ? dm(ttf.date) : "—"}`,
      value: ttf?.price ?? null,
      unit: "€/MWh",
      digits: 2,
      delta: ttf?.change ?? null,
      deltaDigits: 2,
      deltaUnit: "",
      deltaLabel: "d/d",
      deltaPct: null,
      sub: ttf?.provisional ? "provisional" : "settled",
      badge: !ok(ttf?.price) ? "UNAVAILABLE" : ttf!.provisional ? "PROVISIONAL" : "ACTUAL",
    },
    {
      id: "net-actual",
      label: `Net inflow · ${i.flowDay ? dm(i.flowDay) : "—"}`,
      value: i.net.net,
      unit: "mcm/d",
      digits: 1,
      delta: i.net.change,
      deltaDigits: 1,
      deltaUnit: "",
      deltaLabel: "vs 7-day avg",
      deltaPct: null,
      sub: i.flowComplete ? "ENTSOG physical flow" : "incomplete gas day",
      badge: ok(i.net.net) ? "ACTUAL" : "UNAVAILABLE",
    },
    {
      id: "cheapest",
      label: `Cheapest delivered · ${dm(i.delivered.day)}`,
      value: cheapest?.delivered ?? null,
      unit: "€/MWh",
      digits: 2,
      delta: null,
      deltaDigits: 2,
      deltaUnit: "",
      deltaLabel: "",
      deltaPct: null,
      sub: cheapest ? `${cheapest.label} · indicative` : "no comparable prices",
      badge: !cheapest ? "UNAVAILABLE" : cheapest.commodityFinal ? "ESTIMATED" : "PROVISIONAL",
    },
    {
      id: "storage",
      label: `${agsiRs ? "Serbia" : "EU"} storage · ${storageCard?.date ? dm(storageCard.date) : "—"}`,
      value: storageCard?.pctFull ?? null,
      unit: "% full",
      digits: 1,
      delta: storageCard?.weekChange ?? null,
      deltaDigits: 1,
      deltaUnit: " pp",
      deltaLabel: "w/w",
      deltaPct: null,
      sub: "GIE AGSI+",
      badge: ok(storageCard?.pctFull) ? "ACTUAL" : "UNAVAILABLE",
    },
  ];
  const signals = buildSignals({
    today: i.today,
    demand: i.demand,
    balance: i.balance,
    delivered: i.delivered,
    flowDay: i.flowDay,
    net: i.net,
    flows: i.flows,
    quality: i.quality,
    storageWeekPp: storageCard
      ? { label: `${agsiRs ? "Serbian" : "EU"} storage`, value: storageCard.weekChange }
      : null,
    transit: i.transit,
    critical: i.critical,
  });
  const sections = visibleSections({
    snapshot: true,
    bookings: i.tracker != null || !!(i.monthly?.lines.length || i.monthly?.incomplete?.length),
    demand: i.demand.rows.some((r) => ok(r.demand)),
    balance: ok(i.balance.imports),
    delivered: i.delivered.rows.some((r) => ok(r.delivered)),
    hubs: i.hubs.rows.some((r) => ok(r.price)),
    flows: i.flows.some((r) => ok(r.flow)),
    storage:
      i.storage.serbian.sites.some((s) => ok(s.stock)) ||
      i.storage.regional.some((s) => ok(s.pctFull)),
    arbitrage: i.transit.rows.some((r) => ok(r.netMargin)),
    news: i.news.length > 0 || (i.gasToPower != null && ok(i.gasToPower.mcm)),
  });
  return {
    version: 1,
    dates: {
      publication: i.today,
      deliveryDay: i.deliveryDay,
      flowDay: i.flowDay,
      flowComplete: i.flowComplete,
      priceDay: ttf?.date ?? null,
      demandFrom: i.demand.from,
      demandTo: i.demand.to,
    },
    subject: subjectLine({
      d1Demand: d1?.demand ?? null,
      d1VsTodayPct: d1?.vsTodayPct ?? null,
      ttf: ttf && ok(ttf.price) ? { price: ttf.price, provisional: ttf.provisional } : null,
      imports: i.balance.imports,
    }),
    preheader: preheader(signals, i.balance),
    kpis,
    signals,
    demand: i.demand,
    balance: i.balance,
    importCurve: importCurve(i.demand.rows, i.domestic),
    delivered: i.delivered,
    hubs: i.hubs,
    flows: { rows: i.flows, net: { day: i.flowDay, ...i.net } },
    storage: i.storage,
    transit: i.transit,
    quality: i.quality,
    news: i.news,
    gasToPower: i.gasToPower,
    monthly: i.monthly ?? null,
    tracker: i.tracker ?? null,
    sections,
    dataStatus: i.dataStatus,
    model: i.model,
  };
}
