// Demand model + balance builder.
import {
  biasFromResiduals,
  cleanResiduals,
  fadedBias,
  forecastPowerBurn,
  hddHeatingMcm,
  hddNonPowerDemand,
} from "./demand-adjust";
import {
  bdKnownWithdrawal,
  BD_WITHDRAWAL_THRESHOLD_MCM,
  BIH_HDD_MODEL,
  BIH_SHARE,
  CURVE_DISTORTION_DEFAULT,
  CURVE_SHIFT_DEFAULT,
  DEMAND_HDD_MODEL,
  DOMESTIC_PRODUCTION_MCM,
  LINEAR_COEFFS,
  MAX_SERBIAN_DAILY_MCM,
  MAX_STORAGE_INJECTION,
  MAX_STORAGE_WITHDRAWAL,
  POLY_COEFFS,
  type DemandModel,
} from "./config";
import type { BalanceRow, FlowPointName, FlowRow, FlowSourceType, TempRow } from "./types";

export function polyval(coeffs: readonly number[], x: number): number {
  let acc = 0;
  for (const c of coeffs) acc = acc * x + c;
  return acc;
}

/**
 * Serbian demand (excluding Bosnia), mcm/d, from the 2-day mean Belgrade temperature.
 * - "hdd" (default): heating-degree-day model fitted on Eurostat monthly consumption
 *   (DEMAND_HDD_MODEL; see scripts/demand/calibrate.mjs).
 * - "hdd_power": the same curve with its average power burn replaced by `powerBurnMcm`
 *   (demand-adjust.ts); falls back to the plain curve when no burn is given.
 * - "cubic": the previous dashboard curve (or its linear fallback), meant to run with a
 *   +1 mcm/d curve shift.
 * Distortion scales and shift adds to either model. No temperature gives null, never 0.
 */
export function forecastDemand(
  avgTempC: number | null,
  opts: {
    model?: DemandModel;
    usePolynomial?: boolean;
    curveShift?: number;
    curveDistortion?: number;
    /** Gas-to-power burn for the "hdd_power" model, mcm/d. */
    powerBurnMcm?: number;
  } = {},
): number | null {
  if (avgTempC == null || Number.isNaN(avgTempC)) return null;
  const model = opts.model ?? "hdd";
  const usePoly = opts.usePolynomial ?? true;
  const shift = opts.curveShift ?? CURVE_SHIFT_DEFAULT;
  const distortion =
    !opts.curveDistortion || opts.curveDistortion === 0
      ? CURVE_DISTORTION_DEFAULT
      : opts.curveDistortion;
  const raw =
    model === "hdd"
      ? hddDemand(avgTempC)
      : model === "hdd_power"
        ? opts.powerBurnMcm == null
          ? hddDemand(avgTempC)
          : hddNonPowerDemand(avgTempC) + opts.powerBurnMcm
        : polyval(usePoly ? POLY_COEFFS : LINEAR_COEFFS, avgTempC);
  return raw * distortion + shift;
}

/** The fitted heating-degree-day curve, mcm/d. */
export function hddDemand(avgTempC: number): number {
  return DEMAND_HDD_MODEL.baseMcm + hddHeatingMcm(avgTempC);
}

const isoDay = (d: Date) => {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${dd}`;
};

export function dateRangeIso(start: Date, end: Date): string[] {
  const out: string[] = [];
  const cur = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()));
  const endMs = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
  while (cur.getTime() <= endMs) {
    out.push(isoDay(cur));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
}

export function todayIso(): string {
  const d = new Date();
  return isoDay(new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())));
}

const clipLow = (v: number, lo: number) => (v < lo ? lo : v);

export interface BuildBalanceArgs {
  dates: string[];
  todayIso: string;
  flows: FlowRow[];
  temps: TempRow[];
  demandModel?: DemandModel;
  usePolynomial?: boolean;
  curveShift?: number;
  curveDistortion?: number;
  bihShare?: number;
  /** Bosnia from Belgrade temperature (default) instead of a share of Bulgarian imports. */
  bihFromTemperature?: boolean;
  domesticProduction?: number;
  maxStorageInjection?: number;
  maxStorageWithdrawal?: number;
  /** Deficit above which Banatski Dvor is assumed to withdraw, mcm/d (below: system gas). */
  bdWithdrawalThreshold?: number;
  /** Reported Banatski Dvor rate per gas day (null = infer by the rule); default BD_KNOWN_WITHDRAWAL. */
  knownBdWithdrawal?: (date: string) => number | null;
  /** "hdd_power" only: ENTSO-E gas burn per past day, mcm/d (today and later use the forecast). */
  powerBurnByDate?: Record<string, number | null | undefined>;
  /**
   * "hdd_power" only: gas burn for today and tomorrow (estimate and forecast), mcm/d. Later
   * days hold the last of them; without them the recent ENTSO-E mean is used.
   */
  powerBurnAhead?: Record<string, number | null | undefined>;
  /** "hdd_power" only: bias from recent clean days, mcm/d, faded over the forecast days. */
  biasMcm?: number;
}

type ResolvedPoint = {
  value: number;
  available: boolean;
  sourceType: FlowSourceType;
  estimatedFrom?: string;
  provisionalSource?: ProvisionalSource;
};

const FLOW_POINTS: FlowPointName[] = [
  "kiskundorozsma_hu",
  "kireevo",
  "kiskundorozsma_2",
  "kalotina",
];

function pointPublished(row: FlowRow | undefined, key: FlowPointName) {
  if (!row) return false;
  // Legacy/static datasets predate point-level provenance and are treated as complete.
  return !row.published_points || row.published_points.includes(key);
}

type ProvisionalSource = "renomination" | "rbp_booked" | "nomination";
const isProvisional = (s: string | undefined): s is ProvisionalSource =>
  s === "renomination" || s === "rbp_booked" || s === "nomination";

function pointOperationalSource(row: FlowRow | undefined, key: FlowPointName) {
  if (!row) return undefined;
  const explicit = row.point_source?.[key];
  if (explicit) return explicit;
  return pointPublished(row, key) ? "physical_flow" : undefined;
}

function sourcePriority(sources: FlowSourceType[]): FlowSourceType {
  if (sources.includes("none")) return "none";
  if (sources.includes("future_fallback")) return "future_fallback";
  if (sources.includes("historical_fallback")) return "historical_fallback";
  if (sources.includes("provisional")) return "provisional";
  return "actual";
}

/** Bosnia consumption from Belgrade daily mean temperature, mcm/d (BIH_HDD_MODEL). */
export function bihFromTemp(tempC: number): number {
  const m = BIH_HDD_MODEL;
  return m.baseMcm + m.perHddMcm * Math.max(m.baseTempC - tempC, 0);
}

export function buildBalance(args: BuildBalanceArgs): BalanceRow[] {
  const {
    dates,
    todayIso,
    flows,
    temps,
    demandModel = "hdd",
    usePolynomial = true,
    curveShift = 0,
    curveDistortion = 1,
    bihShare = BIH_SHARE,
    bihFromTemperature = true,
    domesticProduction = DOMESTIC_PRODUCTION_MCM,
    maxStorageInjection = MAX_STORAGE_INJECTION,
    maxStorageWithdrawal = MAX_STORAGE_WITHDRAWAL,
    bdWithdrawalThreshold = BD_WITHDRAWAL_THRESHOLD_MCM,
    knownBdWithdrawal = bdKnownWithdrawal,
    powerBurnByDate,
    powerBurnAhead,
    biasMcm = 0,
  } = args;
  const aheadDates = Object.keys(powerBurnAhead ?? {})
    .filter((k) => k >= todayIso && Number.isFinite(powerBurnAhead?.[k]))
    .sort();
  const aheadBurn = (date: string): number | undefined => {
    const v = powerBurnAhead?.[date];
    if (v != null && Number.isFinite(v)) return v;
    const before = aheadDates.filter((k) => k < date);
    return before.length ? (powerBurnAhead?.[before[before.length - 1]] as number) : undefined;
  };
  const powerBurnForecast =
    demandModel === "hdd_power" && powerBurnByDate
      ? forecastPowerBurn(powerBurnByDate, todayIso).burnMcm
      : undefined;

  const tempByDate = new Map<string, number | null>();
  for (const r of temps) tempByDate.set(r.date, r.temperature_c);

  const flowByDate = new Map<string, FlowRow>();
  for (const r of flows) flowByDate.set(r.date, r);

  const tempSeries: (number | null)[] = dates.map((d) => {
    const v = tempByDate.get(d);
    return v == null ? null : v;
  });
  const avgTemp: (number | null)[] = tempSeries.map((_, i) => {
    const a = tempSeries[i];
    const b = i > 0 ? tempSeries[i - 1] : null;
    const vals = [a, b].filter((v): v is number => v != null);
    if (vals.length === 0) return null;
    return vals.reduce((s, v) => s + v, 0) / vals.length;
  });

  const resolvePoint = (index: number, key: FlowPointName): ResolvedPoint => {
    const date = dates[index];

    // Allocation / Physical Flow observations are actuals, not future supply forecasts.
    if (date > todayIso) {
      return { value: 0, available: false, sourceType: "none" };
    }

    const direct = flowByDate.get(date);
    const directSource = pointOperationalSource(direct, key);
    if (
      directSource === "physical_flow" ||
      directSource === "allocation" ||
      (date === todayIso && isProvisional(directSource))
    ) {
      return {
        value: clipLow(direct?.[key] ?? 0, 0),
        available: true,
        sourceType:
          directSource === "physical_flow" || directSource === "allocation"
            ? "actual"
            : "provisional",
        provisionalSource: isProvisional(directSource) ? directSource : undefined,
      };
    }

    // Fill a missing historical point from the most recent published observation.
    for (let back = index - 1; back >= 0; back -= 1) {
      const srcDate = dates[back];
      const row = flowByDate.get(srcDate);
      if (!pointPublished(row, key)) continue;
      return {
        value: clipLow(row?.[key] ?? 0, 0),
        available: true,
        sourceType: "historical_fallback",
        estimatedFrom: srcDate,
      };
    }

    // For old gaps only, use the nearest later observation that is still not in the future.
    for (let fwd = index + 1; fwd < dates.length && dates[fwd] <= todayIso; fwd += 1) {
      const srcDate = dates[fwd];
      const row = flowByDate.get(srcDate);
      if (!pointPublished(row, key)) continue;
      return {
        value: clipLow(row?.[key] ?? 0, 0),
        available: true,
        sourceType: "future_fallback",
        estimatedFrom: srcDate,
      };
    }

    return { value: 0, available: false, sourceType: "none" };
  };

  return dates.map((date, i): BalanceRow => {
    const ts = Date.parse(`${date}T00:00:00Z`);
    const is_forecast = date > todayIso;
    const temp = tempSeries[i];
    const avg = avgTemp[i];

    const pastBurn = date < todayIso ? powerBurnByDate?.[date] : aheadBurn(date);
    const demandBase = forecastDemand(avg, {
      model: demandModel,
      usePolynomial,
      curveShift,
      curveDistortion,
      powerBurnMcm: demandModel === "hdd_power" ? (pastBurn ?? powerBurnForecast) : undefined,
    });
    const demandRaw =
      demandBase == null || demandModel !== "hdd_power" || date < todayIso
        ? demandBase
        : demandBase +
          fadedBias(biasMcm, Math.round((ts - Date.parse(`${todayIso}T00:00:00Z`)) / 86_400_000));
    const demand =
      demandRaw == null ? null : Math.min(MAX_SERBIAN_DAILY_MCM, clipLow(demandRaw, 0));

    const resolved = Object.fromEntries(
      FLOW_POINTS.map((key) => [key, resolvePoint(i, key)]),
    ) as Record<FlowPointName, ResolvedPoint>;

    const sourceType = sourcePriority(FLOW_POINTS.map((key) => resolved[key].sourceType));
    const supplyAvailable = !is_forecast && FLOW_POINTS.every((key) => resolved[key].available);

    const estimatedDates = Array.from(
      new Set(
        FLOW_POINTS.map((key) => resolved[key].estimatedFrom).filter(
          (value): value is string => !!value,
        ),
      ),
    ).sort();

    const provisionalSources = Array.from(
      new Set(
        FLOW_POINTS.map((key) => resolved[key].provisionalSource).filter(
          (value): value is ProvisionalSource => !!value,
        ),
      ),
    );

    const kkdHu = resolved.kiskundorozsma_hu.value;
    const kire = resolved.kireevo.value;
    const kkd2 = resolved.kiskundorozsma_2.value;
    const kal = resolved.kalotina.value;

    const imports_from_bulgaria_mcm = clipLow(kire - kkd2, 0);
    const bosnia_consumption_mcm =
      bihFromTemperature && temp != null
        ? bihFromTemp(temp)
        : clipLow(imports_from_bulgaria_mcm * bihShare, 0);
    const imports_from_bulgaria_available_mcm = clipLow(
      imports_from_bulgaria_mcm - bosnia_consumption_mcm,
      0,
    );

    const serbian_available_supply_mcm =
      imports_from_bulgaria_mcm + kal + kkdHu + domesticProduction - bosnia_consumption_mcm;

    // The storage balance needs both sides. Without a demand estimate it is not computable,
    // exactly like a day with missing supply (otherwise all supply would read as injection).
    const balanceComputable = supplyAvailable && demand != null;
    const storage_imbalance_raw_mcm = balanceComputable
      ? serbian_available_supply_mcm - (demand as number)
      : 0;
    // Surplus: injection up to its cap. Deficit up to the threshold: system gas (linepack /
    // balancing), no storage action. Larger deficit: Banatski Dvor withdrawal up to its cap;
    // anything beyond the cap is system gas too.
    // A reported Banatski Dvor rate replaces the rule (forecast days included: it is assumed
    // flat until further notice); the rest of the gap is system gas or a residual surplus.
    const knownBd = knownBdWithdrawal(date);
    const deficit = Math.max(-storage_imbalance_raw_mcm, 0);
    const storage_imbalance_mcm =
      knownBd !== null
        ? -knownBd
        : !balanceComputable
          ? 0
          : storage_imbalance_raw_mcm >= 0
            ? Math.min(storage_imbalance_raw_mcm, maxStorageInjection)
            : deficit <= bdWithdrawalThreshold
              ? 0
              : -Math.min(deficit, maxStorageWithdrawal);
    const residual_gap_mcm = balanceComputable
      ? storage_imbalance_raw_mcm - storage_imbalance_mcm
      : 0;
    const system_gas_mcm = Math.max(-residual_gap_mcm, 0);
    const storage_injection_mcm = Math.max(storage_imbalance_mcm, 0);
    const storage_withdrawal_mcm = Math.max(-storage_imbalance_mcm, 0);

    return {
      date,
      ts,
      is_forecast,
      is_estimated: supplyAvailable && sourceType !== "actual",
      estimated_from: estimatedDates.length ? estimatedDates.join(", ") : undefined,
      source_type: is_forecast ? "none" : sourceType,
      provisional_sources: provisionalSources.length ? provisionalSources : undefined,
      temperature_c: temp,
      avg_temperature_c: avg,
      temperature_actual_c: is_forecast ? null : temp,
      temperature_forecast_c: is_forecast || date === todayIso ? temp : null,
      demand_mcm: demand,
      required_actual_mcm: is_forecast ? null : demand,
      required_forecast_mcm: is_forecast || date === todayIso ? demand : null,
      kalotina_entry_mcm: kal,
      kiskundorozsma_entry_mcm: kkdHu,
      imports_from_bulgaria_mcm,
      imports_from_bulgaria_available_mcm,
      bosnia_consumption_mcm,
      domestic_production_mcm: domesticProduction,
      serbian_available_supply_mcm,
      supply_available: supplyAvailable,
      demand_available: demand != null,
      balance_available: balanceComputable,
      storage_imbalance_raw_mcm,
      storage_imbalance_mcm,
      residual_gap_mcm,
      storage_injection_mcm,
      storage_withdrawal_mcm,
      storage_withdrawal_reported: knownBd !== null || undefined,
      system_gas_mcm,
    };
  });
}

/**
 * The balance as the dashboard and newsletter show it. For "hdd_power" a second pass adds the
 * bias measured on the first pass (recent clean-day supply against this model's own demand).
 */
export function buildModelBalance(args: BuildBalanceArgs): BalanceRow[] {
  const first = buildBalance(args);
  if (args.demandModel !== "hdd_power") return first;
  const { biasMcm } = biasFromResiduals(cleanResiduals(first), args.todayIso);
  return biasMcm === 0 ? first : buildBalance({ ...args, biasMcm });
}
