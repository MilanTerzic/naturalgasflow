// Central configuration ported from the Streamlit dashboard (config.py).
// All constants and palette values match the v8 Kalotina workbook.

export const CONVERSION_MCM_TO_GWH = 10.55;
export const CONVERSION_MCM_TO_MWH = 10_550;
export const CONVERSION_MCM_TO_KWH = 10_550_000;

export const mwhPerDayToMcmPerDay = (v: number) => v / CONVERSION_MCM_TO_MWH;
export const kwhPerDayToMcmPerDay = (v: number) => v / CONVERSION_MCM_TO_KWH;

// Polynomial: y = 0.0007 x^3 - 0.0188 x^2 - 0.3194 x + 11.987  (highest power first)
export const POLY_COEFFS = [0.0007, -0.0188, -0.3194, 11.987] as const;
// Linear: y = -0.354 x + 11.396
export const LINEAR_COEFFS = [-0.354, 11.396] as const;

/**
 * Heating-degree-day demand model (default), fitted on Eurostat monthly Serbian inland
 * consumption (nrg_cb_gasm IC_CAL_MG, converted to 10.55 GWh/mcm) and Open-Meteo Belgrade
 * temperature. demand = baseMcm + perHddMcm × HDD up to coldKneeHdd, then coldPerHddMcm per
 * further degree, with HDD = max(baseTempC − 2-day mean temp, 0).
 * Refit with `bun run demand:calibrate` when Eurostat publishes new months.
 */
export const DEMAND_HDD_MODEL = {
  baseTempC: 18,
  /** Older months count half as much every 24 months. */
  halfLifeMonths: 24,
  baseMcm: 4.2052,
  perHddMcm: 0.6265,
  calibratedOn: "2019-01 to 2026-09",
  /**
   * Cold-day bend. The monthly fit is linear, but only households and district heating keep
   * adding demand in a freeze (industry is ~60% of AERS 2024 consumption). Beyond
   * coldKneeHdd heating degrees (+3 °C) each further degree adds coldPerHddMcm, so the curve
   * reaches Serbia's record day (~17 mcm/d, Srbijagas, Dec 2025) at about −10 °C instead of
   * at −1 °C. Months average well above the knee, so the monthly fit is unaffected.
   */
  coldKneeHdd: 15,
  coldPerHddMcm: 0.26,
  /** Walk-forward error 2021-01 to 2026-09 (each month predicted from earlier months only). */
  backtest: {
    mape: 9.5,
    heatingMape: 8.5,
    summerMape: 10.5,
    previousMape: 11.5,
    previousHeatingMape: 12.7,
  },
} as const;

/**
 * "hdd_power" = the fitted HDD curve with its average gas-to-power burn taken out of the base
 * and replaced by the recent ENTSO-E burn, plus a decaying correction from recent clean days
 * (see demand-adjust.ts). Opt-in until it has run alongside "hdd" for a few weeks.
 */
export type DemandModel = "hdd" | "cubic" | "hdd_power";
/** Curve shift each model is meant to run with (the cubic ran with +1 mcm/d). */
/**
 * Demand model used by default on the dashboard and always in the newsletter, so both show
 * the same forecast. Switch here to move both.
 */
export const DEFAULT_DEMAND_MODEL: DemandModel = "hdd";
export const DEMAND_MODEL_DEFAULT_SHIFT: Record<DemandModel, number> = {
  hdd: 0,
  cubic: 1,
  hdd_power: 0,
};

/**
 * Settings of the "hdd_power" demand model. None of these is fitted yet: the embedded burn is
 * an estimate (Pančevo CHP, ~0.5 mcm/d at 50% efficiency) to be replaced by the mean of the
 * ENTSO-E series over the calibration window, and the clean-day window assumes Banatski Dvor
 * is full and not yet withdrawing (the dashboard's own assumption for storage).
 */
export const DEMAND_V2 = {
  /** Gas-to-power burn assumed to sit inside DEMAND_HDD_MODEL.baseMcm, mcm/d. */
  embeddedPowerBurnMcm: 0.45,
  /** Days of ENTSO-E burn averaged for the forecast, and the fewest that are trusted. */
  powerBurnDays: 10,
  powerBurnMinDays: 5,
  /** Clean days (supply minus modelled demand) used for the bias, their half-life and cap. */
  biasDays: 14,
  biasMinDays: 5,
  biasHalfLifeDays: 3,
  biasCapMcm: 1.0,
  /** How fast the bias fades over the forecast days. */
  biasFadeHalfLifeDays: 3,
  /** Calendar window (MM-DD, inclusive) in which a day counts as clean for the bias. */
  cleanFrom: "10-01",
  cleanTo: "12-15",
} as const;

/** Assumed efficiency for converting gas-fired electricity into gas burn (display only). */
export const GAS_TO_POWER_EFFICIENCY = 0.5;

export const DOMESTIC_PRODUCTION_MCM = 0.5;
export const BIH_SHARE = 0.07;
/**
 * Bosnia consumption (all of it enters through Serbia at Zvornik) from Belgrade daily mean
 * temperature: baseMcm + perHddMcm × max(baseTempC − T, 0), mcm/d. Fitted on BHAS monthly
 * natural-gas imports Dec 2020 – Sep 2026 (67 months, R² 0.97, mean miss 0.04 mcm/d), with the
 * base at its 2026 level (summer use fell ~0.06 mcm/d in 2026). BHAS reports Sm3 at 15 °C.
 */
export const BIH_HDD_MODEL = {
  baseMcm: 0.24,
  perHddMcm: 0.0556,
  baseTempC: 18,
  calibratedOn: "BHAS monthly imports 2020-12 to 2026-09",
} as const;
/** Bosnia from temperature (BIH_HDD_MODEL) by default; off = BIH_SHARE of Bulgarian imports. */
export const BIH_FROM_TEMPERATURE = true;
export const MAX_STORAGE_INJECTION = 2.5;
/** Banatski Dvor maximum withdrawal, mcm/d. */
export const MAX_STORAGE_WITHDRAWAL = 5.0;
/**
 * A deficit (modelled demand − pipeline supply) above this, mcm/d, is read as Banatski Dvor
 * withdrawal (capped at MAX_STORAGE_WITHDRAWAL); anything beyond the cap is system gas.
 * 0 since 21 Dec 2026: the whole shortfall comes from storage, so supply + withdrawal
 * matches demand on every short day.
 */
export const BD_WITHDRAWAL_THRESHOLD_MCM = 0;
/**
 * Banatski Dvor is assumed full on this gas day; inferred withdrawals are deducted after it.
 */
export const BD_ASSUMED_FULL_ON = "2026-11-30";
/**
 * Reported Banatski Dvor withdrawal: a flat rate from `from` (inclusive) to `to` (inclusive;
 * null = until further notice, so forecast days carry it too). On these days it replaces the
 * deficit rule: storage withdrawal is this rate, and the rest of the supply gap is system gas
 * (or a residual surplus).
 *
 * null (since 21 Dec 2026): no fixed rate. Srbijagas withdraws only when supply falls short,
 * so every day, history included, uses the deficit rule: withdrawal = the gap between model
 * demand and pipeline supply when it exceeds BD_WITHDRAWAL_THRESHOLD_MCM, capped at
 * MAX_STORAGE_WITHDRAWAL. Set a rate here again only when one is actually reported.
 */
export const BD_KNOWN_WITHDRAWAL: { from: string; to: string | null; mcmPerDay: number } | null =
  null;
/** How Banatski Dvor withdrawal is counted, for chart and newsletter labels. */
export const BD_RULE_LABEL = `inferred when short: the whole gap between model demand and pipeline supply, max ${MAX_STORAGE_WITHDRAWAL} mcm/d`;
/** Short label for the reported rate, e.g. "3 mcm/d reported from 1 Dec"; else the rule. */
export function bdKnownLabel(): string {
  const k = BD_KNOWN_WITHDRAWAL;
  if (!k) return BD_RULE_LABEL;
  const day = (iso: string) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    });
  return `${k.mcmPerDay} mcm/d reported from ${day(k.from)}${k.to ? ` to ${day(k.to)}` : ""}`;
}
/** Reported Banatski Dvor withdrawal for a gas day, mcm/d; null outside the reported window. */
export function bdKnownWithdrawal(date: string): number | null {
  const k = BD_KNOWN_WITHDRAWAL;
  if (!k) return null;
  if (date < k.from || (k.to !== null && date > k.to)) return null;
  return k.mcmPerDay;
}
export const CURVE_SHIFT_DEFAULT = 0.0;
export const CURVE_DISTORTION_DEFAULT = 1.0;
export const DEMAND_FLOOR_MCM = 4.0;
/** Above Serbia's record day (~17 mcm/d, Srbijagas). */
export const MAX_SERBIAN_DAILY_MCM = 18.0;

export const BELGRADE_LAT = 44.7866;
export const BELGRADE_LON = 20.4489;

export const POINTS = {
  kiskundorozsma_hu: "Kiskundorozsma HU (HU→RS)",
  kireevo: "Kireevo / Zaychar (BG→RS)",
  kiskundorozsma_2: "Kiskundorozsma 2 / Horgos transit",
  kalotina: "Kalotina (BG→RS)",
} as const;

export type FlowPoint = keyof typeof POINTS;

export const ENTSOG_POINT_DIRECTIONS: Record<FlowPoint, string> = {
  kiskundorozsma_hu: "hu-tso-0001itp-00055exit",
  kireevo: "bg-tso-0001itp-00529exit",
  kiskundorozsma_2: "hu-tso-0001itp-10013entry",
  kalotina: "bg-tso-0001itp-00134exit",
};

// Palette — matches the original Plotly figures.
export const PALETTE = {
  kalotina: "#17803D",
  bgImport: "#76A9D6",
  production: "#3E5F7C",
  huOthers: "#7C3AED",
  huMet: "#ED7D31",
  demand: "#A51F2E",
  temp: "#2563EB",
  storagePos: "#2F855A",
  storageNeg: "#B42318",
  today: "#2563EB",
  grid: "rgba(203,213,225,0.75)",
  axis: "rgba(100,116,139,0.65)",
} as const;

export interface CapacityDef {
  tso: string;
  borderPoint: string;
  direction: "entry" | "exit";
  priceUnit: string;
  currency: "HUF" | "EUR";
}

export const CAPACITY_DEFS: CapacityDef[] = [
  {
    tso: "FGSZ",
    borderPoint: "Kiskundorozsma (HU)/Kiskundorozsma (RS)",
    direction: "exit",
    priceUnit: "HUF/kWh/h/day",
    currency: "HUF",
  },
  {
    tso: "Bulgartransgaz",
    borderPoint: "Kireevo (BG)/Zaychar (RS)",
    direction: "exit",
    priceUnit: "EUR/kWh/h/day",
    currency: "EUR",
  },
  {
    tso: "Gastrans",
    borderPoint: "Kireevo (BG)/Zaychar (RS)",
    direction: "entry",
    priceUnit: "EUR/kWh/h/day",
    currency: "EUR",
  },
  {
    tso: "Bulgartransgaz",
    borderPoint: "Kalotina (BG)/Dimitrovgrad (RS)",
    direction: "exit",
    priceUnit: "EUR/kWh/h/day",
    currency: "EUR",
  },
  {
    tso: "Gastrans",
    borderPoint: "Kiskundorozsma 2",
    direction: "exit",
    priceUnit: "EUR/kWh/h/day",
    currency: "EUR",
  },
  {
    tso: "FGSZ",
    borderPoint: "Kiskundorozsma 2",
    direction: "entry",
    priceUnit: "HUF/kWh/h/day",
    currency: "HUF",
  },
];
