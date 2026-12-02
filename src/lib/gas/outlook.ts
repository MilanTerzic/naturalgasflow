// Price outlook helpers: week-on-week fundamentals and a technical price chart.
// Pure; relative imports only (unit-tested in tests/outlook.test.mjs).
// Averages use only days that have a value; too few days gives null, never a filled number.

import { bollinger, sma } from "./arb/ta";

export interface Obs {
  date: string;
  value: number | null;
}

export interface WindowMean {
  mean: number | null;
  days: number;
}

const DAY_MS = 86_400_000;
export const shiftDay = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** Mean over [from, to] (inclusive) of the days that have a value; null below minDays. */
export function windowMean(obs: Obs[], from: string, to: string, minDays: number): WindowMean {
  const vals = obs
    .filter((o) => o.date >= from && o.date <= to && o.value !== null && Number.isFinite(o.value))
    .map((o) => o.value as number);
  return {
    mean: vals.length >= minDays && vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null,
    days: vals.length,
  };
}

/** How a rise in the driver tends to move prices: +1 raises them, −1 lowers them. */
export type Polarity = 1 | -1;
export type PriceRead = "supportive" | "bearish" | "neutral";

export interface FundamentalRow {
  id: string;
  label: string;
  unit: string;
  recentLabel: string;
  previousLabel: string;
  recent: WindowMean;
  previous: WindowMean;
  change: number | null;
  /** Direction this change gives prices, or null when the driver has no clear price link. */
  read: PriceRead | null;
  why: string;
}

/**
 * Read of a change for prices: a move larger than `threshold` in the direction of `polarity`
 * is supportive (bullish), the opposite way bearish, smaller moves neutral.
 */
export function priceRead(
  change: number | null,
  polarity: Polarity | null,
  threshold: number,
): PriceRead | null {
  if (change === null || polarity === null) return null;
  const signed = change * polarity;
  if (signed > threshold) return "supportive";
  if (signed < -threshold) return "bearish";
  return "neutral";
}

export interface RowSpec {
  id: string;
  label: string;
  unit: string;
  obs: Obs[];
  recent: [string, string];
  previous: [string, string];
  recentLabel: string;
  previousLabel: string;
  polarity: Polarity | null;
  threshold: number;
  why: string;
  minDays?: number;
}

export function fundamentalRow(spec: RowSpec): FundamentalRow {
  const minDays = spec.minDays ?? 4;
  const recent = windowMean(spec.obs, spec.recent[0], spec.recent[1], minDays);
  const previous = windowMean(spec.obs, spec.previous[0], spec.previous[1], minDays);
  const change = recent.mean !== null && previous.mean !== null ? recent.mean - previous.mean : null;
  return {
    id: spec.id,
    label: spec.label,
    unit: spec.unit,
    recentLabel: spec.recentLabel,
    previousLabel: spec.previousLabel,
    recent,
    previous,
    change,
    read: priceRead(change, spec.polarity, spec.threshold),
    why: spec.why,
  };
}

export function readTally(rows: FundamentalRow[]) {
  return {
    supportive: rows.filter((r) => r.read === "supportive").length,
    bearish: rows.filter((r) => r.read === "bearish").length,
    neutral: rows.filter((r) => r.read === "neutral").length,
    missing: rows.filter((r) => r.read === null && r.change === null).length,
  };
}

export interface PricePointLike {
  date: string;
  price: number;
  final: boolean;
}

export interface TechnicalRow {
  date: string;
  price: number;
  sma20: number | null;
  sma50: number | null;
  upper: number | null;
  lower: number | null;
  provisional: boolean;
}

/**
 * Price with SMA20, SMA50 and Bollinger(20, 2) over the series' own trading days (weekends
 * and holidays are simply absent), computed on the full history and then cut to `fromDate`.
 */
export function technicalRows(prices: PricePointLike[], fromDate: string): TechnicalRow[] {
  const sorted = [...prices].sort((a, b) => a.date.localeCompare(b.date));
  const xs = sorted.map((p) => p.price);
  const s20 = sma(xs, 20);
  const s50 = sma(xs, 50);
  const bands = bollinger(xs, 20, 2);
  return sorted
    .map((p, i) => ({
      date: p.date,
      price: p.price,
      sma20: s20[i],
      sma50: s50[i],
      upper: bands[i].upper,
      lower: bands[i].lower,
      provisional: !p.final,
    }))
    .filter((r) => r.date >= fromDate);
}

export type Trend = "uptrend" | "downtrend" | "range" | "insufficient";

/** Price above both averages with SMA20 > SMA50 = uptrend; the mirror = downtrend. */
export function trendOf(row: TechnicalRow | undefined): Trend {
  if (!row || row.sma20 === null || row.sma50 === null) return "insufficient";
  if (row.price > row.sma20 && row.sma20 > row.sma50) return "uptrend";
  if (row.price < row.sma20 && row.sma20 < row.sma50) return "downtrend";
  return "range";
}
