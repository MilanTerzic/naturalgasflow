// Display unit for gas flows and volumes. Everything is computed in mcm; this module only
// converts at the point of display, always with the dashboard factor (1 mcm = 10.55 GWh).
// Missing stays missing: null/NaN in, null (or "-") out.
// Pure; relative imports only (unit-tested in tests/flow-unit.test.mjs).

import { CONVERSION_MCM_TO_MWH } from "./config";

export type FlowUnit = "mcm" | "mwh";

export const parseFlowUnit = (raw: unknown): FlowUnit => (raw === "mwh" ? "mwh" : "mcm");

/** Label for a daily rate: "mcm/d" or "MWh/d". */
export const rateLabel = (u: FlowUnit) => (u === "mwh" ? "MWh/d" : "mcm/d");

/** Label for a stock or a total: "mcm" or "MWh". */
export const volumeLabel = (u: FlowUnit) => (u === "mwh" ? "MWh" : "mcm");

export function fromMcm(v: number | null | undefined, u: FlowUnit): number | null {
  if (v == null || !Number.isFinite(v)) return null;
  return u === "mwh" ? v * CONVERSION_MCM_TO_MWH : v;
}

const nf = {
  mcm: new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  mwh: new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }),
};

/** Formats an mcm value in the chosen unit, without the unit label. */
export function fmtFlow(mcm: number | null | undefined, u: FlowUnit, signed = false): string {
  const v = fromMcm(mcm, u);
  if (v === null) return "-";
  const s = nf[u].format(Math.abs(v));
  if (v < 0) return `−${s}`;
  return signed && v > 0 ? `+${s}` : s;
}

/** Formats an already-converted value (e.g. a chart axis tick) in the chosen unit. */
export function fmtConverted(v: number | null | undefined, u: FlowUnit): string {
  if (v == null || !Number.isFinite(v)) return "-";
  return nf[u].format(v);
}

/** Compact axis tick: 116,050 → "116k" in MWh; mcm keeps one decimal. */
export function fmtAxis(v: number, u: FlowUnit): string {
  if (!Number.isFinite(v)) return "";
  if (u === "mcm") return Number.isInteger(v) ? String(v) : v.toFixed(1);
  return Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : String(Math.round(v));
}
