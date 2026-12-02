// Calibration and backtest of the heating-degree-day demand model against official monthly
// Serbian consumption. Pure; relative imports only (unit-tested in
// tests/demand-calibration.test.mjs, run by scripts/demand/calibrate.mjs).
//
// Daily model:  demand = baseMcm + perHddMcm × max(baseTempC − T2, 0)
// with T2 the mean of the day's and the previous day's Belgrade temperature. A month's
// predicted volume is the sum of its days, so the two coefficients are fitted by least
// squares on monthly totals: no daily actuals are needed.

export interface MonthlyActual {
  /** YYYY-MM */
  month: string;
  /** Consumption in dashboard mcm (10.55 GWh/mcm) for the whole month. */
  mcm: number;
}

export interface HddCoefficients {
  baseMcm: number;
  perHddMcm: number;
}

/** Mean of the day and the previous day; the day itself is required. */
export function twoDayMean(series: (number | null)[]): (number | null)[] {
  return series.map((t, i) => {
    if (t == null) return null;
    const prev = i > 0 ? series[i - 1] : null;
    return prev == null ? t : (t + prev) / 2;
  });
}

export const hdd = (t: number, baseTempC: number) => Math.max(baseTempC - t, 0);

/**
 * Per month: number of days and the sum of HDD. A month with any day lacking a temperature
 * is left out (its sum would be understated).
 */
export function monthlyHdd(
  dates: string[],
  temps: (number | null)[],
  baseTempC: number,
): Map<string, { days: number; hdd: number }> {
  const t2 = twoDayMean(temps);
  const out = new Map<string, { days: number; hdd: number; complete: boolean }>();
  dates.forEach((d, i) => {
    const m = d.slice(0, 7);
    const row = out.get(m) ?? { days: 0, hdd: 0, complete: true };
    row.days += 1;
    const t = t2[i];
    if (t == null) row.complete = false;
    else row.hdd += hdd(t, baseTempC);
    out.set(m, row);
  });
  const res = new Map<string, { days: number; hdd: number }>();
  for (const [m, r] of out) if (r.complete) res.set(m, { days: r.days, hdd: r.hdd });
  return res;
}

/** Months between two YYYY-MM keys (b − a). */
const monthGap = (a: string, b: string) =>
  (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7));

/**
 * Weighted least squares of month volume on [days, hddSum]. Each month's weight halves every
 * `halfLifeMonths` back from the latest month, so the fit follows structural change (new
 * plants, fuel switching) while still using older winters. Null when there is too little data.
 */
export function fitHdd(
  actuals: MonthlyActual[],
  hddByMonth: Map<string, { days: number; hdd: number }>,
  halfLifeMonths: number | null = null,
): HddCoefficients | null {
  const used = actuals.filter((r) => hddByMonth.has(r.month) && Number.isFinite(r.mcm));
  const latest = used.reduce((m, r) => (r.month > m ? r.month : m), "");
  let a11 = 0, a12 = 0, a22 = 0, b1 = 0, b2 = 0, n = 0;
  for (const { month, mcm } of used) {
    const x = hddByMonth.get(month)!;
    const w = halfLifeMonths ? 0.5 ** (monthGap(month, latest) / halfLifeMonths) : 1;
    a11 += w * x.days * x.days;
    a12 += w * x.days * x.hdd;
    a22 += w * x.hdd * x.hdd;
    b1 += w * x.days * mcm;
    b2 += w * x.hdd * mcm;
    n += 1;
  }
  const det = a11 * a22 - a12 * a12;
  if (n < 12 || Math.abs(det) < 1e-9) return null;
  return {
    baseMcm: (b1 * a22 - b2 * a12) / det,
    perHddMcm: (a11 * b2 - a12 * b1) / det,
  };
}

export interface BacktestRow {
  month: string;
  actualMcmPerDay: number;
  predictedMcmPerDay: number;
}

/**
 * Walk-forward test: each month is predicted with coefficients fitted only on earlier months
 * (at least `minTrainMonths`), so the error is what the model would have shown live.
 */
export function walkForward(
  actuals: MonthlyActual[],
  hddByMonth: Map<string, { days: number; hdd: number }>,
  minTrainMonths = 24,
  halfLifeMonths: number | null = null,
): BacktestRow[] {
  const sorted = [...actuals].sort((a, b) => a.month.localeCompare(b.month));
  const rows: BacktestRow[] = [];
  sorted.forEach((target, i) => {
    const train = sorted.slice(0, i).filter((r) => hddByMonth.has(r.month));
    const x = hddByMonth.get(target.month);
    if (!x || train.length < minTrainMonths) return;
    const c = fitHdd(train, hddByMonth, halfLifeMonths);
    if (!c) return;
    rows.push({
      month: target.month,
      actualMcmPerDay: target.mcm / x.days,
      predictedMcmPerDay: (c.baseMcm * x.days + c.perHddMcm * x.hdd) / x.days,
    });
  });
  return rows;
}

export interface ErrorSummary {
  months: number;
  /** Mean absolute percentage error, %. */
  mape: number;
  /** Mean of predicted − actual, mcm/d. */
  bias: number;
}

const HEATING = new Set(["10", "11", "12", "01", "02", "03"]);

export function summarize(
  rows: BacktestRow[],
  filter: "all" | "heating" | "summer" = "all",
): ErrorSummary | null {
  const sel = rows.filter((r) => {
    const heating = HEATING.has(r.month.slice(5, 7));
    return filter === "all" || (filter === "heating" ? heating : !heating);
  });
  if (!sel.length) return null;
  const mape =
    (sel.reduce((s, r) => s + Math.abs(r.predictedMcmPerDay - r.actualMcmPerDay) / r.actualMcmPerDay, 0) /
      sel.length) *
    100;
  const bias = sel.reduce((s, r) => s + (r.predictedMcmPerDay - r.actualMcmPerDay), 0) / sel.length;
  return { months: sel.length, mape, bias };
}
