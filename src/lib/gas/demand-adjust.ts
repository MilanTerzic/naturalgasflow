// Adjustments of the fitted demand curve: ENTSO-E gas-to-power burn and a bias correction from
// recent clean days. Pure; relative imports only (unit-tested in tests/demand-adjust.test.mjs).
//
// Demand ("hdd_power") = (baseMcm − embedded power burn) + perHddMcm × HDD + power burn + bias
//  - power burn: the actual ENTSO-E value for past days, the Gas-to-power estimate/forecast for
//    today and tomorrow (held for later days), else the recent ENTSO-E mean;
//  - bias: how far supply on recent clean days exceeded the modelled demand, weighted towards
//    the latest days, capped, and faded out over the forecast days.
// Nothing here is fitted. The constants in DEMAND_V2 are stated assumptions.
import { DEMAND_HDD_MODEL, DEMAND_V2 } from "./config";
import type { BalanceRow } from "./types";

const dayMs = 86_400_000;
const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / dayMs);

/** The fitted HDD curve with the embedded power burn removed from the base, mcm/d. */
/** Temperature-driven part of the HDD curve, with the cold-day bend, mcm/d. */
export function hddHeatingMcm(avgTempC: number): number {
  const m = DEMAND_HDD_MODEL;
  const hdd = Math.max(m.baseTempC - avgTempC, 0);
  const steep = Math.min(hdd, m.coldKneeHdd);
  return m.perHddMcm * steep + m.coldPerHddMcm * Math.max(hdd - m.coldKneeHdd, 0);
}

export function hddNonPowerDemand(avgTempC: number): number {
  const m = DEMAND_HDD_MODEL;
  return m.baseMcm - DEMAND_V2.embeddedPowerBurnMcm + hddHeatingMcm(avgTempC);
}

export interface PowerBurnForecast {
  burnMcm: number;
  /** Days of ENTSO-E data behind it; 0 when it fell back to the embedded average. */
  days: number;
  fallback: boolean;
}

/**
 * Mean of the last `powerBurnDays` days before `asOf` that have an ENTSO-E value. With fewer
 * than `powerBurnMinDays` it returns the embedded average, so a missing feed leaves demand
 * where the plain HDD model puts it.
 */
export function forecastPowerBurn(
  burnByDate: Record<string, number | null | undefined>,
  asOf: string,
): PowerBurnForecast {
  const vals: number[] = [];
  for (
    let back = 1;
    back <= DEMAND_V2.powerBurnDays * 2 && vals.length < DEMAND_V2.powerBurnDays;
    back += 1
  ) {
    const d = new Date(Date.parse(`${asOf}T00:00:00Z`) - back * dayMs).toISOString().slice(0, 10);
    const v = burnByDate[d];
    if (v != null && Number.isFinite(v) && v >= 0) vals.push(v);
  }
  if (vals.length < DEMAND_V2.powerBurnMinDays) {
    return { burnMcm: DEMAND_V2.embeddedPowerBurnMcm, days: 0, fallback: true };
  }
  return {
    burnMcm: vals.reduce((s, v) => s + v, 0) / vals.length,
    days: vals.length,
    fallback: false,
  };
}

export interface CleanResidual {
  date: string;
  /** Supply minus modelled demand, mcm/d. */
  residualMcm: number;
}

const inWindow = (date: string) => {
  const md = date.slice(5);
  return md >= DEMAND_V2.cleanFrom && md <= DEMAND_V2.cleanTo;
};

type CleanRow = Pick<
  BalanceRow,
  | "date"
  | "is_forecast"
  | "source_type"
  | "supply_available"
  | "balance_available"
  | "serbian_available_supply_mcm"
  | "demand_mcm"
>;

/**
 * Days on which supply is a fair read of demand: published (not carried over or provisional)
 * flows, a computable balance, inside the calendar window where storage is assumed idle.
 */
export function cleanResiduals(rows: CleanRow[]): CleanResidual[] {
  const out: CleanResidual[] = [];
  for (const r of rows) {
    if (r.is_forecast || r.source_type !== "actual") continue;
    if (!r.supply_available || !r.balance_available || r.demand_mcm == null) continue;
    if (!inWindow(r.date)) continue;
    out.push({ date: r.date, residualMcm: r.serbian_available_supply_mcm - r.demand_mcm });
  }
  return out;
}

export interface Bias {
  biasMcm: number;
  days: number;
}

/** Recency-weighted mean of the last clean residuals before `asOf`, capped; 0 with too few. */
export function biasFromResiduals(residuals: CleanResidual[], asOf: string): Bias {
  const recent = residuals
    .filter((r) => r.date < asOf && Number.isFinite(r.residualMcm))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, DEMAND_V2.biasDays);
  if (recent.length < DEMAND_V2.biasMinDays) return { biasMcm: 0, days: recent.length };
  let num = 0;
  let den = 0;
  for (const r of recent) {
    const w = 0.5 ** (daysBetween(r.date, asOf) / DEMAND_V2.biasHalfLifeDays);
    num += w * r.residualMcm;
    den += w;
  }
  const raw = den > 0 ? num / den : 0;
  const cap = DEMAND_V2.biasCapMcm;
  return { biasMcm: Math.max(-cap, Math.min(cap, raw)), days: recent.length };
}

/** The bias still applied `daysAhead` days after today (full today, halves every few days). */
export function fadedBias(biasMcm: number, daysAhead: number): number {
  if (!biasMcm || daysAhead < 0) return 0;
  return biasMcm * 0.5 ** (daysAhead / DEMAND_V2.biasFadeHalfLifeDays);
}
