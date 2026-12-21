import { createFileRoute } from "@tanstack/react-router";
import { pageMetadata } from "@/lib/page-metadata";
import { AlertTriangle, CalendarDays, ChevronDown, Clock3, Database } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChartCard } from "@/components/dashboard/ChartCard";
import { CompositionChart } from "@/components/dashboard/CompositionChart";
import { GasToPowerCard } from "@/components/dashboard/GasToPowerCard";
import { MetHuNominationsTable } from "@/components/dashboard/MetHuNominationsTable";
import { BANATSKI_DVOR_CAPACITY_MCM, HuStoragePanel } from "@/components/dashboard/HuStorageChart";
import { bdStock } from "@/lib/gas/banatski-dvor";
import { BD_ASSUMED_FULL_ON } from "@/lib/gas/config";
import { HU_STORAGE_NOTE, useHuStorage } from "@/lib/gas/use-hu-storage";
import { listMetHuNominations } from "@/lib/met-hu-nominations.functions";
import { fetchRbpBookings } from "@/lib/data/rbp-bookings.functions";
import { KpiRow } from "@/components/dashboard/KpiRow";
import { MobileControlsSheet } from "@/components/dashboard/Sidebar";
import { StorageChart } from "@/components/dashboard/StorageChart";
import { TemperatureChart } from "@/components/dashboard/TemperatureChart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Skeleton } from "@/components/ui/skeleton";
import { fmtShortDateYear } from "@/lib/gas/format";
import { nextNominationDay } from "@/lib/gas/met-nominations";
import type { BalanceRow } from "@/lib/gas/types";
import { cn } from "@/lib/utils";
import { useDashboard } from "@/state/dashboard-context";
import { useDashboardData } from "@/state/use-dashboard-data";
import { useFlowUnit } from "@/state/use-flow-unit";

export const Route = createFileRoute("/_dash/balance")({
  head: () => ({
    meta: pageMetadata(
      "Serbian Gas Balance - Serbia Gas Dashboard",
      "Daily Serbian gas balance: supply composition, temperature and storage requirement.",
    ),
  }),
  component: BalancePage,
});

function BalancePage() {
  const { balance, today, warnings, isLoading, todayFallback, refreshedAt } = useDashboardData();
  const { mode } = useDashboard();
  const { rate } = useFlowUnit();
  const [selectedDate, setSelectedDate] = useState(today);

  useEffect(() => {
    if (balance.length === 0) return;
    const hasSelectedDate = balance.some((row) => row.date === selectedDate);
    if (hasSelectedDate) return;
    const fallbackDate = balance.some((row) => row.date === today)
      ? today
      : balance[balance.length - 1].date;
    setSelectedDate(fallbackDate);
  }, [balance, selectedDate, today]);

  const selected = getSelectedRow(balance, selectedDate, today);
  const minDate = balance[0]?.date ?? today;
  const maxDate = balance[balance.length - 1]?.date ?? today;
  const maxNominationDate = maxDate > nextNominationDay(today) ? maxDate : nextNominationDay(today);
  const nominationQuery = useQuery({
    queryKey: ["met-hu-nominations", minDate, maxNominationDate],
    queryFn: () => listMetHuNominations({ data: { from: minDate, to: maxNominationDate } }),
    enabled: mode === "live" && balance.length > 0,
    staleTime: 30 * 1000,
    refetchOnWindowFocus: false,
  });
  // RBP capacity booked at Kiskundorozsma 1 (HU→RS) per gas day. Used only as a provisional
  // "HU entry" for days ENTSOG has not published an allocation for yet (typically tomorrow).
  const rbpQuery = useQuery({
    queryKey: ["balance-rbp-kkd1", today],
    queryFn: () =>
      fetchRbpBookings({ data: { from: today, to: nextNominationDay(nextNominationDay(today)) } }),
    enabled: mode === "live",
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const rbpBooked: Record<string, number> = {};
  for (const point of rbpQuery.data?.points ?? []) {
    if (point.corridor !== "hu_rs_1") continue;
    for (const day of point.days)
      if (Object.keys(day.byProduct).length > 0 && day.total > 0) rbpBooked[day.date] = day.total;
  }
  const nominationError = nominationQuery.isError
    ? nominationQuery.error instanceof Error
      ? nominationQuery.error.message
      : "Could not load shared MET nominations"
    : null;
  const freshness = getFreshnessLabel({
    mode,
    todayFallback,
    refreshedAt,
    selectedDate: selected?.date,
    today,
  });

  return (
    <div className="space-y-4">
      <BalancePageHeader
        selectedDate={selected?.date ?? selectedDate}
        minDate={minDate}
        maxDate={maxDate}
        onSelectedDateChange={setSelectedDate}
        mode={mode}
        freshness={freshness}
        isLoading={isLoading}
      />

      {warnings.length > 0 && <WarningNotice warnings={warnings} />}

      {isLoading ? (
        <BalanceLoadingSkeleton />
      ) : (
        <>
          <KpiRow balance={balance} selectedDate={selected?.date ?? selectedDate} />
          <section className="grid gap-4">
            <ChartCard
              title="Serbian gas supply and demand"
              description={`Supply by route against required demand, ${rate}. Future dates show the demand forecast only.`}
              info="Stacked areas are ENTSOG allocations by entry point. Hungary entry is split into MET's own nominated volume (entered below) and everyone else; with no nomination saved, MET counts as 0. The Bulgaria area is shown after the Bosnia share is taken off. The gap up to modelled demand is split by rule: the whole deficit is read as Banatski Dvor withdrawal (max 5 mcm/d); anything beyond 5 is system gas (linepack / balancing). A surplus means no withdrawal. The line is modelled Serbian demand: solid for past days, dashed for the forecast."
              height={380}
            >
              <CompositionChart
                data={balance}
                today={today}
                nominations={mode === "live" ? (nominationQuery.data ?? []) : []}
              />
            </ChartCard>
            <MetHuNominationsTable
              balance={balance}
              today={today}
              nominations={mode === "live" ? (nominationQuery.data ?? []) : []}
              rbpBooked={mode === "live" ? rbpBooked : {}}
              loading={mode === "live" && nominationQuery.isFetching && !nominationQuery.data}
              loadError={nominationError}
              disabled={mode !== "live"}
            />
            <SrbijagasHuStorageCard today={today} />
            <div className="grid gap-4 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
              <ChartCard
                title="Belgrade temperature and demand driver"
                description="Observed and forecast daily temperature, °C"
                height={260}
              >
                <TemperatureChart data={balance} today={today} />
              </ChartCard>
              <ChartCard
                title="Daily gas balance"
                description={`Supply (incl. reported Banatski Dvor withdrawal) minus demand on days with published allocations, ${rate}. Future days stay blank.`}
                info="Green bars are a surplus that storage has to absorb (injection), red bars a deficit storage has to cover (withdrawal). The tooltip shows how much the storage limits allow and what would be left over. Days with missing supply or temperature have no bar."
                height={260}
              >
                <StorageChart data={balance} today={today} />
              </ChartCard>
            </div>
            {mode === "live" && <GasToPowerCard today={today} />}
          </section>
        </>
      )}
    </div>
  );
}

function BalancePageHeader({
  selectedDate,
  minDate,
  maxDate,
  onSelectedDateChange,
  mode,
  freshness,
  isLoading,
}: {
  selectedDate: string;
  minDate: string;
  maxDate: string;
  onSelectedDateChange: (date: string) => void;
  mode: "dummy" | "live";
  freshness: string;
  isLoading: boolean;
}) {
  return (
    <section className="rounded-lg border bg-card px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold tracking-tight text-foreground">
            Serbian Gas Balance
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Daily supply and demand with explicit source quality, storage response limits and
            residual balance gap.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 lg:justify-end">
          <DateSelector
            value={selectedDate}
            min={minDate}
            max={maxDate}
            onChange={onSelectedDateChange}
          />
          <Badge
            variant="outline"
            className={cn(
              "gap-1 border px-2 py-1 text-xs font-medium",
              mode === "live"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-slate-200 bg-slate-50 text-slate-700",
            )}
          >
            <Database className="h-3.5 w-3.5" />
            {mode === "live" ? "Live Data" : "Demo Data"}
          </Badge>
          <InfoPill
            icon={<Clock3 className="h-3.5 w-3.5" />}
            label={isLoading ? "Refreshing live data" : freshness}
          />
          <MobileControlsSheet className="lg:hidden" />
        </div>
      </div>
    </section>
  );
}

function DateSelector({
  value,
  min,
  max,
  onChange,
}: {
  value: string;
  min: string;
  max: string;
  onChange: (date: string) => void;
}) {
  return (
    <label
      className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      aria-label="Select dashboard date"
    >
      <CalendarDays className="h-3.5 w-3.5 shrink-0" />
      <input
        type="date"
        value={value}
        min={min}
        max={max}
        onChange={(event) => {
          if (event.target.value) onChange(event.target.value);
        }}
        className="w-[128px] cursor-pointer bg-transparent text-xs font-medium text-foreground outline-none [color-scheme:light] dark:[color-scheme:dark] [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-60"
      />
    </label>
  );
}

function InfoPill({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <div className="inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs font-medium text-muted-foreground">
      {icon}
      <span className="whitespace-nowrap">{label}</span>
    </div>
  );
}

function WarningNotice({ warnings }: { warnings: string[] }) {
  const [open, setOpen] = useState(false);
  const hasMultiple = warnings.length > 1;

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-amber-950"
    >
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">
            {hasMultiple ? `${warnings.length} data notices` : "Data notice"}
          </div>
          <p className="mt-0.5 text-xs leading-relaxed text-amber-900">{warnings[0]}</p>
        </div>
        {hasMultiple && (
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 shrink-0 px-2 text-amber-900 hover:bg-amber-100"
              aria-label={open ? "Hide warning details" : "Show warning details"}
            >
              Details
              <ChevronDown
                className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")}
              />
            </Button>
          </CollapsibleTrigger>
        )}
      </div>
      {hasMultiple && (
        <CollapsibleContent>
          <ul className="mt-2 space-y-1 border-t border-amber-200 pt-2 text-xs leading-relaxed text-amber-900">
            {warnings.slice(1).map((warning, index) => (
              <li key={`${warning}-${index}`}>{warning}</li>
            ))}
          </ul>
        </CollapsibleContent>
      )}
    </Collapsible>
  );
}

function BalanceLoadingSkeleton() {
  return (
    <div className="space-y-4" aria-label="Loading balance dashboard">
      <div className="grid gap-3 lg:grid-cols-[1fr_1fr_1.25fr]">
        <Skeleton className="h-[132px] rounded-lg" />
        <Skeleton className="h-[132px] rounded-lg" />
        <Skeleton className="h-[150px] rounded-lg" />
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, index) => (
          <Skeleton key={index} className="h-[112px] rounded-lg" />
        ))}
      </div>
      <Skeleton className="h-[430px] rounded-lg" />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <Skeleton className="h-[310px] rounded-lg" />
        <Skeleton className="h-[310px] rounded-lg" />
      </div>
    </div>
  );
}

function getSelectedRow(balance: BalanceRow[], selectedDate: string, today: string) {
  const selectedRow = balance.find((row) => row.date === selectedDate);
  if (selectedRow) return selectedRow;
  const todayRow = balance.find((row) => row.date === today);
  return todayRow ?? balance[balance.length - 1];
}

function getFreshnessLabel({
  mode,
  todayFallback,
  refreshedAt,
  selectedDate,
  today,
}: {
  mode: "dummy" | "live";
  todayFallback: boolean;
  refreshedAt: string;
  selectedDate?: string;
  today: string;
}) {
  if (mode === "dummy") return "Demo dataset";
  if (selectedDate && selectedDate > today) return "Forecast date";
  if (selectedDate === today && todayFallback) return "Latest allocations carried forward";
  if (refreshedAt) return `Data through ${fmtShortDateYear(refreshedAt)}`;
  if (selectedDate) return `Selected ${fmtShortDateYear(selectedDate)}`;
  return "Awaiting live data";
}

const loadSessionNominations = (from: string, to: string) =>
  listMetHuNominations({ data: { from, to } });

/** Whole days from the Banatski Dvor full-on day to today (at least 1). */
const daysSinceBdFull = (today: string) =>
  Math.max(
    1,
    Math.round(
      (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${BD_ASSUMED_FULL_ON}T00:00:00Z`)) /
        86_400_000,
    ),
  );

function SrbijagasHuStorageCard({ today }: { today: string }) {
  const { rows, isLoading, error } = useHuStorage(today, loadSessionNominations, "session");
  // Banatski Dvor stock counts every day since it was assumed full, whatever the sidebar's
  // "Past days" range: same model and settings, its own (cached) longer window.
  const { balance: bdBalance } = useDashboardData({
    pastDays: daysSinceBdFull(today),
    futureDays: 0,
  });
  const bd = useMemo(() => bdStock(bdBalance, BANATSKI_DVOR_CAPACITY_MCM), [bdBalance]);
  return (
    <section className="rounded-lg border bg-card p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold tracking-tight text-foreground">
          Srbijagas storage balance in Hungary
        </h3>
        {error && <Badge variant="destructive">{error}</Badge>}
      </div>
      <p className="mb-3 max-w-3xl text-xs leading-relaxed text-muted-foreground">
        End-of-gas-day stock, mcm. {HU_STORAGE_NOTE}
      </p>
      {isLoading ? (
        <Skeleton className="h-[300px] w-full" />
      ) : (
        <HuStoragePanel rows={rows} height={300} bd={bd} />
      )}
    </section>
  );
}
