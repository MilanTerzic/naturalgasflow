// Explicit energy-unit normalisation for ENTSOG daily values. Pure; no imports (unit-tested).
//
// Only exact, known daily-energy units are converted. A missing or unknown unit returns null
// so the caller drops the observation and reports it, instead of guessing a scale (a loose
// prefix match once made Kalotina read ~1000x too high).

/** kWh per day in one MWh per day. */
const KWH_PER_MWH = 1000;

const TO_MWH_PER_DAY: Record<string, number> = {
  "kwh/d": 1 / KWH_PER_MWH,
  "kwh/day": 1 / KWH_PER_MWH,
  "mwh/d": 1,
  "mwh/day": 1,
  "gwh/d": 1000,
  "gwh/day": 1000,
};

export function normaliseEnergyUnit(unit: string | null | undefined): string | null {
  if (typeof unit !== "string") return null;
  const u = unit.trim().toLowerCase().replace(/\s+/g, "");
  return u in TO_MWH_PER_DAY ? u : null;
}

/** Daily energy in MWh/d, or null when the value or unit is missing, unknown or not finite. */
export function energyPerDayToMwh(
  value: number | null | undefined,
  unit: string | null | undefined,
): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  const u = normaliseEnergyUnit(unit);
  if (!u) return null;
  return value * TO_MWH_PER_DAY[u];
}

/**
 * Ceiling for one point-direction's daily flow, mcm/d. The largest regional points (Strandzha 2,
 * TAP) run at ~60–70 mcm/d and Serbian points at ≤ 39 mcm/d technical; anything above this is a
 * publication error (on 2026-12-03 Horgoš came through at 353,914 mcm/d against 23.3
 * technical) and is dropped like an unknown unit rather than shown or summed.
 */
export const MAX_PLAUSIBLE_POINT_MCM = 150;

export function isPlausiblePointMcm(mcm: number | null | undefined): mcm is number {
  return mcm != null && Number.isFinite(mcm) && Math.abs(mcm) <= MAX_PLAUSIBLE_POINT_MCM;
}
