// Price board for the newsletter: how BGH / CEEGEX / CEGH / TTF and their spreads moved,
// and where the Arbitrage tab's models expect BGH, CEEGEX and the spread to go.
// Pure; relative imports only (unit-tested). Missing inputs stay null — nothing is filled in.

import { addDays } from "./series";
import type { PathPoint } from "./forecast";

export interface PricePoint {
  date: string;
  price: number;
}

export interface MoveRow {
  label: string;
  date: string;
  last: number;
  /** vs the previous observation */
  d1: number | null;
  /** vs the last observation at least 7 / 30 calendar days earlier */
  d7: number | null;
  d30: number | null;
  min30: number;
  max30: number;
  /** Share of the last 365 days' values at or below `last`, 0–1 (needs 60+ values). */
  pct12m: number | null;
}

const at = (xs: PricePoint[], onOrBefore: string) => {
  for (let i = xs.length - 1; i >= 0; i--) if (xs[i].date <= onOrBefore) return xs[i];
  return null;
};

export function moveRow(label: string, xs: PricePoint[]): MoveRow | null {
  const s = xs.filter((p) => Number.isFinite(p.price)).sort((a, b) => (a.date < b.date ? -1 : 1));
  if (!s.length) return null;
  const last = s[s.length - 1];
  const prev = s.length > 1 ? s[s.length - 2] : null;
  const w7 = at(s, addDays(last.date, -7));
  const w30 = at(s, addDays(last.date, -30));
  const win30 = s.filter((p) => p.date > addDays(last.date, -30)).map((p) => p.price);
  const year = s
    .filter((p) => p.date >= addDays(last.date, -365) && p.date < last.date)
    .map((p) => p.price);
  return {
    label,
    date: last.date,
    last: last.price,
    d1: prev ? last.price - prev.price : null,
    d7: w7 ? last.price - w7.price : null,
    d30: w30 ? last.price - w30.price : null,
    min30: Math.min(...win30),
    max30: Math.max(...win30),
    pct12m: year.length >= 60 ? year.filter((v) => v <= last.price).length / year.length : null,
  };
}

/** a − b on the days both have a price. */
export function spreadSeries(a: PricePoint[], b: PricePoint[]): PricePoint[] {
  const m = new Map(b.map((p) => [p.date, p.price]));
  return a
    .filter((p) => m.has(p.date))
    .map((p) => ({ date: p.date, price: p.price - m.get(p.date)! }));
}

export interface ForecastRow {
  label: string;
  lastDate: string | null;
  last: number | null;
  /** Ensemble path points at the requested steps (1-based calendar days ahead). */
  steps: Array<PathPoint | null>;
  /** p50 at the last step minus last actual. */
  change: number | null;
  /** Ensemble skill vs random walk at the last step. */
  skill: number | null;
  /** Technical score −1 … +1 (+ = up). */
  ta: number | null;
}

export function forecastRow(
  label: string,
  last: PricePoint | null,
  path: PathPoint[] | undefined,
  steps: number[],
  opts: { skill?: number[] | null; ta?: number | null } = {},
): ForecastRow {
  const pts = steps.map((k) => path?.[k - 1] ?? null);
  const end = pts[pts.length - 1];
  const sk = opts.skill?.[steps[steps.length - 1] - 1];
  return {
    label,
    lastDate: last?.date ?? null,
    last: last?.price ?? null,
    steps: pts,
    change: end && last ? end.p50 - last.price : null,
    skill: typeof sk === "number" && Number.isFinite(sk) ? sk : null,
    ta: path?.length ? (opts.ta ?? null) : null,
  };
}

/** Plain-text facts for the AI news brief: only numbers the newsletter shows. */
export function boardFacts(
  moves: MoveRow[],
  forecasts: ForecastRow[],
  extra: string[] = [],
): string {
  const f = (v: number | null) => (v === null ? "n/a" : v.toFixed(2));
  const lines = [
    "PRICE MOVES (EUR/MWh; d1 = vs previous day, d7 / d30 = vs 7 / 30 days earlier):",
    ...moves.map(
      (m) =>
        `- ${m.label} ${m.date}: ${f(m.last)} (d1 ${f(m.d1)}, d7 ${f(m.d7)}, d30 ${f(m.d30)}; 30d range ${f(m.min30)}–${f(m.max30)})`,
    ),
    "MODEL FORECASTS (ensemble p50 [80% band]):",
    ...forecasts.map(
      (r) =>
        `- ${r.label}: last ${f(r.last)} (${r.lastDate ?? "n/a"}); ` +
        r.steps
          .map((p) => (p ? `${p.date} ${f(p.p50)} [${f(p.lo)}–${f(p.hi)}]` : "n/a"))
          .join("; ") +
        (r.skill !== null ? `; skill vs random walk ${(r.skill * 100).toFixed(0)}%` : ""),
    ),
    ...extra,
  ];
  return lines.join("\n");
}
