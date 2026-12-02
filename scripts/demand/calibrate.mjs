// Refits the heating-degree-day demand model on official monthly Serbian consumption and
// prints the coefficients for DEMAND_HDD_MODEL in src/lib/gas/config.ts, with a walk-forward
// backtest against the previous cubic. Run: bun run demand:calibrate
//
// Data (public, no key):
// - Eurostat nrg_cb_gasm, geo RS, IC_CAL_MG (inland consumption), TJ (GCV), converted to
//   dashboard mcm at 10.55 GWh/mcm. TI_EHG_MAP (power and heat plants) is reported alongside.
// - Eurostat nrg_cb_pem, geo RS, G3000: gas-fired electricity, GWh.
// - Open-Meteo archive, Belgrade daily mean temperature.
import {
  BELGRADE_LAT,
  BELGRADE_LON,
  CONVERSION_MCM_TO_GWH,
  DEMAND_HDD_MODEL,
  MAX_SERBIAN_DAILY_MCM,
  POLY_COEFFS,
} from "../../src/lib/gas/config.ts";
import {
  fitHdd,
  monthlyHdd,
  summarize,
  twoDayMean,
  walkForward,
} from "../../src/lib/gas/demand-calibration.ts";

const FROM = "2019-01";
const EUROSTAT = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data";

async function eurostat(dataset, query) {
  const res = await fetch(`${EUROSTAT}/${dataset}?geo=RS&sinceTimePeriod=${FROM}&${query}`);
  if (!res.ok) throw new Error(`Eurostat ${dataset} HTTP ${res.status}`);
  const d = await res.json();
  const times = d.dimension.time.category.index;
  const nt = Object.keys(times).length;
  const bals = d.dimension.nrg_bal?.category.index ?? { _: 0 };
  const out = {};
  for (const [bal, bi] of Object.entries(bals)) {
    for (const [t, ti] of Object.entries(times)) {
      const v = d.value[String(bi * nt + ti)];
      if (v != null) (out[bal] ??= {})[t] = v;
    }
  }
  return out;
}

const tj = await eurostat("nrg_cb_gasm", "unit=TJ_GCV&siec=G3000");
const el = (await eurostat("nrg_cb_pem", "unit=GWH&siec=G3000"))._ ?? {};
const toMcm = (v) => v / 3.6 / CONVERSION_MCM_TO_GWH;
const actuals = Object.entries(tj.IC_CAL_MG)
  .map(([month, v]) => ({ month, mcm: toMcm(v) }))
  .sort((a, b) => a.month.localeCompare(b.month));
const last = actuals.at(-1).month;

const start = `${FROM}-01`;
const lastDay = new Date(Date.UTC(+last.slice(0, 4), +last.slice(5, 7), 0)).toISOString().slice(0, 10);
const om = await fetch(
  `https://archive-api.open-meteo.com/v1/archive?latitude=${BELGRADE_LAT}&longitude=${BELGRADE_LON}` +
    `&start_date=${start}&end_date=${lastDay}&daily=temperature_2m_mean&timezone=Europe%2FBelgrade`,
).then((r) => r.json());
const dates = om.daily.time;
const temps = om.daily.temperature_2m_mean;

const base = DEMAND_HDD_MODEL.baseTempC;
const hddByMonth = monthlyHdd(dates, temps, base);
const hl = DEMAND_HDD_MODEL.halfLifeMonths;
const fit = fitHdd(actuals, hddByMonth, hl);
const wf = walkForward(actuals, hddByMonth, 24, hl);

// Previous method as it ran on the dashboard (cubic on the 2-day mean, +1 mcm/d shift).
const t2 = twoDayMean(temps);
const prevByMonth = new Map();
dates.forEach((d, i) => {
  if (t2[i] == null) return;
  const x = t2[i];
  const y = POLY_COEFFS.reduce((acc, c) => acc * x + c, 0) + 1;
  const m = d.slice(0, 7);
  prevByMonth.set(m, (prevByMonth.get(m) ?? 0) + Math.min(Math.max(y, 0), MAX_SERBIAN_DAILY_MCM));
});
const prevRows = wf.map((r) => ({
  ...r,
  predictedMcmPerDay: prevByMonth.get(r.month) / hddByMonth.get(r.month).days,
}));

const fmt = (s) => (s ? `MAPE ${s.mape.toFixed(1)}%, bias ${s.bias >= 0 ? "+" : ""}${s.bias.toFixed(2)} mcm/d (${s.months} months)` : "n/a");
console.log(`Eurostat monthly consumption ${actuals[0].month}..${last}, HDD base ${base} °C, half-life ${hl} months`);
console.log(`Fitted on all months: baseMcm ${fit.baseMcm.toFixed(4)}, perHddMcm ${fit.perHddMcm.toFixed(4)}`);
console.log(`In config:            baseMcm ${DEMAND_HDD_MODEL.baseMcm}, perHddMcm ${DEMAND_HDD_MODEL.perHddMcm}`);
console.log(`Walk-forward ${wf[0]?.month}..${wf.at(-1)?.month}`);
for (const f of ["all", "heating", "summer"]) {
  console.log(`  ${f.padEnd(7)} new: ${fmt(summarize(wf, f))}`);
  console.log(`  ${f.padEnd(7)} previous cubic +1: ${fmt(summarize(prevRows, f))}`);
}
console.log("Year  actual mcm/d  power+heat plants %  gas-fired electricity GWh/d");
for (const y of [...new Set(actuals.map((a) => a.month.slice(0, 4)))]) {
  const ms = actuals.filter((a) => a.month.startsWith(y));
  const days = ms.reduce((s, a) => s + (hddByMonth.get(a.month)?.days ?? 0), 0);
  const tot = ms.reduce((s, a) => s + a.mcm, 0);
  const g2p = ms.reduce((s, a) => s + toMcm(tj.TI_EHG_MAP?.[a.month] ?? NaN), 0);
  const gen = ms.reduce((s, a) => s + (el[a.month] ?? NaN), 0);
  console.log(`${y}  ${(tot / days).toFixed(2).padStart(11)}  ${((g2p / tot) * 100).toFixed(1).padStart(19)}  ${(gen / days).toFixed(2).padStart(27)}`);
}
