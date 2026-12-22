import { createFileRoute } from "@tanstack/react-router";
import { pageMetadata } from "@/lib/page-metadata";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  BalkanFlowMap,
  type CountryBadge,
  type MapLayers,
} from "@/components/region/BalkanFlowMap";
import {
  BANATSKI_DVOR_CAPACITY_MCM,
} from "@/components/dashboard/HuStorageChart";
import { useHuStorage } from "@/lib/gas/use-hu-storage";
import { fetchTariffFx } from "@/lib/data/fx.functions";
import { fetchAgsiStorage } from "@/lib/data/agsi.functions";
import { fetchEntsogAllocations, fetchEntsogFlows } from "@/lib/data/entsog.functions";
import { fetchEntsoeGasGeneration } from "@/lib/data/historical.functions";
import {
  gasToPowerAhead,
  gasToPowerRows,
  powerBurnInputs,
} from "@/lib/gas/gas-to-power";
import {
  BD_ASSUMED_FULL_ON,
  bdKnownWithdrawal,
} from "@/lib/gas/config";
import { bdStock } from "@/lib/gas/banatski-dvor";
import {
  fetchEntsogNetPositions,
  fetchEntsogRegionalFlows,
} from "@/lib/data/entsog-regional.functions";
import { fetchGasPrices, type HubPrices } from "@/lib/data/gas-prices.functions";
import { fetchRbpBookings, fetchRbpMonthlyBookings } from "@/lib/data/rbp-bookings.functions";
import {
  BOOKING_TRACKER_LINES,
  bookingSide,
  bookingTotals,
  type RbpTsoGroup,
  dailyBookings as pickDailyBookings,
  addMonths,
  isMonthlyAuctionDay,
  RBP_SERBIAN_POINTS,
  type MonthlyBookingLine,
} from "@/lib/rbp/bookings";
import { fetchBelgradeTemperaturesWithBrowserFallback } from "@/lib/data/temperatures-browser";
import {
  BIH_FROM_TEMPERATURE,
  BIH_SHARE,
  CONVERSION_MCM_TO_MWH,
  DOMESTIC_PRODUCTION_MCM,
  PALETTE,
  DEFAULT_DEMAND_MODEL,
  DEMAND_MODEL_DEFAULT_SHIFT,
  MAX_STORAGE_WITHDRAWAL,
  type DemandModel,
} from "@/lib/gas/config";
import { buildBalance, buildModelBalance, dateRangeIso } from "@/lib/gas/demand";
import { splitHungaryEntry } from "@/lib/gas/met-nominations";
import {
  SIGNAL_THRESHOLD,
  arbitrageSentences,
  computeAll,
  type RouteResult,
} from "@/lib/gas/arbitrage";
import { useArbitrageData } from "@/components/arbitrage/useArbitrageData";
import { arbDigest, digestSentences } from "@/lib/gas/arb/digest";
import { arbitrageWatch } from "@/lib/gas/arb/watch";
import { boardFacts, forecastRow, moveRow, spreadSeries } from "@/lib/gas/arb/board";
import type { FlowPointName } from "@/lib/gas/types";
import {
  checkNewsletterToken,
  listNewsletterD1Forecasts,
  newsletterNewsBrief,
  listNewsletterMetNominations,
  listNewsletterDemandVintage,
  saveNewsletterD1Forecast,
  saveNewsletterDemandVintage,
} from "@/lib/newsletter/newsletter.functions";
import {
  addDaysISO,
  buildAlerts,
  d1AccuracyByTemp,
  d1AccuracySentence,
  d1Check,
  d1CheckSentence,
  d1Expectation,
  bdD1Withdrawal,
  d1Sentence,
  netIntoSerbia,
  pickFlowDay,
  pointRows,
  priceChartRows,
  priceDayRows,
  shortPoint,
  storageRow,
  summarySentences,
} from "@/lib/newsletter/compute";
import {
  assembleBrief,
  deliveredRanking,
  demandOutlook,
  flowRows,
  forecastQuality,
  hubBoard,
  importBalance,
  serbianStorage,
  transitView,
  type DeliveredRouteInput,
  type FlowPointInput,
  type StorageSiteView,
} from "@/lib/newsletter/brief";
import { renderEmail } from "@/lib/newsletter/email-render";
import { demandChartSvg } from "@/lib/newsletter/demand-chart";
import {
  COUNTRY_PRICING,
  type HubId,
} from "@/lib/prices/hubs";
import { buildLinkValues, pointSource } from "@/lib/region/map-model";
import { buildNetRows } from "@/lib/region/net-position-view";
import {
  CORRIDORS,
  type Corridor,
} from "@/lib/region/registry";
import { serbiaBalance } from "@/lib/region/serbia-balance";

/**
 * Daily gas newsletter page. The email job (.github/workflows/newsletter.yml) opens it with
 * the shared token, screenshots every section marked data-shot and mails them. It is also
 * the "view in browser" version. Every figure comes from the same server functions as the
 * dashboard; a source that fails leaves its section with a visible "not available" note.
 */
export const Route = createFileRoute("/newsletter")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>) => ({
    token: typeof search.token === "string" ? search.token : undefined,
    today:
      typeof search.today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search.today)
        ? search.today
        : undefined,
    // Set by the sender on production runs only: store today's forecast vintage.
    record: search.record === "1" || search.record === 1 ? true : undefined,
  }),
  head: () => ({
    meta: [
      ...pageMetadata(
        "Gas daily · Serbia",
        "Daily Serbian gas balance, regional flows, storage levels and gas price report.",
      ),
      { name: "robots", content: "noindex" },
    ],
  }),
  component: NewsletterPage,
});

const PAST_DAYS = 14;
/** Days of gas-to-power history in §13. */
const G2P_DAYS = 60;
const FUTURE_DAYS = 6;
const HUB_ORDER: HubId[] = ["TTF", "CEGH", "BGH", "CEEGEX", "HENEX", "BRM"];
/** Exchanges whose next-day price the sender waits for (TTF/CEGH publish on their own schedule). */
const WAIT_FOR: HubId[] = ["BGH", "CEEGEX", "HENEX", "BRM"];
const STORAGE_COUNTRIES = [
  { code: "rs", label: "Serbia" },
  { code: "hu", label: "Hungary" },
  { code: "bg", label: "Bulgaria" },
  { code: "ro", label: "Romania" },
  { code: "hr", label: "Croatia" },
  { code: "at", label: "Austria" },
  { code: "eu", label: "EU" },
] as const;
const POINT_COLORS: Record<FlowPointName, string> = {
  kiskundorozsma_hu: PALETTE.huOthers,
  kireevo: PALETTE.bgImport,
  kiskundorozsma_2: PALETTE.huMet,
  kalotina: PALETTE.kalotina,
};
const MAP_LAYERS: MapLayers = {
  serbia: true,
  regional: true,
  lng: true,
  planned: false,
  labels: true,
  cities: false,
  animate: false,
  capacity: true,
  prices: true,
  netPosition: true,
};
const noop = () => {};
const nothing = () => null;

const belgradeToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Belgrade" }).format(new Date());
const ok = (v: number | null | undefined): v is number =>
  v !== null && v !== undefined && Number.isFinite(v);
const n1 = (v: number | null | undefined) => (ok(v) ? v.toFixed(1) : "—");
const n2 = (v: number | null | undefined) => (ok(v) ? v.toFixed(2) : "—");
const shortDay = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
const tone = (v: number | null | undefined) =>
  !ok(v) || Math.abs(v) < 0.05
    ? "text-muted-foreground"
    : v > 0
      ? "text-[var(--status-good)]"
      : "text-[var(--status-critical)]";

const colorFor = (c: Corridor) =>
  c.group === "serbia" && c.point
    ? POINT_COLORS[c.point]
    : c.group === "model"
      ? PALETTE.demand
      : c.group === "planned"
        ? "var(--planned)"
        : "var(--flow)";

function NewsletterPage() {
  const { token, today: todayParam, record } = Route.useSearch();

  // The email is dark; force the dark theme on this page without saving it.
  useEffect(() => {
    const root = document.documentElement;
    const had = root.classList.contains("dark");
    root.classList.add("dark");
    return () => {
      if (!had) root.classList.remove("dark");
    };
  }, []);

  const access = useQuery({
    queryKey: ["newsletter-access", token],
    queryFn: () => checkNewsletterToken({ data: { token } }),
    enabled: Boolean(token),
    retry: 1,
    staleTime: Infinity,
  });

  if (!token)
    return (
      <Shell>
        <Note>This page needs the newsletter link.</Note>
      </Shell>
    );
  if (access.isError)
    return (
      <Shell>
        <Note error>Newsletter could not be opened: {String(access.error)}</Note>
      </Shell>
    );
  if (!access.data)
    return (
      <Shell>
        <Note>Checking the newsletter link…</Note>
      </Shell>
    );
  if (!access.data.ok)
    return (
      <Shell>
        <Note error>{access.data.reason}</Note>
      </Shell>
    );
  return <Newsletter today={todayParam ?? belgradeToday()} token={token} record={!!record} />;
}

function Shell({ children, ready }: { children: ReactNode; ready?: boolean }) {
  return (
    <main
      data-newsletter-ready={ready ? "true" : undefined}
      className="mx-auto min-h-screen w-full max-w-[760px] space-y-4 bg-background px-3 py-4 sm:px-5 sm:py-6 text-foreground [&_[data-shot]_button]:hidden"
    >
      {children}
    </main>
  );
}

function Note({ children, error }: { children: ReactNode; error?: boolean }) {
  return (
    <p className={error ? "text-[15px] text-destructive" : "text-[15px] text-muted-foreground"}>
      {children}
    </p>
  );
}

const QUERY = { retry: 1, staleTime: 10 * 60_000, refetchOnWindowFocus: false } as const;
/** ENTSOG reads on the hosted app can take minutes; retry once more after a pause. */
const ENTSOG_QUERY = { ...QUERY, retry: 2, retryDelay: 20_000 } as const;
const MIN = 60_000;

/** Rejects after `ms` so one slow source can never hold the whole newsletter. */
function deadline<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
    work.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/** An ENTSOG answer with an error and no rows counts as a failure, so it is retried. */
async function entsogRows<T extends { data?: unknown[]; error?: string | null }>(
  work: Promise<T>,
  label: string,
): Promise<T> {
  const result = await deadline(work, 8 * MIN, label);
  if (!result.data?.length) throw new Error(result.error || `${label}: no data returned`);
  return result;
}

function Newsletter({ today, token, record }: { today: string; token: string; record: boolean }) {
  const deliveryDay = addDaysISO(today, 1);
  const from = addDaysISO(today, -PAST_DAYS);
  const to = addDaysISO(today, FUTURE_DAYS);
  const dates = useMemo(
    () => dateRangeIso(new Date(`${from}T00:00:00Z`), new Date(`${to}T00:00:00Z`)),
    [from, to],
  );

  const flowsQ = useQuery({
    ...ENTSOG_QUERY,
    queryKey: ["nl-flows", from, today],
    queryFn: () =>
      entsogRows(fetchEntsogFlows({ data: { from, to: today } }), "ENTSOG physical flow"),
  });
  const allocQ = useQuery({
    ...ENTSOG_QUERY,
    queryKey: ["nl-alloc", from, today],
    queryFn: () =>
      entsogRows(fetchEntsogAllocations({ data: { from, to: today } }), "ENTSOG allocation"),
  });
  // Banatski Dvor stock counts from the day after it is assumed full, which is usually before
  // this issue's window: fetch the days in between (allocation + temperature) just for it.
  const bdFrom = addDaysISO(BD_ASSUMED_FULL_ON, 1);
  const bdTo = addDaysISO(from, -1);
  const bdHistNeeded = bdFrom <= bdTo;
  const bdAllocQ = useQuery({
    ...ENTSOG_QUERY,
    queryKey: ["nl-bd-alloc", bdFrom, bdTo],
    enabled: bdHistNeeded,
    queryFn: () =>
      entsogRows(
        fetchEntsogAllocations({ data: { from: bdFrom, to: bdTo } }),
        "ENTSOG allocation (Banatski Dvor history)",
      ),
  });
  const bdTempsQ = useQuery({
    ...QUERY,
    queryKey: ["nl-bd-temps", bdFrom, bdTo],
    enabled: bdHistNeeded,
    queryFn: () =>
      deadline(
        fetchBelgradeTemperaturesWithBrowserFallback({ from: addDaysISO(bdFrom, -1), to: bdTo }),
        2 * MIN,
        "Temperature (Banatski Dvor history)",
      ),
  });
  const tempsQ = useQuery({
    ...QUERY,
    queryKey: ["nl-temps", from, to],
    queryFn: () =>
      deadline(fetchBelgradeTemperaturesWithBrowserFallback({ from, to }), 2 * MIN, "Temperature"),
  });
  const regionalQ = useQuery({
    ...ENTSOG_QUERY,
    queryKey: ["nl-regional", from, today],
    queryFn: async () => {
      const result = await deadline(
        fetchEntsogRegionalFlows({ data: { from, to: today, indicator: "Physical Flow" } }),
        8 * MIN,
        "Regional ENTSOG",
      );
      if (result.status === "error") throw new Error(result.reason);
      return result;
    },
  });
  // Country net positions only label the map; the slowest read, so it gets a short leash.
  const netQ = useQuery({
    ...QUERY,
    retry: 0,
    queryKey: ["nl-net", from, today],
    queryFn: () =>
      deadline(fetchEntsogNetPositions({ data: { from, to: today } }), 4 * MIN, "Net positions"),
  });
  const pricesQ = useQuery({
    ...QUERY,
    queryKey: ["nl-prices", today],
    queryFn: () => deadline(fetchGasPrices({ data: {} }), 3 * MIN, "Prices"),
  });
  const fxQ = useQuery({
    ...QUERY,
    queryKey: ["nl-fx", today],
    queryFn: () => deadline(fetchTariffFx({ data: { onOrBefore: today } }), 2 * MIN, "FX"),
  });
  const rbpQ = useQuery({
    ...QUERY,
    queryKey: ["nl-rbp", from, today],
    queryFn: () =>
      deadline(fetchRbpBookings({ data: { from, to: addDaysISO(today, 2) } }), 3 * MIN, "RBP"),
  });
  // Capacity booked in RBP Monthly auctions, current and next month. The next month is
  // auctioned on the third Monday (results ~17:00 CET); that day the send waits for them.
  const monthlyAuctionDay = isMonthlyAuctionDay(today);
  const monthlyQ = useQuery({
    ...QUERY,
    queryKey: ["nl-rbp-monthly", today],
    queryFn: () =>
      deadline(fetchRbpMonthlyBookings({ data: { today } }), 2 * MIN, "RBP monthly"),
  });
  const storageQ = useQuery({
    ...QUERY,
    queryKey: ["nl-storage", today],
    queryFn: async () => {
      const settled = await Promise.allSettled(
        STORAGE_COUNTRIES.map((c) =>
          fetchAgsiStorage({ data: { country: c.code, from: addDaysISO(today, -10), to: today } }),
        ),
      );
      return STORAGE_COUNTRIES.map((c, i) => {
        const r = settled[i];
        if (r.status !== "fulfilled") return { ...c, row: null, error: String(r.reason) };
        return {
          ...c,
          row: r.value.data?.length ? storageRow(r.value.data) : null,
          error: r.value.error ?? (r.value.missingKey ? "AGSI_API_KEY not set" : undefined),
        };
      });
    },
  });

  const loadNominations = useCallback(
    (from: string, to: string) => listNewsletterMetNominations({ data: { token, from, to } }),
    [token],
  );
  const huStorage = useHuStorage(today, loadNominations, "newsletter");
  const nomsQ = useQuery({
    ...QUERY,
    queryKey: ["nl-met-noms", from, deliveryDay],
    queryFn: () => loadNominations(from, deliveryDay),
  });
  const nomByDay = useMemo(
    () => new Map((nomsQ.data ?? []).map((n) => [n.gas_day, n.nominated_mwh])),
    [nomsQ.data],
  );

  // Stored D+1 expectations of earlier newsletters, to check them against actual flows.
  const d1sQ = useQuery({
    ...QUERY,
    queryKey: ["nl-d1-forecasts", today],
    queryFn: () =>
      listNewsletterD1Forecasts({
        data: { token, from: addDaysISO(today, -31), to: today },
      }),
  });
  // Previous issue's full demand curve, for forecast revisions (none until vintages exist).
  const vintageQ = useQuery({
    ...QUERY,
    retry: 0,
    queryKey: ["nl-demand-vintage", today],
    queryFn: () => listNewsletterDemandVintage({ data: { token, before: today } }),
  });
  const [frameHeight, setFrameHeight] = useState(3600);

  // HU ↔ BG arbitrage analytics: same history, models and tariffs as the Arbitrage tab.
  // Weather/storage drivers get a grace period; after it the section renders with what
  // arrived (the forecast then runs without the missing drivers and says so).
  const arbA = useArbitrageData({ excludeCrisis: true, today });
  const [arbGrace, setArbGrace] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setArbGrace(true), 4 * MIN);
    return () => clearTimeout(t);
  }, []);
  const spreadBundle = arbA.forecasts.spread;
  const digest = useMemo(
    () =>
      arbDigest(arbA.rows, {
        outlook: arbA.openProbs,
        horizon: 7,
        signals: spreadBundle?.signals,
        taScore: spreadBundle?.score ?? null,
        skill: spreadBundle?.result.scores.find((x) => x.id === "ensemble")?.skill ?? null,
      }),
    [arbA.rows, arbA.openProbs, spreadBundle],
  );

  // Price moves and model forecasts beside the arbitrage table (same series and models).
  const FORECAST_STEPS = [1, 3, 7];
  const board = useMemo(() => {
    const pts = (h: "BGH" | "CEEGEX" | "CEGH" | "TTF") =>
      (arbA.series[h] ?? []).map((p) => ({ date: p.date, price: p.price }));
    const moves = [
      moveRow("BGH", pts("BGH")),
      moveRow("CEEGEX", pts("CEEGEX")),
      moveRow("CEGH", pts("CEGH")),
      moveRow("TTF", pts("TTF")),
      ...(
        [
          ["CEEGEX − BGH", spreadSeries(pts("CEEGEX"), pts("BGH"))],
          ["BGH − TTF", spreadSeries(pts("BGH"), pts("TTF"))],
          ["CEEGEX − TTF", spreadSeries(pts("CEEGEX"), pts("TTF"))],
        ] as const
      ).map(([label, xs]) => {
        const r = moveRow(label, [...xs]);
        return r && { ...r, spread: true };
      }),
    ].filter((r): r is NonNullable<typeof r> => r !== null);
    const lastOf = (h: "BGH" | "CEEGEX") => {
      const xs = arbA.series[h] ?? [];
      const p = xs[xs.length - 1];
      return p ? { date: p.date, price: p.price } : null;
    };
    const lastRow = arbA.rows[arbA.rows.length - 1];
    const fRow = (
      label: string,
      t: "BGH" | "CEEGEX" | "spread",
      last: ReturnType<typeof lastOf>,
    ) => {
      const b = arbA.forecasts[t];
      return forecastRow(label, last, b?.result.ensemble, FORECAST_STEPS, {
        skill: b?.result.scores.find((x) => x.id === "ensemble")?.skill ?? null,
        ta: b?.score ?? null,
      });
    };
    const forecasts = [
      fRow("BGH day-ahead", "BGH", lastOf("BGH")),
      fRow("CEEGEX day-ahead", "CEEGEX", lastOf("CEEGEX")),
      fRow(
        "Spread CEEGEX − BGH",
        "spread",
        lastRow ? { date: lastRow.date, price: lastRow.spread } : null,
      ),
    ];
    return { moves, forecasts, months: arbA.outlook.outlook.slice(0, 2) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arbA.series, arbA.rows, arbA.forecasts, arbA.outlook]);

  // AI news brief: runs once the price analytics are in, so Gemini sees the same numbers.
  const arbReady = arbA.status.settled || arbGrace;
  const newsFacts = useMemo(
    () =>
      boardFacts(
        board.moves,
        board.forecasts,
        digest ? digestSentences(digest).map((l) => `- ${l}`) : [],
      ),
    [board, digest],
  );
  const newsQ = useQuery({
    ...QUERY,
    retry: 0,
    queryKey: ["nl-news", today],
    enabled: arbReady,
    queryFn: () =>
      deadline(
        newsletterNewsBrief({ data: { token, day: today, facts: newsFacts } }),
        3 * MIN,
        "News brief",
      ),
  });

  // Gas-to-power: ENTSO-E Fossil Gas generation in Serbia, last G2P_DAYS complete days.
  const g2pQ = useQuery({
    ...QUERY,
    queryKey: ["nl-g2p", today],
    queryFn: () =>
      deadline(
        fetchEntsoeGasGeneration({
          data: { fromISO: addDaysISO(today, -G2P_DAYS), toISO: today },
        }),
        2 * MIN,
        "ENTSO-E gas generation",
      ),
  });

  const all = [
    flowsQ,
    allocQ,
    tempsQ,
    regionalQ,
    netQ,
    pricesQ,
    rbpQ,
    monthlyQ,
    storageQ,
    nomsQ,
    fxQ,
    d1sQ,
    vintageQ,
    g2pQ,
    ...(bdHistNeeded ? [bdAllocQ, bdTempsQ] : []),
  ];
  const settled =
    all.every((q) => q.isSuccess || q.isError) &&
    huStorage.settled &&
    arbReady &&
    (newsQ.isSuccess || newsQ.isError);

  // ---------------------------------------------------------------- derived data
  const flows = useMemo(
    () => [...(flowsQ.data?.data ?? [])].sort((a, b) => a.date.localeCompare(b.date)),
    [flowsQ.data],
  );
  const temps = tempsQ.data?.data ?? [];
  const g2pRows = useMemo(
    () =>
      gasToPowerRows(
        Array.from({ length: G2P_DAYS }, (_, k) => addDaysISO(today, k - G2P_DAYS)),
        today,
        g2pQ.data?.data ?? {},
      ),
    [g2pQ.data, today],
  );
  const g2pAhead = useMemo(
    () => gasToPowerAhead(today, g2pQ.data?.data ?? {}, g2pQ.data?.coverage ?? {}),
    [g2pQ.data, today],
  );
  // Same model and settings as the dashboard default (DEFAULT_DEMAND_MODEL).
  const powerInputs = useMemo(
    () => powerBurnInputs(today, g2pQ.data?.data ?? {}, g2pQ.data?.coverage ?? {}),
    [g2pQ.data, today],
  );
  const balanceFor = (demandModel: DemandModel) =>
    buildModelBalance({
      dates,
      todayIso: today,
      flows: allocQ.data?.data ?? [],
      temps,
      demandModel,
      usePolynomial: true,
      curveShift: DEMAND_MODEL_DEFAULT_SHIFT[demandModel],
      curveDistortion: 1,
      bihShare: BIH_SHARE,
      bihFromTemperature: BIH_FROM_TEMPERATURE,
      domesticProduction: DOMESTIC_PRODUCTION_MCM,
      ...powerInputs,
    });
  const balance = useMemo(
    () => balanceFor(DEFAULT_DEMAND_MODEL),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dates, today, allocQ.data, tempsQ.data, powerInputs],
  );

  const flowPick = useMemo(() => pickFlowDay(flows, today), [flows, today]);
  const flowDay = flowPick.date;
  const points = useMemo(() => pointRows(flows, flowDay), [flows, flowDay]);
  // Balance for the days between the full-on day and this window, only for the stock estimate.
  // If that history failed, the estimate falls back to the window and is marked partial.
  const bdHistory = useMemo(
    () =>
      bdHistNeeded && bdAllocQ.data?.data?.length && bdTempsQ.data?.data?.length
        ? buildBalance({
            dates: dateRangeIso(
              new Date(`${addDaysISO(bdFrom, -1)}T00:00:00Z`),
              new Date(`${bdTo}T00:00:00Z`),
            ),
            todayIso: today,
            flows: bdAllocQ.data.data,
            temps: bdTempsQ.data.data,
            demandModel: "hdd",
            usePolynomial: true,
            curveShift: DEMAND_MODEL_DEFAULT_SHIFT.hdd,
            curveDistortion: 1,
            bihShare: BIH_SHARE,
            bihFromTemperature: BIH_FROM_TEMPERATURE,
            domesticProduction: DOMESTIC_PRODUCTION_MCM,
          })
        : [],
    [bdHistNeeded, bdAllocQ.data, bdTempsQ.data, bdFrom, bdTo, today],
  );
  const bdEst = useMemo(
    () => bdStock([...bdHistory, ...balance], BANATSKI_DVOR_CAPACITY_MCM),
    [bdHistory, balance],
  );
  const net = useMemo(() => netIntoSerbia(flows, balance, flowDay), [flows, balance, flowDay]);
  // KKD1 (Kiskundorozsma HU→RS) split into MET (saved nomination) and Others (the rest).
  const kkd1Split = useMemo(() => {
    const splitOn = (date: string) => {
      const row = flows.find((r) => r.date === date);
      if (!row || pointSource(row, "kiskundorozsma_hu", "physical_flow") !== "physical_flow")
        return null;
      return splitHungaryEntry(row.kiskundorozsma_hu, nomByDay.get(date) ?? null);
    };
    const window = flowDay
      ? flows.filter((r) => r.date >= addDaysISO(flowDay, -7) && r.date < flowDay)
      : [];
    const avg = (pick: (x: ReturnType<typeof splitHungaryEntry>) => number | null) => {
      const vals = window
        .map((r) => splitOn(r.date))
        .map((x) => (x ? pick(x) : null))
        .filter((v): v is number => v !== null);
      return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    };
    const day = flowDay ? splitOn(flowDay) : null;
    const nominated = flowDay ? nomByDay.has(flowDay) : false;
    const mk = (
      key: string,
      label: string,
      value: number | null,
      avg7: number | null,
      note: string,
    ) => ({ key, label, value, avg7, change: ok(value) && ok(avg7) ? value - avg7 : null, note });
    return [
      mk(
        "met",
        "MET",
        day?.metMcm ?? null,
        avg((x) => x.metMcm),
        day?.status === "over_nomination"
          ? `nomination exceeds flow by ${n2(day.mismatchMcm)}`
          : nominated
            ? "saved MET nomination"
            : nomsQ.isError
              ? "nominations unavailable"
              : "no nomination saved (0)",
      ),
      mk(
        "others",
        "Others",
        day?.othersMcm ?? null,
        avg((x) => x.othersMcm),
        "flow − MET",
      ),
    ];
  }, [flows, flowDay, nomByDay, nomsQ.isError]);

  const pastFlows = useMemo(() => flows.filter((r) => r.date < today), [flows, today]);
  const regional = regionalQ.data?.corridors ?? null;
  const capacity = regionalQ.data?.capacity ?? null;
  const values = useMemo(
    () =>
      buildLinkValues({
        mode: "day",
        date: flowDay,
        rows: pastFlows,
        balance,
        primary: "physical_flow",
        regional,
        capacity,
      }),
    [flowDay, pastFlows, balance, regional, capacity],
  );
  // Last 14 gas days up to the flow day, for the flow-vs-technical pipes.
  const pipeHistory = useMemo(() => {
    if (!flowDay) return [];
    const days = pastFlows
      .map((r) => r.date)
      .filter((d) => d <= flowDay)
      .slice(-14);
    return days.map((date) => ({
      date,
      values: buildLinkValues({
        mode: "day",
        date,
        rows: pastFlows,
        balance,
        primary: "physical_flow",
        regional,
        capacity,
      }),
    }));
  }, [flowDay, pastFlows, balance, regional, capacity]);
  const serbia = useMemo(
    () => serbiaBalance({ mode: "day", date: flowDay, rows: pastFlows, balance }),
    [flowDay, pastFlows, balance],
  );
  const netRows = useMemo(
    () =>
      buildNetRows({
        mode: "day",
        date: flowDay,
        days: pastFlows.map((r) => r.date),
        entsog: netQ.data?.countries ?? null,
        values,
        balance,
        serbia,
      }),
    [flowDay, pastFlows, netQ.data, values, balance, serbia],
  );
  const netBadges = useMemo(
    () =>
      Object.fromEntries(
        netRows
          .filter((r) => r.c)
          .map((r) => [r.mapName, { text: `net ${r.c!.net.toFixed(1)}`, tone: "ref" as const }]),
      ),
    [netRows],
  );

  const hubs = pricesQ.data?.hubs ?? null;
  const countryBadges = useMemo(() => buildCountryBadges(hubs), [hubs]);
  const priceDays = useMemo(
    () =>
      priceDayRows(
        Object.fromEntries(HUB_ORDER.map((h) => [h, hubs?.[h]?.points ?? []])),
        today,
        deliveryDay,
      ),
    [hubs, today, deliveryDay],
  );
  const ttfRow = priceDays.find((p) => p.hub === "TTF");
  const ttfHeadline = ttfRow?.b ?? ttfRow?.a ?? null;
  const priceChart = useMemo(
    () =>
      priceChartRows(
        Object.fromEntries(HUB_ORDER.map((h) => [h, hubs?.[h]?.points ?? []])),
        addDaysISO(today, -30),
      ),
    [hubs, today],
  );
  const awaiting = WAIT_FOR.filter((h) => {
    const latest = hubs?.[h]?.exchange?.latest ?? null;
    return !latest || latest.deliveryDate < deliveryDay;
  });

  const storage = storageQ.data ?? [];
  const rsRow = storage.find((s) => s.code === "rs")?.row ?? null;
  const storageRs = rsRow?.full != null ? rsRow : null;
  // Serbia is usually absent from AGSI+; the EU aggregate is the fallback headline.
  const storageEu = storage.find((s) => s.code === "eu")?.row ?? null;
  const d1 = balance.find((b) => b.date === deliveryDay) ?? null;
  // The demand model needs a temperature; without one there is no forecast.
  const d1Temp = d1 ? (d1.avg_temperature_c ?? d1.temperature_c) : null;
  // Today's gas day: demand forecast from today's temperature (no metered flow yet).
  const d0 = balance.find((b) => b.date === today) ?? null;
  const d0Temp = d0 ? (d0.avg_temperature_c ?? d0.temperature_c) : null;
  // D+1: firm capacity allocated on RBP at KKD1 (Kiskundorozsma HU→RS) for the delivery day.
  // RBP day-ahead results for D+1 are final once every D+1 day-ahead auction (both rounds,
  // ~17:00 and ~18:00 CET) is closed or cancelled. Long-term products always cover D+1, so
  // their presence says nothing about the daily auctions; the send waits for this flag.
  const rbpD1Published =
    rbpQ.data?.dayAhead?.day === deliveryDay ? rbpQ.data.dayAhead.final : false;
  // Points whose day-ahead rows RBP did not return (timeout, error): unknown, not "no booking".
  const rbpFailedPoints = rbpQ.data?.dayAhead?.failedPoints ?? [];
  const kkdBookedD1 = (() => {
    const days = (rbpQ.data?.points ?? [])
      .filter((p) => p.corridor === "hu_rs_1")
      .flatMap((p) => p.days.filter((d) => d.date === deliveryDay))
      .filter((d) => Object.keys(d.byProduct).length > 0);
    return days.length ? days.reduce((sum, d) => sum + d.total, 0) : null;
  })();
  const metNomD1 = nomByDay.has(deliveryDay)
    ? nomByDay.get(deliveryDay)! / CONVERSION_MCM_TO_MWH
    : null;
  // Banatski Dvor: the reported rate for D+1 (flat until further notice); without one, it keeps
  // withdrawing through a cold spell, so D+1 carries the recent inferred rate.
  const bdD1 = bdD1Withdrawal(
    [...bdHistory, ...balance],
    today,
    bdEst.partial ? null : bdEst.stock,
    MAX_STORAGE_WITHDRAWAL,
    3,
    bdKnownWithdrawal(deliveryDay),
  );
  const expectD1 = d1Expectation({
    day: deliveryDay,
    bdWithdrawal: bdD1.mcm,
    bdDays: bdD1.days,
    demand: d1?.demand_mcm ?? null,
    temperature: ok(d1Temp) ? d1Temp : null,
    domestic: DOMESTIC_PRODUCTION_MCM,
    kkdBooked: kkdBookedD1,
    metNominated: metNomD1,
  });

  const baseSummary = summarySentences({
    flowDay,
    flowComplete: flowPick.complete,
    net,
    points,
    deliveryDay,
    // Demand (today and D+1) is one combined line, added below.
    demandD1: null,
    today,
    priceDays,
    // Storage is in its own sections (§3, §12); no AGSI line in the summary.
    storageRs: null,
  });
  const d1Line = d1Sentence(expectD1, DOMESTIC_PRODUCTION_MCM);
  // The D+1 expectation follows the demand-forecast line.
  // Arbitrage: same delivery day for every price.
  const hubPoints = (h: "BGH" | "CEEGEX") =>
    (hubs?.[h]?.points ?? [])
      .filter((x): x is typeof x & { date: string } => !!x.date)
      .map((x) => ({ date: x.date, price: x.price, final: x.final }));
  const arbPrices = { BGH: hubPoints("BGH"), CEEGEX: hubPoints("CEEGEX") };
  // Both hubs on the same day: D+1 when both published it, else today, so no route is left
  // empty only because one exchange has not published tomorrow yet.
  const bothOn = (d: string) =>
    arbPrices.BGH.some((x) => x.date === d) && arbPrices.CEEGEX.some((x) => x.date === d);
  const arbDay = bothOn(deliveryDay) ? deliveryDay : bothOn(today) ? today : deliveryDay;
  const arb = computeAll(arbDay, arbPrices, fxQ.data?.fx ?? null);
  const newsView = newsQ.data?.overall;
  const arbLines = [
    ...arbitrageSentences(arb),
    // Spread line only; the 7-day arbitrage outlook stays in §8.
    ...digestSentences(digest).slice(0, 1),
    ...(newsView
      ? [`AI news view (Gemini, ${newsView.confidence} confidence): ${newsView.headline}`]
      : []),
  ];
  const check = d1Check(
    d1sQ.data?.rows.find((r) => r.forecast_for === flowDay) ?? null,
    flowDay,
    net.net,
  );
  const checkLine = d1CheckSentence(check);
  // Day-by-day accuracy split by temperature: the demand model is fitted on monthly data,
  // so cold spells are where it can drift.
  const accuracyLine = d1AccuracySentence(
    d1AccuracyByTemp(
      d1sQ.data?.rows ?? [],
      (day) => (day <= (flowDay ?? "") ? netIntoSerbia(flows, balance, day).net : null),
      { coldMaxC: 0, days: PAST_DAYS },
    ),
  );
  // Accuracy over 14 days is model diagnostics: kept on the page, not in the email summary.
  void accuracyLine;
  const checkLines = [checkLine].filter((l): l is string => !!l);
  // Early warnings on top of the day-ahead threshold: cheapest route into Serbia switching,
  // transit routes closing in or near break-even, and the 7-day window outlook.
  const arbWatch = arbitrageWatch({
    today: arb,
    history: arbA.rows.map((r) => ({ date: r.date, bgh: r.bgh, ceegex: r.ceegex })),
    fx: fxQ.data?.fx ?? null,
    peakBgHu: digest?.peakBgHu ?? null,
    peakHuBg: digest?.peakHuBg ?? null,
  });
  // Daily (RBP Day-ahead) bookings of Gastrans and Transportgas Srbija, flow and reverse,
  // for the running gas day and the delivery day once its auction results are out.
  const bookingDays = Array.from({ length: 8 }, (_, k) => addDaysISO(deliveryDay, k - 7));
  const dailyBk = pickDailyBookings(
    (rbpQ.data?.points ?? []).flatMap((p) => p.daily ?? []),
    bookingDays,
  );
  // Daily bookings are shown as a tracker table in the Capacity section, not as alerts.
  const baseAlerts = buildAlerts({
    flowDay,
    borderPoints: CORRIDORS.filter((c) => c.group === "serbia").map((c) => ({
      name: c.name,
      flow: ok(values[c.id]?.value) ? values[c.id]!.value! : null,
      technical: ok(values[c.id]?.technical) ? values[c.id]!.technical! : null,
      booked: ok(values[c.id]?.booked) ? values[c.id]!.booked! : null,
    })),
    net,
    d1Net: expectD1.net,
    d1Day: deliveryDay,
    check,
    arbitrage: arb
      .filter(
        (r) =>
          r.netMargin !== null && r.netMargin >= SIGNAL_THRESHOLD && r.status !== "UNAVAILABLE",
      )
      .map((r) => ({ short: r.route.short, netMargin: r.netMargin!, day: r.deliveryDay })),
    priceDays,
  });
  // The TTF day-on-day move is already in "What changed"; not repeated as an alert.
  const alerts = [
    ...baseAlerts.filter((x) => !x.text.startsWith("TTF day-ahead")),
    ...arbWatch,
  ].sort((a, b) => (a.level === b.level ? 0 : a.level === "high" ? -1 : 1));
  // One demand line for today and D+1 (Belgrade temperature), then the D+1 import need and
  // yesterday's D+1 check, all ahead of the price line.
  const demandParts = [
    d0 && ok(d0Temp) && ok(d0.demand_mcm)
      ? `today ${n1(d0.demand_mcm)} mcm/d at ${n1(d0Temp)} °C`
      : null,
    d1 && ok(d1Temp) && ok(d1.demand_mcm)
      ? `${deliveryDay} ${n1(d1.demand_mcm)} mcm/d at ${n1(d1Temp)} °C`
      : null,
  ].filter((x): x is string => !!x);
  const demandLine = demandParts.length
    ? `Serbian demand forecast (Belgrade temperature): ${demandParts.join("; ")}.`
    : null;
  const withD1 = (() => {
    const add = [demandLine, d1Line, ...checkLines].filter((l): l is string => !!l);
    const at = baseSummary.findIndex((l) => l.startsWith("Day-ahead for delivery"));
    const out = [...baseSummary];
    out.splice(at >= 0 ? at : out.length, 0, ...add);
    return out;
  })();
  // Arbitrage lines follow the day-ahead price line.
  const summary = (() => {
    if (!arbLines.length) return withD1;
    const at = withD1.findIndex((l) => l.startsWith("Day-ahead for delivery"));
    const out = [...withD1];
    out.splice(at >= 0 ? at + 1 : out.length, 0, ...arbLines);
    return out;
  })();
  const missing = [
    flowsQ.isError ? "ENTSOG physical flow" : null,
    allocQ.isError ? "ENTSOG allocation" : null,
    tempsQ.isError || tempsQ.data?.error ? "temperature" : null,
    regionalQ.isError ? "regional ENTSOG" : null,
    pricesQ.isError ? "prices" : null,
    rbpQ.isError ? "RBP bookings" : null,
    monthlyQ.isError ? "RBP monthly bookings" : null,
    storageQ.isError ? "AGSI storage" : null,
    huStorage.error ? "Srbijagas HU storage" : null,
    nomsQ.isError ? "MET nominations" : null,
    fxQ.isError || fxQ.data?.error ? "EUR/HUF/RSD rates" : null,
    arbA.status.historyError ? "stored BGH/CEEGEX price history" : null,
    newsQ.isError || newsQ.data?.error ? "AI news brief" : null,
    g2pQ.isError || g2pQ.data?.error ? "ENTSO-E gas-to-power" : null,
    bdHistNeeded && (bdAllocQ.isError || bdTempsQ.isError || bdTempsQ.data?.error)
      ? "Banatski Dvor history (stock shown for this issue's window only)"
      : null,
  ].filter((x): x is string => !!x);

  // ---------------------------------------------------------------- newsletter brief
  // Every figure of the email, computed once here and rendered as email-safe HTML.
  const tempOf = (b: (typeof balance)[number]) => b.avg_temperature_c ?? b.temperature_c ?? null;
  const demandDay = (b: (typeof balance)[number]) => ({
    date: b.date,
    demand: ok(b.demand_mcm) ? b.demand_mcm : null,
    temperature: ok(tempOf(b)) ? (tempOf(b) as number) : null,
  });
  const previousForecast = (() => {
    const v = vintageQ.data?.vintage;
    if (v && Object.keys(v.byDay).length) return { madeOn: v.made_on, byDay: v.byDay };
    // Until full curves are stored: the previous issue's D+1 forecast covers today.
    const y = (d1sQ.data?.rows ?? []).find(
      (r) => r.forecast_for === today && r.made_on === addDaysISO(today, -1) && ok(r.demand_mcm),
    );
    return y ? { madeOn: y.made_on, byDay: { [today]: y.demand_mcm as number } } : null;
  })();
  const demandOut = demandOutlook({
    today,
    days: balance.filter((b) => b.date >= today).map(demandDay),
    history: balance.filter((b) => b.date < today).map(demandDay),
    previous: previousForecast,
  });

  // RBP day-ahead result for D+1 per Serbian point (larger side); pending and failed reads are
  // their own states, never "no booking".
  const RBP_POINT: Record<FlowPointName, { name: string; direction: string }> = {
    kireevo: { name: "Kireevo (BG) / Zaychar (RS)", direction: "BG→RS (flow)" },
    kalotina: { name: "Kalotina (BG)/Dimitrovgrad (RS)", direction: "BG→RS (flow)" },
    kiskundorozsma_hu: {
      name: "Kiskundorozsma (HU) / Kiskundorozsma (RS)",
      direction: "HU→RS (flow)",
    },
    kiskundorozsma_2: { name: "Kiskundorozsma 2", direction: "RS→HU (flow)" },
  };
  const d1Auction = (fp: FlowPointName): FlowPointInput["d1"] => {
    const { name, direction } = RBP_POINT[fp];
    const label = RBP_SERBIAN_POINTS.find((p) => p.name === name)?.label ?? name;
    if (rbpQ.isError || rbpFailedPoints.includes(label)) return { status: "unavailable", mcm: null };
    if (!rbpD1Published) return { status: "pending", mcm: null };
    const hits = dailyBk.filter(
      (b) => b.day === deliveryDay && b.point === name && b.direction === direction,
    );
    return hits.length
      ? { status: "booked", mcm: Math.max(...hits.map((b) => b.mcm)) }
      : { status: "none", mcm: null };
  };
  const kkd1D1 = d1Auction("kiskundorozsma_hu");
  const balanceView = importBalance({
    day: deliveryDay,
    demand: expectD1.demand,
    domestic: DOMESTIC_PRODUCTION_MCM,
    storage: expectD1.bdWithdrawal,
    storageBasis:
      bdKnownWithdrawal(deliveryDay) !== null
        ? "reported"
        : expectD1.bdWithdrawal !== null
          ? "inferred"
          : "none",
    huNominated: metNomD1,
    huDayAheadBooked: kkd1D1.status === "booked" ? kkd1D1.mcm : null,
    huDayAheadStatus:
      kkd1D1.status === "unavailable"
        ? "unavailable"
        : kkd1D1.status === "pending"
          ? "pending"
          : "published",
  });

  const DELIVERED_LABEL: Record<string, string> = {
    "hu-rs-kkd1": "HU → RS via KKD1",
    "bg-rs-kalotina": "BG → RS via Kalotina",
    "bg-rs-gastrans": "BG → RS via Gastrans",
  };
  const toDelivered = (r: RouteResult): DeliveredRouteInput => ({
    id: r.route.id,
    label: DELIVERED_LABEL[r.route.id] ?? r.route.short,
    hub: r.route.origin,
    commodity: r.origin?.price ?? null,
    commodityFinal: r.origin?.final ?? true,
    transport: r.transportCost,
    delivered: r.delivered,
    tariffStatus: r.status,
  });
  const landed = (rs: RouteResult[]) => rs.filter((r) => r.route.destination === null);
  const prevArbDay = addDaysISO(arbDay, -1);
  const prevCheapest =
    deliveredRanking(
      prevArbDay,
      landed(computeAll(prevArbDay, arbPrices, fxQ.data?.fx ?? null)).map(toDelivered),
    ).rows.find((r) => r.cheapest)?.id ?? null;
  const deliveredView = deliveredRanking(arbDay, landed(arb).map(toDelivered), {
    day: prevArbDay,
    cheapestId: prevCheapest,
  });

  const hubView = hubBoard(
    HUB_ORDER.map((h) => ({
      hub: h,
      points: (hubs?.[h]?.points ?? [])
        .filter((p) => !!p.date && Number.isFinite(p.price))
        .map((p) => ({ date: p.date as string, price: p.price, final: p.final })),
    })),
    deliveryDay,
  );

  const FLOW_LABEL: Record<FlowPointName, [string, string]> = {
    kireevo: ["Kireevo / Zaječar", "BG→RS"],
    kalotina: ["Kalotina / Dimitrovgrad", "BG→RS"],
    kiskundorozsma_hu: ["Kiskundorozsma 1", "HU→RS"],
    kiskundorozsma_2: ["Kiskundorozsma 2 / Horgoš", "RS→HU"],
  };
  const FLOW_ORDER: FlowPointName[] = [
    "kireevo",
    "kalotina",
    "kiskundorozsma_hu",
    "kiskundorozsma_2",
  ];
  const flowView = flowRows(
    [...points]
      .sort((a, b) => FLOW_ORDER.indexOf(a.point) - FLOW_ORDER.indexOf(b.point))
      .map((p) => {
        const corridor = CORRIDORS.find((c) => c.point === p.point);
        const v = corridor ? values[corridor.id] : undefined;
        return {
          id: p.point,
          label: FLOW_LABEL[p.point][0],
          direction: FLOW_LABEL[p.point][1],
          flow: p.value,
          avg7: p.avg7,
          technical: ok(v?.technical) ? v!.technical! : null,
          booked: ok(v?.booked) ? v!.booked! : null,
          d1: d1Auction(p.point),
        };
      }),
  );

  // Banatski Dvor: estimated stock (model), its week-on-week change and a 7-day trend.
  const bdRows = [...bdHistory, ...balance];
  const bdAt = (day: string) => {
    const st = bdStock(
      bdRows.filter((r) => r.date <= day),
      BANATSKI_DVOR_CAPACITY_MCM,
    );
    return st.to === day ? st.stock : null;
  };
  const bdLast = bdEst.to;
  const bdSpark = bdLast
    ? Array.from({ length: 7 }, (_, k) => bdAt(addDaysISO(bdLast, k - 6))).filter(ok)
    : [];
  const bdWeekAgo = bdLast ? bdAt(addDaysISO(bdLast, -7)) : null;
  const bdSite: StorageSiteView = {
    key: "bd",
    label: "Banatski Dvor",
    date: bdLast,
    stock: bdLast ? bdEst.stock : null,
    pctFull: bdLast ? (bdEst.stock / BANATSKI_DVOR_CAPACITY_MCM) * 100 : null,
    weekChange: bdLast && ok(bdWeekAgo) ? bdEst.stock - bdWeekAgo : null,
    withdrawal: bdEst.rate,
    spark: bdSpark,
    badge: "ESTIMATED",
    source: bdEst.partial ? "model, partial history" : "model",
  };
  const huRows = huStorage.rows.filter((r) => ok(r.total));
  const huLast = huRows.at(-1) ?? null;
  const huWeek = huLast ? huRows.find((r) => r.date === addDaysISO(huLast.date, -7)) : undefined;
  const huSite: StorageSiteView = {
    key: "hu",
    label: "Srbijagas in Hungary",
    date: huLast?.date ?? null,
    stock: huLast?.total ?? null,
    pctFull: null,
    weekChange: huLast && huWeek ? (huLast.total as number) - (huWeek.total as number) : null,
    withdrawal: huLast ? huLast.metOut + (huLast.othersOut ?? 0) : null,
    spark: huRows.slice(-7).map((r) => r.total as number),
    badge: "ESTIMATED",
    source: "ENTSOG allocation",
  };
  const regionalStorage: StorageSiteView[] = storage
    .filter((x) => ["rs", "hu", "bg", "ro", "at", "eu"].includes(x.code) && ok(x.row?.full))
    .map((x) => ({
      key: x.code,
      label: x.label,
      date: x.row!.date,
      stock: null,
      pctFull: x.row!.full,
      weekChange: x.row!.changeWeek,
      withdrawal: null,
      spark: [],
      badge: "ACTUAL" as const,
      source: "AGSI+",
    }));

  const transit = transitView(
    arb
      .filter((r) => r.route.destination !== null)
      .map((r) => ({
        label: r.route.short,
        day: r.deliveryDay,
        spread: r.origin && r.destination ? r.destination.price - r.origin.price : null,
        breakEven: r.breakEven,
        netMargin: r.status === "UNAVAILABLE" ? null : r.netMargin,
        spark: arbA.rows
          .slice(-14)
          .map((x) =>
            r.route.origin === "BGH"
              ? Number(x.ceegex) - Number(x.bgh)
              : Number(x.bgh) - Number(x.ceegex),
          )
          .filter(Number.isFinite),
      })),
  );
  const quality = forecastQuality(
    d1sQ.data?.rows ?? [],
    (day) => netIntoSerbia(flows, balance, day).net,
    flowDay,
  );
  const IMPACT = { high: 0, medium: 1, low: 2 } as const;
  const newsItems = [...(newsQ.data?.items ?? [])]
    .filter((n) => n.impact !== "low")
    .sort((a, b) => IMPACT[a.impact] - IMPACT[b.impact])
    .slice(0, 3)
    .map((n) => ({ title: n.title, source: n.source, link: n.link, implication: n.why }));
  const g2pNow = g2pAhead.find((r) => r.date === today && ok(r.gasBurnMcm)) ?? null;
  const monthlyView = (() => {
    const d = monthlyQ.data;
    if (!d) return null;
    const months = (d.state[d.months[1]]?.done ?? 0) > 0 ? d.months : d.months.slice(0, 1);
    return {
      months: months.map((m) => ({ key: m, label: monthName(m).split(" ")[0].slice(0, 3) })),
      lines: d.lines
        .filter((l: MonthlyBookingLine) => months.some((m) => (l.byMonth[m] ?? 0) > 0))
        .map((l: MonthlyBookingLine) => ({
          label: `${shortPoint(l.point)} ${l.direction.replace(" (flow)", "").replace(" (reverse)", " reverse")} · ${l.tso}`,
          byMonth: Object.fromEntries(months.map((m) => [m, l.byMonth[m] ?? null])),
        })),
    };
  })();
  const critical = [
    ...(rbpFailedPoints.length
      ? [
          `RBP day-ahead results could not be read for ${rbpFailedPoints.join(", ")}; D+1 bookings there are unknown, not zero.`,
        ]
      : []),
    ...(!rbpD1Published && !rbpFailedPoints.length && !rbpQ.isError
      ? [`RBP day-ahead results for ${shortDay(deliveryDay)} were not yet published at send time.`]
      : []),
    ...(flowsQ.isError ? ["ENTSOG physical flows were unavailable at send time."] : []),
  ];
  const brief = assembleBrief({
    today,
    deliveryDay,
    flowDay,
    flowComplete: flowPick.complete,
    demand: demandOut,
    balance: balanceView,
    domestic: DOMESTIC_PRODUCTION_MCM,
    delivered: deliveredView,
    hubs: hubView,
    flows: flowView,
    net,
    storage: { serbian: serbianStorage([bdSite, huSite]), regional: regionalStorage },
    transit,
    quality,
    news: newsItems,
    gasToPower: g2pNow
      ? { day: g2pNow.date, mcm: g2pNow.gasBurnMcm, note: `${g2pNow.kind}, already inside modelled demand` }
      : null,
    monthly: monthlyView,
    critical,
    dataStatus: [
      ...missing.map((m) => `${m} unavailable`),
      ...(awaiting.length ? [`no ${shortDay(deliveryDay)} price yet: ${awaiting.join(", ")}`] : []),
    ],
    model: {
      demand: `temperature-driven model, ${DEFAULT_DEMAND_MODEL}`,
      weather: "Belgrade daily mean temperature",
    },
  });
  const emailImages = {
    demandChart: brief.sections.some((x) => x.id === "demand"),
    map: brief.sections.some((x) => x.id === "flows"),
    // Daily (and monthly) RBP bookings tracker, as on the previous layout: an image under §06.
    bookings: brief.sections.some((x) => x.id === "flows") && !rbpQ.isError,
  };
  const email = renderEmail(brief, {
    dashboardUrl: typeof window !== "undefined" ? `${window.location.origin}/` : null,
    images: emailImages,
  });
  const chartSvg = demandChartSvg(brief.demand);

  // Production runs store today's demand curve once (insert-only) for tomorrow's revisions.
  const vintageRows =
    settled && record && demandOut.rows.some((r) => ok(r.demand)) ? demandOut.rows : null;
  useEffect(() => {
    if (!vintageRows) return;
    saveNewsletterDemandVintage({
      data: {
        token,
        made_on: today,
        model_version: String(DEFAULT_DEMAND_MODEL),
        rows: vintageRows.map((r) => ({
          target_day: r.date,
          demand_mcm: r.demand,
          temperature_c: r.temperature,
        })),
      },
    }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vintageRows !== null, token, today]);

  // Keep today's D+1 expectation for tomorrow's check (the server ignores test dates).
  const d1Save = settled && expectD1.net !== null ? expectD1 : null;
  useEffect(() => {
    if (!d1Save) return;
    saveNewsletterD1Forecast({
      data: {
        token,
        made_on: today,
        forecast_for: d1Save.day,
        net_mcm: d1Save.net!,
        demand_mcm: d1Save.demand,
        temperature_c: d1Save.temperature,
        kkd_booked_mcm: d1Save.kkdBooked,
      },
    }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d1Save?.net, d1Save?.kkdBooked, d1Save?.day, token, today]);

  if (!settled) {
    const done = all.filter((q) => q.isSuccess || q.isError).length;
    return (
      <Shell>
        <Note>
          Preparing today's gas newsletter… ({done}/{all.length})
        </Note>
      </Shell>
    );
  }

  const imageSections = [
    ...(emailImages.demandChart ? [{ id: "demand-chart", n: 1, title: "Demand outlook chart" }] : []),
    ...(emailImages.map ? [{ id: "map-flows", n: 2, title: "Flow map" }] : []),
    ...(emailImages.bookings ? [{ id: "bookings", n: 3, title: "Bookings tracker" }] : []),
  ];
  const metadata = {
    today,
    deliveryDay,
    flowDay,
    // Sections the sender screenshots: only the two images the email embeds.
    sections: imageSections,
    summary: brief.signals.map((x) => x.text),
    awaiting,
    waitFor: [
      ...(rbpD1Published
        ? []
        : rbpFailedPoints.length
          ? [`RBP day-ahead read failed for ${rbpFailedPoints.join(", ")}`]
          : ["RBP day-ahead auction results for D+1"]),
      // Third Monday (from the date, not the response): the next month's monthly auction
      // results (~17:00 CET) must be confirmed final too, also when RBP cannot be read.
      ...(monthlyAuctionDay && !monthlyQ.data?.nextMonthFinal
        ? [`RBP monthly auction results for ${monthName(addMonths(today.slice(0, 7), 1))}`]
        : []),
    ],
    rbpWarnings: [...(rbpQ.data?.warnings ?? []), ...(monthlyQ.data?.warnings ?? [])],
    missing,
    netIntoSerbia: net.net,
    netIntoSerbiaD1: expectD1.net,
    ttf: ttfHeadline?.price ?? null,
    brief,
    email: {
      subject: brief.subject,
      preheader: brief.preheader,
      html: email.html,
      text: email.text,
      images: imageSections.map((x) => x.id),
    },
  };
  // Browser view: the email itself, with the chart inlined and the map shown live below.
  const browserHtml = email.html
    .replace(
      'src="cid:demand-chart"',
      `src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(chartSvg)}"`,
    )
    .replace(/<img src="cid:map-flows"[^>]*>/, "");

  return (
    <Shell ready>
      <span hidden data-newsletter-metadata={JSON.stringify(metadata)} />
      <iframe
        title={brief.subject}
        srcDoc={browserHtml}
        className="block w-full rounded-lg border-0"
        style={{ height: frameHeight }}
        onLoad={(ev) => {
          const doc = ev.currentTarget.contentDocument;
          if (doc) setFrameHeight(doc.documentElement.scrollHeight + 8);
        }}
      />
      <p className="px-1 text-[12px] text-muted-foreground">Images embedded in the email</p>
      {/* Screenshotted by the sender at 2x; fixed widths match the email layout. */}
      <div
        data-shot="demand-chart"
        className="w-[688px] max-w-full"
        dangerouslySetInnerHTML={{ __html: chartSvg }}
      />
      <section
        data-shot="map-flows"
        className="pointer-events-none w-[560px] max-w-full overflow-hidden rounded-lg border bg-[#111B25]"
      >
        <BalkanFlowMap
          values={values}
          selected={null}
          onSelect={noop}
          layers={MAP_LAYERS}
          colorFor={colorFor}
          formatValue={(v) => Math.abs(v).toFixed(1)}
          describe={nothing}
          countryBadges={countryBadges}
          netBadges={netBadges}
          initialView={{ k: 1.45, x: 150, y: 90 }}
        />
      </section>
      {emailImages.bookings && (
        <section data-shot="bookings" className="w-[688px] max-w-full rounded-lg border bg-card p-3">
          <DailyBookingsTable
            bookings={dailyBk}
            days={bookingDays}
            today={today}
            deliveryDay={deliveryDay}
            unavailable={rbpQ.isError}
            failedPoints={rbpFailedPoints}
          />
          {rbpQ.data && !rbpQ.data.allocationPublished && (
            <p className="mt-2 text-[11px] text-muted-foreground">
              RBP published no allocation figures for the closed auctions in this window.
            </p>
          )}
          {monthlyQ.data && (
            <MonthlyBookingsTable
              lines={monthlyQ.data.lines}
              months={monthlyQ.data.months}
              nextMonthOut={monthlyQ.data.state[monthlyQ.data.months[1]]?.done > 0}
              auctionDay={monthlyQ.data.auctionDay}
              unreadable={monthlyQ.data.warnings.length > 0}
            />
          )}
        </section>
      )}
    </Shell>
  );
}

function latestPricePoint(h: HubPrices | undefined) {
  const list = (h?.points ?? [])
    .filter((p) => p.date)
    .sort((a, b) => a.date!.localeCompare(b.date!));
  return list.at(-1) ?? null;
}

function buildCountryBadges(hubs: Record<HubId, HubPrices> | null): Record<string, CountryBadge> {
  const out: Record<string, CountryBadge> = {};
  for (const [country, pricing] of Object.entries(COUNTRY_PRICING)) {
    const own = pricing.hub ? latestPricePoint(hubs?.[pricing.hub]) : null;
    if (pricing.hub && own) {
      out[country] = { text: `${pricing.hub} ${own.price.toFixed(2)}`, tone: "price" };
      continue;
    }
    const ref = (pricing.reference ?? [])
      .map((id) => ({ id, p: latestPricePoint(hubs?.[id]) }))
      .find((r) => r.p);
    out[country] = ref?.p
      ? { text: `ref ${ref.id} ${ref.p.price.toFixed(2)}`, tone: "ref" }
      : { text: pricing.hub ? `${pricing.hub} · no feed` : "no hub", tone: "none" };
  }
  return out;
}

type PipeHistory = Array<{ date: string; values: ReturnType<typeof buildLinkValues> }>;

/** "2027-01" → "January 2027". */
function monthName(month: string) {
  return new Date(`${month}-01T12:00:00Z`).toLocaleString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

type BalanceRows = ReturnType<typeof buildBalance>;

/** Order rows by point, flow before reverse, so the same line is always in the same place. */
const BOOKING_POINT_ORDER = ["Kireevo", "Kiskundorozsma 2", "Kalotina", "Kiskundorozsma 1"];
// Sides in flow order within a point: BG exit before Gastrans/Transportgas entry, Gastrans
// exit before FGSZ entry at KKD2, FGSZ exit before Transportgas entry at KKD1.
const BOOKING_TSO_ORDER = ["Bulgartransgaz", "Gastrans", "FGSZ", "Transportgas Srbija"];

function DailyBookingsTable({
  bookings,
  days,
  today,
  deliveryDay,
  unavailable,
  failedPoints = [],
}: {
  bookings: ReturnType<typeof pickDailyBookings>;
  days: string[];
  today: string;
  deliveryDay: string;
  unavailable: boolean;
  /** Points RBP could not be read for: their empty cells mean "unknown", not "no booking". */
  failedPoints?: string[];
}) {
  if (unavailable) return null;
  type Line = {
    key: string;
    tso: string;
    side: string | null;
    point: string;
    direction: string;
    reverse: boolean;
  };
  const lines = new Map<string, Line>();
  // Every point's flow direction, both sides, is listed even when nothing was booked.
  for (const f of BOOKING_TRACKER_LINES) {
    const key = `${f.tso}|${f.point}|${f.direction}`;
    lines.set(key, {
      key,
      tso: f.tso,
      side: bookingSide(f.tso, f.point),
      point: shortPoint(f.point),
      direction: f.direction,
      reverse: false,
    });
  }
  for (const b of bookings) {
    const key = `${b.tso}|${b.point}|${b.direction}`;
    if (!lines.has(key))
      lines.set(key, {
        key,
        tso: b.tso,
        side: bookingSide(b.tso as RbpTsoGroup, b.point),
        point: shortPoint(b.point),
        direction: b.direction,
        reverse: b.reverse,
      });
  }
  const rank = (l: Line) => {
    const i = BOOKING_POINT_ORDER.findIndex((p) => l.point.startsWith(p));
    return i < 0 ? BOOKING_POINT_ORDER.length : i;
  };
  const rows = [...lines.values()].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      Number(a.reverse) - Number(b.reverse) ||
      BOOKING_TSO_ORDER.indexOf(a.tso) - BOOKING_TSO_ORDER.indexOf(b.tso) ||
      a.key.localeCompare(b.key),
  );
  const cell = new Map(bookings.map((b) => [`${b.tso}|${b.point}|${b.direction}|${b.day}`, b.mcm]));
  const value = (l: Line, d: string) => cell.get(`${l.key}|${d}`) ?? null;
  const max = Math.max(0.01, ...bookings.map((b) => b.mcm));
  const totals = bookingTotals(bookings, days);
  return (
    <div className="mt-4">
      <div className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
        Daily bookings tracker (RBP day-ahead) · Serbian points, both sides · mcm/d
      </div>
      {failedPoints.length > 0 && (
        <p className="mt-1 text-[12px] font-medium text-amber-500">
          RBP could not be read for {failedPoints.join(", ")}: day-ahead bookings there are unknown,
          not zero.
        </p>
      )}
      {bookings.length === 0 && failedPoints.length === 0 && (
        <p className="mt-1 text-[12px] text-muted-foreground">
          No daily booking on RBP in the last {days.length - 1} days or for {shortDay(deliveryDay)}{" "}
          (flow or reverse).
        </p>
      )}
      {rows.length > 0 && (
        <table className="mt-1 w-full table-fixed text-[12px]">
          <thead className="text-[10px] tracking-wide text-muted-foreground uppercase">
            <tr>
              <th className="w-[26%] py-1 text-left">Point · direction</th>
              {days.map((d) => (
                <th
                  key={d}
                  className={`py-1 text-right ${d === deliveryDay ? "text-primary" : ""}`}
                >
                  {shortDay(d)}
                  {d === today ? " ·T" : d === deliveryDay ? " ·D+1" : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="num">
            {rows.map((l) => (
              <tr key={l.key} className="border-t">
                <td className="py-1.5 pr-2 leading-tight">
                  <span className="font-medium">{l.point}</span>{" "}
                  <span style={{ color: l.reverse ? "#c77dff" : "#1e8fff" }}>
                    {l.direction.replace(" (flow)", "").replace(" (reverse)", " ↩")}
                  </span>
                  <div className="text-[10px] text-muted-foreground">
                    {l.tso}
                    {l.side ? ` · ${l.side} side` : ""}
                  </div>
                </td>
                {days.map((d) => {
                  const v = value(l, d);
                  const pct = v === null ? 0 : Math.max(6, (v / max) * 100);
                  const color = l.reverse ? "199,125,255" : "30,143,255";
                  return (
                    <td
                      key={d}
                      className="px-0.5 py-1.5 text-right"
                      style={{
                        backgroundImage:
                          v === null
                            ? undefined
                            : `linear-gradient(to top, rgba(${color},0.55) ${pct}%, transparent ${pct}%)`,
                      }}
                    >
                      {v === null ? <span className="text-muted-foreground/50">·</span> : n2(v)}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr className="border-t font-semibold">
              <td className="py-1.5 leading-tight">
                Total booked
                <div className="text-[10px] font-normal text-muted-foreground">
                  each point once, larger side
                </div>
              </td>
              {totals.map((t, i) => (
                <td key={days[i]} className="px-0.5 py-1.5 text-right">
                  {t > 0 ? n2(t) : "·"}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      )}
      <p className="mt-1 text-[11px] text-muted-foreground">
        Blue = flow direction, purple ↩ = reverse. Column fill height is the booked volume on one
        common scale; · = no daily booking. Each border has two sides sold in separate RBP auctions
        (BG side by Bulgartransgaz, HU side by FGSZ, RS side by Gastrans or Transportgas Srbija): a
        bundled product shows the same volume on both, capacity bought on one side only shows on
        that side. The total counts each point and direction once (the larger side). Closed
        day-ahead auctions with a published allocation; within-day auctions and long-term contracts
        outside RBP are not included. The newsletter is sent once all D+1 day-ahead results are
        final.
      </p>
    </div>
  );
}

/**
 * Capacity booked in RBP Monthly auctions, current and next month, both sides. Only borders
 * with a booking are listed; the next month's column appears once its auction has closed
 * (third Monday, ~17:00 CET).
 */
function MonthlyBookingsTable({
  lines,
  months,
  nextMonthOut,
  auctionDay,
  unreadable,
}: {
  lines: MonthlyBookingLine[];
  months: string[];
  nextMonthOut: boolean;
  auctionDay: boolean;
  unreadable: boolean;
}) {
  const shown = nextMonthOut ? months : months.slice(0, 1);
  const latest = shown[shown.length - 1];
  const rank = (l: MonthlyBookingLine) => {
    const i = BOOKING_POINT_ORDER.findIndex((p) => shortPoint(l.point).startsWith(p));
    return i < 0 ? BOOKING_POINT_ORDER.length : i;
  };
  const rows = lines
    .filter((l) => shown.some((m) => (l.byMonth[m] ?? 0) > 0))
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        a.point.localeCompare(b.point) ||
        Number(a.reverse) - Number(b.reverse) ||
        BOOKING_TSO_ORDER.indexOf(a.tso) - BOOKING_TSO_ORDER.indexOf(b.tso),
    );
  const max = Math.max(0.01, ...rows.flatMap((l) => shown.map((m) => l.byMonth[m] ?? 0)));
  return (
    <div className="mt-5">
      <div className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
        Monthly bookings (RBP monthly auctions) · Serbian points, both sides · mcm/d
      </div>
      {unreadable && (
        <p className="mt-1 text-[12px] font-medium text-amber-500">
          RBP could not be read for every point: monthly bookings may be incomplete.
        </p>
      )}
      {rows.length === 0 ? (
        <p className="mt-1 text-[12px] text-muted-foreground">
          No capacity booked in RBP monthly auctions for {shown.map(monthName).join(" or ")}.
        </p>
      ) : (
        <table className="mt-1 w-full table-fixed text-[12px]">
          <thead className="text-[10px] tracking-wide text-muted-foreground uppercase">
            <tr>
              <th className="w-[40%] py-1 text-left">Point · direction</th>
              {shown.map((m) => (
                <th key={m} className={`py-1 text-right ${m === latest ? "text-foreground" : ""}`}>
                  {monthName(m)}
                </th>
              ))}
              <th className="py-1 text-right">Premium {monthName(latest).split(" ")[0]}</th>
            </tr>
          </thead>
          <tbody className="num">
            {rows.map((l) => {
              const color = l.reverse ? "199,125,255" : "30,143,255";
              const prem = l.premiumByMonth[latest];
              return (
                <tr key={`${l.point}|${l.direction}|${l.tso}`} className="border-t">
                  <td className="py-1.5 pr-2 leading-tight">
                    <span className="font-medium">{shortPoint(l.point)}</span>{" "}
                    <span style={{ color: l.reverse ? "#c77dff" : "#1e8fff" }}>
                      {l.direction.replace(" (flow)", "").replace(" (reverse)", " ↩")}
                    </span>
                    <div className="text-[10px] text-muted-foreground">
                      {l.tso}
                      {l.side ? ` · ${l.side} side` : ""}
                    </div>
                  </td>
                  {shown.map((m) => {
                    const v = l.byMonth[m] ?? 0;
                    const pct = (v / max) * 100;
                    return (
                      <td
                        key={m}
                        className="px-0.5 py-1.5 text-right font-medium"
                        style={{
                          backgroundImage:
                            v > 0
                              ? `linear-gradient(to right, transparent ${100 - Math.max(6, pct)}%, rgba(${color},0.45) ${100 - Math.max(6, pct)}%)`
                              : undefined,
                        }}
                      >
                        {v > 0 ? n2(v) : <span className="text-muted-foreground/50">·</span>}
                      </td>
                    );
                  })}
                  <td className="py-1.5 text-right">
                    {prem == null || !(l.byMonth[latest] > 0)
                      ? "·"
                      : prem === 0
                        ? "at reserve"
                        : `+${prem.toFixed(1)}%`}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <p className="mt-1 text-[11px] text-muted-foreground">
        Capacity allocated in RBP monthly auctions, in force for the whole month; only borders with
        a booking are listed. The next month is auctioned on the third Monday (results ~17:00 CET)
        {auctionDay && !nextMonthOut ? ", not yet published" : ""}. Each side of a border is its
        own auction: a bundled product appears on both sides with the same volume. Premium =
        clearing price over reserve price.
      </p>
    </div>
  );
}
