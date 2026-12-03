// Gas-to-power for Serbia from ENTSO-E actual generation (Fossil Gas, B04). Pure; relative
// imports only (unit-tested in tests/gas-to-power.test.mjs).
//
// Gas burn is estimated from electricity output at a fixed efficiency, so it is an
// indication, not a metered figure. It is shown next to demand, not added to it: the fitted
// demand model already contains average gas-to-power, and adding the daily series on top did
// not improve the monthly backtest (see scripts/demand/calibrate.mjs).
import { CONVERSION_MCM_TO_GWH, GAS_TO_POWER_EFFICIENCY } from "./config";

/** Fewest published hours of today needed before the day is estimated from them. */
export const G2P_MIN_HOURS = 6;
/** Published hours at the end of a day whose mean output fills the hours still missing. */
export const G2P_TAIL_HOURS = 3;

/** How much of a day ENTSO-E has published. */
export interface DayCoverage {
  hours: number;
  /** Mean output over the last G2P_TAIL_HOURS published hours, MW. */
  tailMw: number;
}

export interface GasToPowerRow {
  date: string;
  ts: number;
  /** Gas-fired electricity, GWh/d; null when ENTSO-E has no data for the day. */
  generationGwh: number | null;
  /** Estimated gas burn, mcm/d; null when generation is missing. */
  gasBurnMcm: number | null;
}

export const gasBurnMcm = (generationGwh: number, efficiency = GAS_TO_POWER_EFFICIENCY) =>
  generationGwh / efficiency / CONVERSION_MCM_TO_GWH;

/**
 * One row per day before `today` (today is still being published hour by hour and would read
 * low). Days ENTSO-E did not return stay null.
 */
export function gasToPowerRows(
  dates: string[],
  today: string,
  generationByDate: Record<string, number>,
): GasToPowerRow[] {
  return dates
    .filter((d) => d < today)
    .map((date) => {
      const g = generationByDate[date];
      const generationGwh = g != null && Number.isFinite(g) ? g : null;
      return {
        date,
        ts: Date.parse(`${date}T00:00:00Z`),
        generationGwh,
        gasBurnMcm: generationGwh == null ? null : gasBurnMcm(generationGwh),
      };
    });
}

/** Mean over the last `n` rows that have data; null when none of them do. */
export function recentMean(
  rows: GasToPowerRow[],
  n: number,
): { burnMcm: number; days: number } | null {
  const vals = rows
    .slice(-n)
    .map((r) => r.gasBurnMcm)
    .filter((v): v is number => v != null);
  if (!vals.length) return null;
  return { burnMcm: vals.reduce((s, v) => s + v, 0) / vals.length, days: vals.length };
}

export interface GasToPowerAhead extends GasToPowerRow {
  kind: "estimate" | "forecast";
  /** What the figure rests on, for tooltips and notes. */
  basis: string;
}

/**
 * Today as an estimate (published hours, the rest held at the latest output) and tomorrow as a
 * forecast that holds today's estimate. With fewer than G2P_MIN_HOURS published, today stays
 * empty and tomorrow holds yesterday instead. Nothing is produced from missing data.
 */
export function gasToPowerAhead(
  today: string,
  generationByDate: Record<string, number>,
  coverageByDate: Record<string, DayCoverage>,
): [GasToPowerAhead, GasToPowerAhead] {
  const shift = (iso: string, n: number) =>
    new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const row = (
    date: string,
    kind: GasToPowerAhead["kind"],
    generationGwh: number | null,
    basis: string,
  ): GasToPowerAhead => ({
    date,
    ts: Date.parse(`${date}T00:00:00Z`),
    kind,
    generationGwh,
    gasBurnMcm: generationGwh == null ? null : gasBurnMcm(generationGwh),
    basis,
  });

  const published = generationByDate[today];
  const cov = coverageByDate[today];
  const hours = cov ? Math.min(24, cov.hours) : 0;
  const estimate =
    cov && hours >= G2P_MIN_HOURS && Number.isFinite(published)
      ? published + ((24 - hours) * cov.tailMw) / 1000
      : null;
  const todayRow = row(
    today,
    "estimate",
    estimate,
    estimate == null
      ? `only ${Math.floor(hours)} h published, ${G2P_MIN_HOURS} needed`
      : `${Math.floor(hours)} of 24 h published`,
  );

  const yesterday = generationByDate[shift(today, -1)];
  const held = estimate ?? (Number.isFinite(yesterday) ? yesterday : null);
  const forecast = row(
    shift(today, 1),
    "forecast",
    held,
    held == null
      ? "no recent data"
      : estimate != null
        ? "holds today's estimate"
        : "holds yesterday",
  );
  return [todayRow, forecast];
}

/**
 * Demand-model inputs from the ENTSO-E series: actual burn for complete days before today, and
 * the estimate/forecast for today and tomorrow (mcm/d).
 */
export function powerBurnInputs(
  today: string,
  generationByDate: Record<string, number>,
  coverageByDate: Record<string, DayCoverage>,
): {
  powerBurnByDate: Record<string, number>;
  powerBurnAhead: Record<string, number | null>;
} {
  const powerBurnByDate: Record<string, number> = {};
  for (const [date, gwh] of Object.entries(generationByDate)) {
    if (date < today && Number.isFinite(gwh)) powerBurnByDate[date] = gasBurnMcm(gwh);
  }
  const powerBurnAhead: Record<string, number | null> = {};
  for (const r of gasToPowerAhead(today, generationByDate, coverageByDate)) {
    powerBurnAhead[r.date] = r.gasBurnMcm;
  }
  return { powerBurnByDate, powerBurnAhead };
}
