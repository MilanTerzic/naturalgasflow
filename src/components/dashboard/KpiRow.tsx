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
import { fmtTemp } from "@/lib/gas/format";
import { useFlowUnit } from "@/state/use-flow-unit";
import { useDashboard } from "@/state/dashboard-context";
import { BIH_HDD_MODEL } from "@/lib/gas/config";
import type { BalanceRow } from "@/lib/gas/types";
import { reportedBdMcm } from "@/lib/gas/banatski-dvor";

export function KpiRow({ balance, selectedDate }: { balance: BalanceRow[]; selectedDate: string }) {
  const u = useFlowUnit();
  const { bihFromTemperature, bihShare } = useDashboard();
  const fmtDelta = (a: number) => u.fmt(a);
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
    ? cur.provisional_sources
        .map((s) =>
          s === "rbp_booked" ? "RBP day-ahead booking (renomination unavailable)" : `ENTSOG ${s}`,
        )
        .join(" / ")
    : "ENTSOG nominations";
  const estimatedHint = !cur.is_estimated
    ? undefined
    : cur.estimated_from
      ? `Estimated using published allocation observations from ${cur.estimated_from}`
      : `Estimated from ${provisionalText}; allocation not yet published`;
  // Storage balance needs supply and a demand estimate (temperature); older rows lack the flag.
  const supplyAvailable = cur.balance_available ?? cur.supply_available;
  // A reported Banatski Dvor withdrawal is known supply: counted in supply and balance.
  const bdIn = reportedBdMcm(cur);
  const supplyTotal = cur.serbian_available_supply_mcm + bdIn;
  const rawBalance = cur.storage_imbalance_raw_mcm + bdIn;
  const supplyDelta =
    prev && (prev.balance_available ?? prev.supply_available)
      ? supplyTotal - (prev.serbian_available_supply_mcm + reportedBdMcm(prev))
      : null;
  const balanceTone = !supplyAvailable ? "warning" : rawBalance >= 0 ? "positive" : "negative";
  const balanceStatus = !supplyAvailable ? "Unavailable" : rawBalance >= 0 ? "Surplus" : "Deficit";
  const storageActionHint =
    bdIn > 0
      ? `Incl. Banatski Dvor ${u.fmt(bdIn)} ${u.rate} (reported, flat) · pipeline only ${u.fmt(cur.storage_imbalance_raw_mcm)} ${u.rate}`
      : cur.storage_imbalance_mcm >= 0
        ? `Storage action: inject up to ${u.fmt(cur.storage_imbalance_mcm)} ${u.rate}`
        : `Banatski Dvor withdrawal ${u.fmt(-cur.storage_imbalance_mcm)} ${u.rate} (${cur.storage_withdrawal_reported ? "reported, flat" : "inferred"})`;
  const residualHint =
    Math.abs(cur.residual_gap_mcm) < 0.005
      ? "No residual gap after storage"
      : cur.residual_gap_mcm > 0
        ? `Residual surplus ${u.fmt(cur.residual_gap_mcm)} ${u.rate}`
        : `System gas ${u.fmt(-cur.residual_gap_mcm)} ${u.rate} (linepack / balancing)`;
  const balanceHint = supplyAvailable
    ? bdIn > 0
      ? storageActionHint
      : `${storageActionHint} · ${residualHint}`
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
          info="Serbian demand (excluding Bosnia) from Belgrade temperature, averaged over the day and the day before. By default a heating-degree-day model fitted on Eurostat monthly consumption 2019–2026; the previous curve can be chosen under Demand scenario. Past days use observed temperature, future days the forecast."
          value={u.fmt(cur.demand_mcm)}
          unit={u.rate}
          hint="Required Serbian demand"
          formatDelta={fmtDelta}
          delta={delta("demand_mcm")}
          variant="primary"
          icon={<Flame />}
        />
        <KpiCard
          label="Available supply"
          info="ENTSOG allocations: Kalotina + Kireevo (net of the Horgoš transit to Hungary) + Kiskundorozsma, minus Bosnia's consumption (modelled), plus domestic production, plus Banatski Dvor withdrawal where it is reported (not inferred). Shown only when every point has published data."
          value={supplyAvailable ? u.fmt(supplyTotal) : "-"}
          unit={u.rate}
          hint={
            supplyAvailable
              ? [
                  bdIn > 0 ? `Incl. Banatski Dvor ${u.fmt(bdIn)} ${u.rate} (reported)` : null,
                  estimatedHint ?? (bdIn > 0 ? null : "Total supply available to Serbia"),
                ]
                  .filter(Boolean)
                  .join(" · ")
              : "Incomplete allocation inputs — supply not calculated"
          }
          formatDelta={fmtDelta}
          delta={supplyAvailable ? supplyDelta : null}
          variant="primary"
          icon={<Gauge />}
          estimated={cur.is_estimated}
        />
        <KpiCard
          label="System balance"
          info="Available supply (including a reported Banatski Dvor withdrawal) minus forecast demand. A surplus is gas that has to go into storage; a deficit has to come out. Not calculated when supply or temperature is missing."
          value={supplyAvailable ? u.fmt(rawBalance) : "-"}
          unit={u.rate}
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
          hint={`2-day average ${fmtTemp(cur.avg_temperature_c)}`}
          icon={<Thermometer />}
        />
        <KpiCard
          label="Import from Hungary"
          value={supplyAvailable ? u.fmt(cur.kiskundorozsma_entry_mcm) : "-"}
          unit={u.rate}
          hint={estimatedHint ?? "Kiskundorozsma entry"}
          formatDelta={fmtDelta}
          delta={supplyAvailable ? delta("kiskundorozsma_entry_mcm") : null}
          icon={<ArrowDownToLine />}
          estimated={cur.is_estimated}
        />
        <KpiCard
          label="Net import from Bulgaria"
          value={supplyAvailable ? u.fmt(cur.imports_from_bulgaria_mcm) : "-"}
          unit={u.rate}
          hint={estimatedHint ?? "Kireevo less KKD-2 transit"}
          formatDelta={fmtDelta}
          delta={supplyAvailable ? delta("imports_from_bulgaria_mcm") : null}
          icon={<ArrowDownToLine />}
          estimated={cur.is_estimated}
        />
        <KpiCard
          label="Kalotina entry"
          value={supplyAvailable ? u.fmt(cur.kalotina_entry_mcm) : "-"}
          unit={u.rate}
          hint={estimatedHint ?? "Bulgaria to Serbia direct"}
          formatDelta={fmtDelta}
          delta={supplyAvailable ? delta("kalotina_entry_mcm") : null}
          icon={<ArrowDownToLine />}
          estimated={cur.is_estimated}
        />
        <KpiCard
          label="Domestic production"
          value={u.fmt(cur.domestic_production_mcm)}
          unit={u.rate}
          hint="Domestic constant"
          icon={<Factory />}
        />
        <KpiCard
          label="Bosnia export"
          info={
            bihFromTemperature
              ? `Bosnia is supplied through Serbia (Zvornik) and is deducted from supply. Not measured: modelled from Belgrade daily mean temperature T as ${BIH_HDD_MODEL.baseMcm} + ${BIH_HDD_MODEL.perHddMcm} × max(${BIH_HDD_MODEL.baseTempC} − T, 0) mcm/d, fitted on ${BIH_HDD_MODEL.calibratedOn}. Switch to a share of the Bulgarian import in the sidebar.`
              : `Bosnia is supplied through Serbia (Zvornik) and is deducted from supply. Not measured: modelled as ${(bihShare * 100).toFixed(1)}% of the net Bulgarian import (set in the sidebar).`
          }
          value={supplyAvailable ? u.fmt(cur.bosnia_consumption_mcm) : "-"}
          unit={u.rate}
          hint={
            estimatedHint ??
            (bihFromTemperature
              ? `From Belgrade temperature ${fmtTemp(cur.temperature_c)}`
              : `${(bihShare * 100).toFixed(1)}% of Bulgaria import`)
          }
          icon={<ArrowDownToLine />}
          estimated={cur.is_estimated}
        />
      </div>
    </section>
  );
}
