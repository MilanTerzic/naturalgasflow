import {
  ArrowDownToLine,
  Factory,
  Flame,
  Gauge,
  Thermometer,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { KpiCard } from "./KpiCard";
import { fmtMcm, fmtTemp } from "@/lib/gas/format";
import type { BalanceRow } from "@/lib/gas/types";

export function KpiRow({ balance, selectedDate }: { balance: BalanceRow[]; selectedDate: string }) {
  const idx = (() => {
    let i = balance.findIndex((row) => row.date === selectedDate);
    if (i === -1) i = balance.length - 1;
    return i;
  })();
  const cur = balance[idx];
  const prev = balance[idx - 1];
  if (!cur) return null;

  const delta = (k: keyof BalanceRow) => {
    if (!prev) return null;
    const a = cur[k];
    const b = prev[k];
    if (typeof a !== "number" || typeof b !== "number") return null;
    return a - b;
  };

  const provisionalText = cur.provisional_sources?.length
    ? cur.provisional_sources.join(" / ")
    : "nominations";
  const estimatedHint = !cur.is_estimated
    ? undefined
    : cur.estimated_from
      ? `Estimated using published allocation observations from ${cur.estimated_from}`
      : `Estimated from ENTSOG ${provisionalText}; allocation not yet published`;
  // Storage balance needs supply and a demand estimate (temperature); older rows lack the flag.
  const supplyAvailable = cur.balance_available ?? cur.supply_available;
  const rawBalance = cur.storage_imbalance_raw_mcm;
  const balanceTone = !supplyAvailable ? "warning" : rawBalance >= 0 ? "positive" : "negative";
  const balanceStatus = !supplyAvailable ? "Unavailable" : rawBalance >= 0 ? "Surplus" : "Deficit";
  const storageActionHint =
    cur.storage_imbalance_mcm >= 0
      ? `Storage action: inject up to ${fmtMcm(cur.storage_imbalance_mcm)} mcm/day`
      : `Storage action: withdraw up to ${fmtMcm(-cur.storage_imbalance_mcm)} mcm/day`;
  const residualHint =
    Math.abs(cur.residual_gap_mcm) < 0.005
      ? "No residual gap after storage"
      : cur.residual_gap_mcm > 0
        ? `Residual surplus ${fmtMcm(cur.residual_gap_mcm)} mcm/day`
        : `Residual deficit ${fmtMcm(-cur.residual_gap_mcm)} mcm/day`;
  const balanceHint = supplyAvailable
    ? `${storageActionHint} · ${residualHint}`
    : "Allocation inputs are incomplete; no system balance is calculated.";

  return (
    <section aria-label={`${cur.date} at a glance`} className="space-y-3">
      {cur.is_estimated && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <span className="font-medium">Estimated allocation inputs.</span>{" "}
          {cur.estimated_from ? (
            <>
              One or more ENTSOG points for {cur.date} were unavailable, so published observations
              from {cur.estimated_from} are used and clearly marked.
            </>
          ) : (
            <>
              ENTSOG has not published allocations for {cur.date} yet, so {provisionalText} values
              are used and clearly marked.
            </>
          )}
        </div>
      )}

      <div className="grid gap-3 lg:grid-cols-[1fr_1fr_1.25fr]">
        <KpiCard
          label="Forecast demand"
          value={fmtMcm(cur.demand_mcm)}
          unit="mcm/day"
          hint="Required Serbian demand"
          delta={delta("demand_mcm")}
          variant="primary"
          icon={<Flame />}
        />
        <KpiCard
          label="Available supply"
          value={supplyAvailable ? fmtMcm(cur.serbian_available_supply_mcm) : "-"}
          unit="mcm/day"
          hint={
            supplyAvailable
              ? (estimatedHint ?? "Total supply available to Serbia")
              : "Incomplete allocation inputs — supply not calculated"
          }
          delta={supplyAvailable ? delta("serbian_available_supply_mcm") : null}
          variant="primary"
          icon={<Gauge />}
          estimated={cur.is_estimated}
        />
        <KpiCard
          label="System balance"
          value={supplyAvailable ? fmtMcm(rawBalance) : "-"}
          unit="mcm/day"
          hint={
            cur.is_estimated && estimatedHint && supplyAvailable
              ? `${balanceHint} · ${estimatedHint}`
              : balanceHint
          }
          tone={balanceTone}
          variant="balance"
          status={balanceStatus}
          emphasis="strong"
          icon={!supplyAvailable || rawBalance >= 0 ? <TrendingUp /> : <TrendingDown />}
          estimated={cur.is_estimated}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <KpiCard
          label="Belgrade temperature"
          value={fmtTemp(cur.temperature_c)}
          hint={`Smoothed (model input) ${fmtTemp(cur.avg_temperature_c)}`}
          icon={<Thermometer />}
        />
        <KpiCard
          label="Import from Hungary"
          value={supplyAvailable ? fmtMcm(cur.kiskundorozsma_entry_mcm) : "-"}
          unit="mcm/day"
          hint={estimatedHint ?? "Kiskundorozsma entry"}
          delta={supplyAvailable ? delta("kiskundorozsma_entry_mcm") : null}
          icon={<ArrowDownToLine />}
          estimated={cur.is_estimated}
        />
        <KpiCard
          label="Net import from Bulgaria"
          value={supplyAvailable ? fmtMcm(cur.imports_from_bulgaria_mcm) : "-"}
          unit="mcm/day"
          hint={estimatedHint ?? "Kireevo less KKD-2 transit"}
          delta={supplyAvailable ? delta("imports_from_bulgaria_mcm") : null}
          icon={<ArrowDownToLine />}
          estimated={cur.is_estimated}
        />
        <KpiCard
          label="Kalotina entry"
          value={supplyAvailable ? fmtMcm(cur.kalotina_entry_mcm) : "-"}
          unit="mcm/day"
          hint={estimatedHint ?? "Bulgaria to Serbia direct"}
          delta={supplyAvailable ? delta("kalotina_entry_mcm") : null}
          icon={<ArrowDownToLine />}
          estimated={cur.is_estimated}
        />
        <KpiCard
          label="Domestic production"
          value={fmtMcm(cur.domestic_production_mcm)}
          unit="mcm/day"
          hint="Domestic constant"
          icon={<Factory />}
        />
        <KpiCard
          label="Bosnia export"
          value={supplyAvailable ? fmtMcm(cur.bosnia_consumption_mcm) : "-"}
          unit="mcm/day"
          hint={estimatedHint ?? "Share of Bulgaria import"}
          icon={<ArrowDownToLine />}
          estimated={cur.is_estimated}
        />
      </div>
    </section>
  );
}
