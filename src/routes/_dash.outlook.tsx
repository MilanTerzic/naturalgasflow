import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { ChartCard } from "@/components/dashboard/ChartCard";
import { DriversPanel } from "@/components/arbitrage/ForecastSections";
import { n2 } from "@/components/arbitrage/format";
import { useArbitrageData } from "@/components/arbitrage/useArbitrageData";
import {
  FundamentalsBoard,
  TechnicalChart,
  TechnicalReadout,
} from "@/components/outlook/OutlookSections";
import { hdd, storageGap } from "@/lib/gas/arb/drivers";
import { MATRIX_HUBS, type MatrixHub } from "@/lib/gas/arb/economics";
import { fundamentalRow, shiftDay, type Obs } from "@/lib/gas/outlook";
import { pageMetadata } from "@/lib/page-metadata";
import { cn } from "@/lib/utils";
import { useDashboardData } from "@/state/use-dashboard-data";

export const Route = createFileRoute("/_dash/outlook")({
  head: () => ({
    meta: pageMetadata(
      "Price outlook — Serbia Gas Dashboard",
      "Fundamentals (flows, demand and temperature, storage) and technical view of regional hub prices.",
    ),
  }),
  component: OutlookPage,
});

const mapObs = (m: Map<string, number> | undefined, days: string[], f = (v: number) => v): Obs[] =>
  days.map((date) => {
    const v = m?.get(date);
    return { date, value: v === undefined ? null : f(v) };
  });

function OutlookPage() {
  // Two full weeks of Serbian actuals plus a week of forecast, whatever the sidebar range is.
  const dash = useDashboardData({ pastDays: 21, futureDays: 10 });
  const arb = useArbitrageData({ excludeCrisis: true });
  const [hub, setHub] = useState<MatrixHub>("BGH");
  const t = dash.today;

  const rows = useMemo(() => {
    const last7: [string, string] = [shiftDay(t, -7), shiftDay(t, -1)];
    const prev7: [string, string] = [shiftDay(t, -14), shiftDay(t, -8)];
    const next7: [string, string] = [shiftDay(t, 1), shiftDay(t, 7)];
    const span = Array.from({ length: 22 }, (_, i) => shiftDay(t, i - 14));
    const b = dash.balance;
    const ahead = { recent: next7, previous: last7, recentLabel: "Next 7 d", previousLabel: "Last 7 d" };
    const behind = { recent: last7, previous: prev7, recentLabel: "Last 7 d", previousLabel: "Week before" };

    const gapObs = (country: "hu" | "bg"): Obs[] =>
      span.map((date) => {
        const m = arb.sources.storage?.[country];
        const g = m ? storageGap(m, date) : { gap: null, normal: false };
        return { date, value: g.normal ? g.gap : null };
      });

    return [
      fundamentalRow({
        id: "temp",
        label: "Belgrade temperature",
        unit: "°C",
        obs: b.map((r) => ({ date: r.date, value: r.temperature_c })),
        ...ahead,
        polarity: -1,
        threshold: 1,
        why: "Colder weather raises heating demand.",
      }),
      fundamentalRow({
        id: "demand",
        label: "Serbian demand (model)",
        unit: "mcm/d",
        obs: b.map((r) => ({ date: r.date, value: r.demand_mcm })),
        ...ahead,
        polarity: 1,
        threshold: 0.3,
        why: "Workbook regression on smoothed temperature; forecast days use the weather forecast.",
      }),
      fundamentalRow({
        id: "supply",
        label: "Supply available to Serbia",
        unit: "mcm/d",
        obs: b
          .filter((r) => !r.is_forecast && r.supply_available)
          .map((r) => ({ date: r.date, value: r.serbian_available_supply_mcm })),
        ...behind,
        polarity: null,
        threshold: 0,
        why: "ENTSOG allocations: imports via Kalotina, Kireevo (net of Horgoš) and Kiskundorozsma, after Bosnia, plus production.",
      }),
      fundamentalRow({
        id: "storage-balance",
        label: "Serbian storage balance (model)",
        unit: "mcm/d",
        obs: b
          .filter((r) => !r.is_forecast && r.balance_available)
          .map((r) => ({ date: r.date, value: r.storage_imbalance_raw_mcm })),
        ...behind,
        polarity: -1,
        threshold: 0.3,
        why: "Supply minus modelled demand; positive = room to inject (looser), negative = withdrawal (tighter).",
      }),
      fundamentalRow({
        id: "hdd-bud",
        label: "Heating degree days · Budapest",
        unit: "HDD",
        obs: mapObs(arb.sources.temps?.budapest, span, hdd),
        ...ahead,
        polarity: 1,
        threshold: 1,
        why: "Hungarian heating demand drives CEEGEX.",
      }),
      fundamentalRow({
        id: "hdd-sof",
        label: "Heating degree days · Sofia",
        unit: "HDD",
        obs: mapObs(arb.sources.temps?.sofia, span, hdd),
        ...ahead,
        polarity: 1,
        threshold: 1,
        why: "Bulgarian heating demand drives BGH.",
      }),
      fundamentalRow({
        id: "stor-hu",
        label: "Hungary storage vs normal",
        unit: "pp",
        obs: gapObs("hu"),
        ...behind,
        polarity: -1,
        threshold: 0.5,
        why: "AGSI fill versus the same day in up to five earlier years.",
      }),
      fundamentalRow({
        id: "stor-bg",
        label: "Bulgaria storage vs normal",
        unit: "pp",
        obs: gapObs("bg"),
        ...behind,
        polarity: -1,
        threshold: 0.5,
        why: "AGSI fill versus the same day in up to five earlier years.",
      }),
      fundamentalRow({
        id: "ttf",
        label: "TTF day-ahead",
        unit: "€/MWh",
        obs: arb.dayAhead.TTF.map((p) => ({ date: p.date, value: p.price })),
        ...behind,
        polarity: 1,
        threshold: 0.5,
        minDays: 3,
        why: "European benchmark; regional hubs price off it plus a basis.",
      }),
    ];
  }, [t, dash.balance, arb.sources, arb.dayAhead]);

  const forecastHubs = (["BGH", "CEEGEX"] as const).map((h) => ({ hub: h, bundle: arb.forecasts[h] }));
  const selectedBundle = hub === "BGH" || hub === "CEEGEX" ? arb.forecasts[hub] : undefined;

  return (
    <div className="space-y-4">
      <section className="rounded-lg border bg-card p-4">
        <h2 className="text-base font-semibold">Price outlook</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          What moved the fundamentals this week, the technical picture for each hub, and the model
          forecast. Forecast models, back-tests and the HU ↔ BG spread are on the{" "}
          <Link to="/arbitrage" className="underline">
            HU ↔ BG Arbitrage
          </Link>{" "}
          tab.
        </p>
      </section>

      {dash.isLoading && <p className="text-sm text-muted-foreground">Loading Serbian balance…</p>}
      <FundamentalsBoard rows={rows} />

      <section className="rounded-lg border bg-card p-3 shadow-sm sm:p-4">
        <h3 className="text-sm font-semibold">Model forecast · day-ahead price</h3>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {forecastHubs.map(({ hub: h, bundle }) => {
            const e = bundle?.result.ensemble ?? [];
            return (
              <div key={h} className="rounded-md border px-3 py-2 text-xs">
                <div className="font-medium">{h}</div>
                {bundle && e.length ? (
                  <div className="mt-1 space-y-0.5 tabular-nums">
                    <div>
                      D+1 {e[0].date}: <b>{n2(e[0].p50)}</b> €/MWh{" "}
                      <span className="text-muted-foreground">(80%: {n2(e[0].lo)}–{n2(e[0].hi)})</span>
                    </div>
                    {e[6] && (
                      <div>
                        D+7 {e[6].date}: <b>{n2(e[6].p50)}</b>{" "}
                        <span className="text-muted-foreground">({n2(e[6].lo)}–{n2(e[6].hi)})</span>
                      </div>
                    )}
                    <div className="text-muted-foreground">Built on {bundle.observations} days of prices.</div>
                  </div>
                ) : (
                  <div className="mt-1 text-muted-foreground">
                    No forecast yet: needs at least 10 days with both BGH and CEEGEX prices.
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">
          Ensemble of random walk, mean reversion, damped trend and a fundamentals regression (HDD
          Budapest/Sofia, storage vs normal, TTF), weighted by back-test accuracy.
        </p>
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">Technical view:</span>
        <div className="inline-flex overflow-hidden rounded-md border" role="group" aria-label="Hub">
          {MATRIX_HUBS.map((h) => (
            <button
              key={h}
              type="button"
              onClick={() => setHub(h)}
              aria-pressed={hub === h}
              className={cn(
                "h-8 px-3 text-xs",
                hub === h ? "bg-primary/10 font-semibold text-primary" : "text-muted-foreground hover:bg-accent",
              )}
            >
              {h}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <ChartCard
          title={`${hub} day-ahead · last 6 months`}
          description="Day-ahead price with 20- and 50-trading-day averages and Bollinger bands (20, ±2σ). Weekends and holidays without trading are skipped, not filled."
          height={320}
        >
          <TechnicalChart prices={arb.dayAhead[hub]} fromDate={shiftDay(t, -183)} />
        </ChartCard>
        <section className="rounded-lg border bg-card p-3 shadow-sm sm:p-4">
          <h3 className="mb-2 text-sm font-semibold">{hub} technical read</h3>
          <TechnicalReadout prices={arb.dayAhead[hub]} />
        </section>
      </div>

      {selectedBundle && (
        <section className="rounded-lg border bg-card p-3 shadow-sm sm:p-4">
          <h3 className="mb-2 text-sm font-semibold">{hub} · what the fundamentals model sees</h3>
          <DriversPanel bundle={selectedBundle} />
        </section>
      )}
    </div>
  );
}
