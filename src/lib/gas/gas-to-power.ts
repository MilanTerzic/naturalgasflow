// Gas-to-power for Serbia from ENTSO-E actual generation (Fossil Gas, B04). Pure; relative
// imports only (unit-tested in tests/gas-to-power.test.mjs).
//
// Gas burn is estimated from electricity output at a fixed efficiency, so it is an
// indication, not a metered figure. It is shown next to demand, not added to it: the fitted
// demand model already contains average gas-to-power, and adding the daily series on top did
// not improve the monthly backtest (see scripts/demand/calibrate.mjs).
import { CONVERSION_MCM_TO_GWH, GAS_TO_POWER_EFFICIENCY } from "./config";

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
export function recentMean(rows: GasToPowerRow[], n: number): { burnMcm: number; days: number } | null {
  const vals = rows
    .slice(-n)
    .map((r) => r.gasBurnMcm)
    .filter((v): v is number => v != null);
  if (!vals.length) return null;
  return { burnMcm: vals.reduce((s, v) => s + v, 0) / vals.length, days: vals.length };
}
