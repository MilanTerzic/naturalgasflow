// Central configuration ported from the Streamlit dashboard (config.py).
//
// Two energy conversions exist and must never be mixed:
// - 10.55 GWh/mcm: everything derived from ENTSOG energy data (flows, capacity, KPIs).
// - 10.51 GWh/mcm: the Serbian_natural_gas_balance_v8 workbook. The demand regression was
//   calibrated on workbook mcm, so its output is converted to dashboard mcm via energy
//   (WORKBOOK_TO_DASHBOARD_MCM) before it meets any ENTSOG-derived number.

export const CONVERSION_MCM_TO_GWH = 10.55;
/** Workbook conversion; used only to bring workbook-calibrated demand into energy terms. */
export const WORKBOOK_MCM_TO_GWH = 10.51;
/** Workbook mcm -> dashboard mcm at equal energy (10.51 / 10.55). */
export const WORKBOOK_TO_DASHBOARD_MCM = WORKBOOK_MCM_TO_GWH / CONVERSION_MCM_TO_GWH;
export const CONVERSION_MCM_TO_MWH = 10_550;
export const CONVERSION_MCM_TO_KWH = 10_550_000;

export const mwhPerDayToMcmPerDay = (v: number) => v / CONVERSION_MCM_TO_MWH;
export const kwhPerDayToMcmPerDay = (v: number) => v / CONVERSION_MCM_TO_KWH;

// Polynomial: y = 0.0007 x^3 - 0.0188 x^2 - 0.3194 x + 11.987  (highest power first)
export const POLY_COEFFS = [0.0007, -0.0188, -0.3194, 11.987] as const;
// Workbook calibration ('Serbian Gas Cons. forecast'!T10:W10): each term of the cubic is
// scaled by its own multiplier (highest power first, same order as POLY_COEFFS).
export const POLY_TERM_MULTIPLIERS = [
  0.7061964738021661, 0.5000000000000363, 1.0711859395524412, 1.1918076456148468,
] as const;
/** Workbook temperature floor for the curve, °C ('Serbian Gas Cons. forecast'!S10). */
export const DEMAND_TEMP_FLOOR_C = -6;
/** Workbook temperature smoothing: 0.15 × previous day + 0.70 × day + 0.15 × next day. */
export const DEMAND_TEMP_WEIGHTS = { prev: 0.15, day: 0.7, next: 0.15 } as const;
// Linear: y = -0.354 x + 11.396
export const LINEAR_COEFFS = [-0.354, 11.396] as const;

export const DOMESTIC_PRODUCTION_MCM = 0.5;
export const BIH_SHARE = 0.07;
export const MAX_STORAGE_INJECTION = 2.5;
export const MAX_STORAGE_WITHDRAWAL = 5.0;
export const CURVE_SHIFT_DEFAULT = 0.0;
export const CURVE_DISTORTION_DEFAULT = 1.0;
export const DEMAND_FLOOR_MCM = 4.0;
export const MAX_SERBIAN_DAILY_MCM = 19.0;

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
