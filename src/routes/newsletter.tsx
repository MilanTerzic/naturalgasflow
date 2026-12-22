import { createFileRoute } from "@tanstack/react-router";
import { pageMetadata } from "@/lib/page-metadata";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  BalkanFlowMap,
  type CountryBadge,
  type MapLayers,
} from "@/components/region/BalkanFlowMap";
import { BANATSKI_DVOR_CAPACITY_MCM, HuStoragePanel } from "@/components/dashboard/HuStorageChart";
import { NewsletterArbAnalytics } from "@/components/arbitrage/NewsletterArbAnalytics";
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
  bookingTracker,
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

import { Area, Bar, CartesianGrid, Cell, ComposedChart, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { CORRIDOR_BY_ID } from "@/lib/region/registry";
import { recentMean, type GasToPowerAhead, type GasToPowerRow } from "@/lib/gas/gas-to-power";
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
    // A point RBP could not be read for is named, so a missing border is never read as "none".
    const incomplete = RBP_SERBIAN_POINTS.filter((p) =>
      d.warnings.some((w) => w.startsWith(`RBP ${p.name} `)),
    ).map((p) => p.label);
    return {
      incomplete: d.warnings.length ? (incomplete.length ? incomplete : ["some points"]) : undefined,
      months: months.map((m) => ({ key: m, label: monthName(m).split(" ")[0].slice(0, 3) })),
      lines: d.lines
        .filter((l: MonthlyBookingLine) => months.some((m) => (l.byMonth[m] ?? 0) > 0))
        // Same row order as the daily tracker: by point, flow before reverse, sides in flow order.
        .sort((a: MonthlyBookingLine, b: MonthlyBookingLine) => {
          const rank = (p: string) => {
            const i = BOOKING_POINT_ORDER.findIndex((x) => shortPoint(p).startsWith(x));
            return i < 0 ? BOOKING_POINT_ORDER.length : i;
          };
          return (
            rank(a.point) - rank(b.point) ||
            Number(a.reverse) - Number(b.reverse) ||
            BOOKING_TSO_ORDER.indexOf(a.tso) - BOOKING_TSO_ORDER.indexOf(b.tso)
          );
        })
        .map((l: MonthlyBookingLine) => ({
          label: `${shortPoint(l.point)} ${l.direction.replace(" (flow)", "").replace(" (reverse)", " ↩")}`,
          sub: `${l.tso}${l.side ? ` · ${l.side} side` : ""}`,
          reverse: l.reverse,
          byMonth: Object.fromEntries(months.map((m) => [m, l.byMonth[m] ?? null])),
          premium: l.premiumByMonth[months[months.length - 1]] ?? null,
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
  const tracker = rbpQ.isError
    ? null
    : bookingTracker({
        days: bookingDays,
        today,
        deliveryDay,
        d1Status: rbpFailedPoints.length ? "unavailable" : rbpD1Published ? "published" : "pending",
        failed: rbpFailedPoints,
        defaults: BOOKING_TRACKER_LINES,
        bookings: dailyBk,
        shortPoint,
        sideOf: (tso, point) => bookingSide(tso as RbpTsoGroup, point),
        pointOrder: BOOKING_POINT_ORDER,
        tsoOrder: BOOKING_TSO_ORDER,
      });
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
    tracker,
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
  };
  // Chart screenshots from the previous layout, each placed in its section of the new email.
  const visible = (id: string) => brief.sections.some((x) => x.id === id);
  const chartShots = {
    balance: visible("balance") && balance.length > 0
      ? [{ id: "balance-supply", alt: "Serbian supply by source and modelled demand, mcm/d, with source composition" }]
      : [],
    flows: visible("flows")
      ? [
          ...(pastFlows.length ? [{ id: "flows-trend", alt: "Serbian border point flows, last 14 gas days, and largest regional corridors" }] : []),
          { id: "capacity", alt: "Firm technical vs booked capacity and flow per corridor, with RBP allocations" },
        ]
      : [],
    storage: huStorage.rows.length && visible("storage")
      ? [{ id: "hu-storage", alt: "Srbijagas storage in Hungary and Banatski Dvor, daily and cumulative withdrawal" }]
      : [],
    hubs: visible("hubs") && priceChart.length > 1
      ? [{ id: "prices-chart", alt: "Day-ahead hub prices, last 30 days, €/MWh" }]
      : [],
    arbitrage: visible("arbitrage") && digest
      ? [{ id: "arbitrage-analytics", alt: "CEEGEX − BGH spread vs transport break-even, 90 days and 7-day outlook" }]
      : [],
    news: visible("news") && !(g2pQ.isError || g2pQ.data?.error)
      ? [{ id: "gas-to-power", alt: "Estimated gas burn of Serbian gas-fired plants, mcm/d" }]
      : [],
  };
  const email = renderEmail(brief, {
    dashboardUrl: typeof window !== "undefined" ? `${window.location.origin}/` : null,
    images: emailImages,
    extraImages: chartShots,
  });
  const shotIds = new Set(Object.values(chartShots).flat().map((x) => x.id));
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
    ...Object.values(chartShots)
      .flat()
      .map((x, k) => ({ id: x.id, n: 3 + k, title: x.alt })),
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
          initialView={{ k: 1.7, x: 165, y: 115 }}
        />
      </section>
      {shotIds.has("balance-supply") && (
        <section data-shot="balance-supply" className={SHOT}>
          <ShotTitle>Supply by source and modelled demand · mcm/d</ShotTitle>
          <div className="h-[260px]">
            <BalanceChart balance={balance} today={today} nominations={nomByDay} />
          </div>
          <NominationGaps balance={balance} nominations={nomByDay} />
          <SourceMixTable balance={balance} nominations={nomByDay} maxDay={flowDay} />
        </section>
      )}
      {shotIds.has("flows-trend") && (
        <section data-shot="flows-trend" className={SHOT}>
          <ShotTitle>Serbian border points, last 14 gas days · mcm/d</ShotTitle>
          <div className="h-[220px]">
            <FlowTrend flows={pastFlows} />
          </div>
          <RegionalMovers values={values} regional={regional} flowDay={flowDay} />
        </section>
      )}
      {shotIds.has("capacity") && (
        <section data-shot="capacity" className={SHOT}>
          <ShotTitle>
            Capacity: firm technical vs booked (ENTSOG), gas day {flowDay ?? "—"} · RBP allocations ·
            mcm/d
          </ShotTitle>
          <CapacityTable
            values={values}
            rbp={rbpQ.data?.points ?? []}
            today={today}
            deliveryDay={deliveryDay}
            history={pipeHistory}
          />
          <p className="mt-2 text-[11px] text-muted-foreground">
            Pipe = last {pipeHistory.length} gas days: filled area = flow, pipe height = firm
            technical capacity (dashed line where technical changed).
          </p>
        </section>
      )}
      {shotIds.has("hu-storage") && (
        <section data-shot="hu-storage" className={SHOT}>
          <ShotTitle>Srbijagas storage: Hungary and Banatski Dvor (estimated)</ShotTitle>
          <HuStoragePanel rows={huStorage.rows} height={240} bd={bdEst} />
        </section>
      )}
      {shotIds.has("prices-chart") && (
        <section data-shot="prices-chart" className={SHOT}>
          <ShotTitle>Day-ahead hub prices, last 30 days · €/MWh</ShotTitle>
          <div className="h-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={priceChart} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="date" tick={AXIS} tickFormatter={shortDay} minTickGap={24} />
                <YAxis tick={AXIS} width={40} domain={["auto", "auto"]} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {HUB_ORDER.map((h) => (
                  <Line
                    key={h}
                    dataKey={h}
                    name={h}
                    stroke={HUB_COLORS[h]}
                    strokeWidth={h === "TTF" ? 2.5 : 1.8}
                    dot={false}
                    connectNulls
                    isAnimationActive={false}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}
      {shotIds.has("arbitrage-analytics") && digest && (
        <section data-shot="arbitrage-analytics" className={SHOT}>
          <ShotTitle>HU ↔ BG arbitrage: CEEGEX − BGH spread vs break-even · €/MWh</ShotTitle>
          <NewsletterArbAnalytics
            digest={digest}
            rows={arbA.rows}
            drivers={spreadBundle?.report ?? []}
          />
        </section>
      )}
      {shotIds.has("gas-to-power") && (
        <section data-shot="gas-to-power" className={SHOT}>
          <ShotTitle>Gas-to-power: estimated gas burn, mcm/d (already inside modelled demand)</ShotTitle>
          <GasToPowerBlock rows={g2pRows} ahead={g2pAhead} balance={balance} />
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

/** "2027-01" → "January 2027". */
function monthName(month: string) {
  return new Date(`${month}-01T12:00:00Z`).toLocaleString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Order rows by point, flow before reverse, so the same line is always in the same place. */
const BOOKING_POINT_ORDER = ["Kireevo", "Kiskundorozsma 2", "Kalotina", "Kiskundorozsma 1"];
// Sides in flow order within a point: BG exit before Gastrans/Transportgas entry, Gastrans
// exit before FGSZ entry at KKD2, FGSZ exit before Transportgas entry at KKD1.
const BOOKING_TSO_ORDER = ["Bulgartransgaz", "Gastrans", "FGSZ", "Transportgas Srbija"];

const HUB_COLORS: Record<string, string> = {
  TTF: "#94a3b8",
  CEGH: "#5fc4e8",
  BGH: "#2fb38f",
  CEEGEX: "#e5a13a",
  HENEX: "#c060d0",
  BRM: "#e06464",
};

const POINT_LABEL: Record<FlowPointName, string> = {
  kalotina: "Kalotina / Dimitrovgrad (BG→RS)",
  kireevo: "Kireevo / Zaječar (BG→RS)",
  kiskundorozsma_hu: "Kiskundorozsma (HU→RS)",
  kiskundorozsma_2: "Kiskundorozsma 2 / Horgoš (RS→HU)",
};

const AXIS = { fontSize: 12, fill: "#9aa7b4" };

const GRID = "rgba(255,255,255,0.08)";

const signed = (v: number | null | undefined, digits = 1) =>
  ok(v) ? `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(digits)}` : "—";

const pct = (v: number | null | undefined) => (ok(v) ? `${Math.round(v)}%` : "—");

function FlowTrend({
  flows,
}: {
  flows: Array<
    { date: string } & Record<FlowPointName, number> & {
        published_points?: FlowPointName[];
        point_source?: Partial<Record<FlowPointName, string>>;
      }
  >;
}) {
  const data = flows.map((r) => {
    const row: Record<string, number | string | null> = { date: r.date };
    for (const p of Object.keys(POINT_LABEL) as FlowPointName[]) {
      row[p] =
        r.point_source?.[p] === "physical_flow" ||
        (!r.point_source && (!r.published_points || r.published_points.includes(p)))
          ? r[p]
          : null;
    }
    return row;
  });
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={GRID} vertical={false} />
        <XAxis dataKey="date" tick={AXIS} tickFormatter={shortDay} minTickGap={24} />
        <YAxis tick={AXIS} width={40} />
        <Legend
          wrapperStyle={{ fontSize: 12 }}
          formatter={(v: string) => POINT_LABEL[v as FlowPointName] ?? v}
        />
        {(Object.keys(POINT_LABEL) as FlowPointName[]).map((p) => (
          <Line
            key={p}
            dataKey={p}
            stroke={POINT_COLORS[p]}
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

function RegionalMovers({
  values,
  regional,
  flowDay,
}: {
  values: ReturnType<typeof buildLinkValues>;
  regional: Record<string, { days: Array<{ date: string; net: number | null }> }> | null;
  flowDay: string | null;
}) {
  if (!regional || !flowDay) return null;
  const from = addDaysISO(flowDay, -7);
  const rows = CORRIDORS.filter((c) => c.group === "regional")
    .map((c) => {
      const v = values[c.id]?.value ?? null;
      const hist = (regional[c.id]?.days ?? [])
        .filter((d) => d.date >= from && d.date < flowDay && d.net !== null)
        .map((d) => d.net as number);
      const avg = hist.length ? hist.reduce((a, b) => a + b, 0) / hist.length : null;
      return { c, v, avg, change: ok(v) && ok(avg) ? v - avg : null };
    })
    .filter((r) => ok(r.v))
    .sort((a, b) => Math.abs(b.v!) - Math.abs(a.v!))
    .slice(0, 10);
  if (!rows.length) return null;
  return (
    <div className="mt-4">
      <h3 className="text-[12px] font-semibold tracking-wide text-muted-foreground uppercase">
        Largest regional corridors · same gas day
      </h3>
      <table className="mt-1 w-full text-[13px]">
        <tbody className="num">
          {rows.map((r) => (
            <tr key={r.c.id} className="border-t">
              <td className="py-1">
                {r.c.name}{" "}
                <span className="text-[11px] text-muted-foreground">
                  {r.v! < 0 ? `${r.c.to}→${r.c.from}` : `${r.c.from}→${r.c.to}`}
                </span>
              </td>
              <td className="py-1 text-right font-semibold">{n2(Math.abs(r.v!))}</td>
              <td className="py-1 text-right text-muted-foreground">
                avg {n2(ok(r.avg) ? Math.abs(r.avg) : null)}
              </td>
              <td className={`py-1 text-right ${tone(r.change)}`}>{signed(r.change, 2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type PipeHistory = Array<{ date: string; values: ReturnType<typeof buildLinkValues> }>;

/** Flow vs technical history of one corridor, for FlowPipe. */
function pipePoints(history: PipeHistory, id: string) {
  return history.map((h) => {
    const hv = h.values[id];
    return {
      date: h.date,
      flow: ok(hv?.value) ? Math.abs(hv!.value!) : null,
      technical: ok(hv?.technical) ? hv!.technical! : null,
    };
  });
}

/** Small pipe: flow as a filled area inside a tube whose height is technical capacity. */
function FlowPipe({
  points,
  width = 96,
}: {
  points: Array<{ date: string; flow: number | null; technical: number | null }>;
  width?: number;
}) {
  const known = points.filter((p) => p.flow != null || p.technical != null);
  if (!known.length) return <span className="text-[11px] text-muted-foreground">—</span>;
  const max = Math.max(...known.map((p) => Math.max(p.flow ?? 0, p.technical ?? 0)), 0.01);
  const techs = known.map((p) => p.technical).filter((t): t is number => t != null);
  const techVaries = techs.length > 1 && Math.max(...techs) - Math.min(...techs) > max * 0.02;
  const last = known[known.length - 1];
  const util = last.flow != null && last.technical ? last.flow / last.technical : null;
  const color =
    util == null ? "#64748b" : util >= 0.9 ? "#ef4444" : util >= 0.6 ? "#f59e0b" : "#22c55e";
  return (
    <div
      className="relative h-[18px] overflow-hidden rounded-full border border-slate-500/70 bg-slate-800/60"
      style={{ width }}
      title={`${known[0].date} → ${last.date}`}
    >
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={known} margin={{ top: 1, right: 0, bottom: 0, left: 0 }}>
          <YAxis hide domain={[0, max]} />
          <XAxis hide dataKey="date" />
          <Area
            type="monotone"
            dataKey="flow"
            stroke={color}
            strokeWidth={1}
            fill={color}
            fillOpacity={0.55}
            isAnimationActive={false}
            connectNulls={false}
          />
          {techVaries && (
            <Line
              type="stepAfter"
              dataKey="technical"
              stroke="#e2e8f0"
              strokeWidth={1}
              strokeDasharray="2 2"
              dot={false}
              isAnimationActive={false}
            />
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function CapacityTable({
  values,
  rbp,
  today,
  deliveryDay,
  history,
}: {
  values: ReturnType<typeof buildLinkValues>;
  rbp: Array<{
    corridor: string | null;
    label: string;
    days: Array<{ date: string; total: number; byProduct: Partial<Record<string, number>> }>;
  }>;
  today: string;
  deliveryDay: string;
  history: Array<{ date: string; values: ReturnType<typeof buildLinkValues> }>;
}) {
  const rbpFor = (id: string, date: string) => {
    const days = rbp
      .filter((p) => p.corridor === id)
      .flatMap((p) => p.days.filter((d) => d.date === date));
    // A day with no allocation in force is "nothing published", not a booked zero.
    const published = days.filter((d) => Object.keys(d.byProduct).length > 0);
    return published.length ? published.reduce((s, d) => s + d.total, 0) : null;
  };
  const ids = [
    ...CORRIDORS.filter((c) => c.group === "serbia" || c.group === "model").map((c) => c.id),
    ...CORRIDORS.filter((c) => c.group === "regional" && values[c.id]?.technical != null).map(
      (c) => c.id,
    ),
  ];
  const rows = ids
    .map((id) => ({ c: CORRIDOR_BY_ID[id], v: values[id] }))
    .filter((r) => r.c && (r.v?.technical != null || r.c.group === "serbia"));
  return (
    <table className="w-full text-[13px]">
      <thead className="text-left text-[11px] tracking-wide whitespace-nowrap text-muted-foreground uppercase">
        <tr className="text-[10px]">
          <th />
          <th />
          <th colSpan={4} className="border-b border-border/60 pb-0.5 pl-3 text-center">
            ENTSOG · mcm/d
          </th>
          <th colSpan={2} className="border-b border-border/60 pb-0.5 pl-3 text-center">
            RBP allocated
          </th>
        </tr>
        <tr>
          <th className="py-1">Corridor</th>
          <th className="px-2 py-1">Flow vs tech.</th>
          <th className="py-1 pl-3 text-right">Flow</th>
          <th className="py-1 pl-3 text-right">Tech.</th>
          <th className="py-1 pl-3 text-right">Booked</th>
          <th className="py-1 pl-3 text-right">Bkd %</th>
          <th className="py-1 pl-3 text-right">{shortDay(today)}</th>
          <th className="py-1 pl-3 text-right">{shortDay(deliveryDay)}</th>
        </tr>
      </thead>
      <tbody className="num">
        {rows.map(({ c, v }) => {
          const bookedPct =
            ok(v?.booked) && ok(v?.technical) && v!.technical! > 0
              ? (v!.booked! / v!.technical!) * 100
              : null;
          return (
            <tr
              key={c.id}
              className={`border-t ${c.group === "serbia" ? "" : "text-muted-foreground"}`}
            >
              <td className="py-1.5">
                <span className={c.group === "serbia" ? "text-foreground" : ""}>{c.name}</span>
                {(v?.capacityRef || v?.capacityDate) && (
                  <span className="ml-1 text-[10px] text-muted-foreground">
                    {v.capacityRef ? "(GY ref)" : `(cap. ${shortDay(v.capacityDate!)})`}
                  </span>
                )}
              </td>
              <td className="px-2 py-1.5">
                <FlowPipe points={pipePoints(history, c.id)} />
              </td>
              <td className="py-1.5 pl-3 text-right">
                {n2(ok(v?.value) ? Math.abs(v!.value!) : null)}
              </td>
              <td className="py-1.5 pl-3 text-right">{n2(v?.technical)}</td>
              <td className="py-1.5 pl-3 text-right">{n2(v?.booked)}</td>
              <td className="py-1.5 pl-3 text-right">{pct(bookedPct)}</td>
              <td className="py-1.5 pl-3 text-right">{n2(rbpFor(c.id, today))}</td>
              <td className="py-1.5 pl-3 text-right">{n2(rbpFor(c.id, deliveryDay))}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

type BalanceRows = ReturnType<typeof buildBalance>;

const SOURCE_SERIES = [
  { key: "domestic", name: "Domestic production", color: "#5f86a8" },
  { key: "bd", name: "Banatski Dvor withdrawal", color: "#e0a33a" },
  { key: "ru", name: "RU gas (BG route: Kireevo net + Kalotina)", color: PALETTE.bgImport },
  { key: "huOthers", name: "HU storage · Others", color: PALETTE.huOthers },
  { key: "huMet", name: "HU storage · MET", color: PALETTE.huMet },
  { key: "system", name: "System gas (linepack / balancing)", color: "#94a3b8" },
] as const;

/** Supply by source for one gas day; null when the day has no complete allocation supply. */
function sourceMix(b: BalanceRows[number], nominations: Map<string, number>) {
  // The balancing residual needs a demand estimate too (temperature); otherwise skip the day.
  if (!(b.balance_available ?? b.supply_available) || b.is_forecast) return null;
  const hu = splitHungaryEntry(b.kiskundorozsma_entry_mcm, nominations.get(b.date) ?? null);
  return {
    domestic: b.domestic_production_mcm,
    ru: b.imports_from_bulgaria_available_mcm + b.kalotina_entry_mcm,
    huMet: hu.metMcm ?? 0,
    huOthers: hu.othersMcm ?? 0,
    // Model demand − metered sources (buildBalance): Banatski Dvor at the reported rate where
    // there is one, else the whole deficit (max 5 mcm/d); the rest is system gas.
    bd: b.storage_withdrawal_mcm,
    system: b.system_gas_mcm ?? 0,
    injection: b.storage_injection_mcm,
  };
}

function BalanceChart({
  balance,
  today,
  nominations,
}: {
  balance: BalanceRows;
  today: string;
  nominations: Map<string, number>;
}) {
  const data = balance.map((b) => {
    const hasTemp = ok(b.avg_temperature_c ?? b.temperature_c);
    const mix = sourceMix(b, nominations);
    return {
      date: b.date,
      domestic: mix?.domestic ?? null,
      ru: mix?.ru ?? null,
      huMet: mix?.huMet ?? null,
      huOthers: mix?.huOthers ?? null,
      bd: mix?.bd ?? null,
      // System gas (linepack / balancing) has its own area; without it the stack understated supply.
      system: mix?.system ?? null,
      demandActual: b.is_forecast || !hasTemp ? null : b.demand_mcm,
      demandForecast: hasTemp && (b.is_forecast || b.date === today) ? b.demand_mcm : null,
      temp: b.avg_temperature_c ?? b.temperature_c,
    };
  });
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={GRID} vertical={false} />
        <XAxis dataKey="date" tick={AXIS} tickFormatter={shortDay} minTickGap={20} />
        <YAxis yAxisId="m" tick={AXIS} width={36} />
        <YAxis yAxisId="t" orientation="right" tick={AXIS} width={32} unit="°" />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        <ReferenceLine yAxisId="m" x={today} stroke={PALETTE.today} strokeDasharray="3 3" />
        {SOURCE_SERIES.map((s) => (
          <Area
            key={s.key}
            type="monotone"
            yAxisId="m"
            dataKey={s.key}
            name={s.name}
            stackId="supply"
            stroke={s.color}
            strokeWidth={1}
            strokeDasharray={s.key === "bd" || s.key === "system" ? "3 2" : undefined}
            fill={s.color}
            fillOpacity={s.key === "bd" || s.key === "system" ? 0.35 : 0.7}
            isAnimationActive={false}
          />
        ))}
        <Line
          yAxisId="m"
          dataKey="demandActual"
          name="Demand (model)"
          stroke={PALETTE.demand}
          strokeWidth={2.2}
          dot={false}
          isAnimationActive={false}
        />
        <Line
          yAxisId="m"
          dataKey="demandForecast"
          name="Demand forecast"
          stroke={PALETTE.demand}
          strokeWidth={2.2}
          strokeDasharray="5 4"
          dot={false}
          isAnimationActive={false}
        />
        <Line
          yAxisId="t"
          dataKey="temp"
          name="Temperature °C"
          stroke={PALETTE.temp}
          strokeWidth={1.5}
          dot={false}
          isAnimationActive={false}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

/**
 * Days whose MET share of the KKD1 entry cannot be shown: no nomination saved (the whole
 * entry is drawn as Others) or a nomination above the ENTSOG allocation (unreconciled).
 */
function NominationGaps({
  balance,
  nominations,
}: {
  balance: BalanceRows;
  nominations: Map<string, number>;
}) {
  const missing: string[] = [];
  const over: string[] = [];
  for (const b of balance) {
    if (!b.supply_available || b.is_forecast || !(b.kiskundorozsma_entry_mcm > 0.05)) continue;
    const split = splitHungaryEntry(b.kiskundorozsma_entry_mcm, nominations.get(b.date) ?? null);
    if (split.status === "default_zero") missing.push(shortDay(b.date));
    else if (split.status === "over_nomination")
      over.push(`${shortDay(b.date)} (+${n2(split.mismatchMcm)} mcm)`);
  }
  if (!missing.length && !over.length) return null;
  return (
    <p className="mt-2 text-[11px] leading-snug text-amber-400">
      {missing.length > 0 && (
        <>
          No MET nomination saved for {missing.join(", ")}: the whole Kiskundorozsma entry is drawn
          as HU storage · Others.{" "}
        </>
      )}
      {over.length > 0 && (
        <>
          MET nomination above the ENTSOG HU→RS allocation on {over.join(", ")}: MET volume not
          shown (possibly delivered by Gastrans commercial reverse at Horgoš, which ENTSOG does not
          publish separately).
        </>
      )}
    </p>
  );
}

/** Source composition of the newest gas day with complete supply: mcm/d and share. */
function SourceMixTable({
  balance,
  nominations,
  maxDay,
}: {
  balance: BalanceRows;
  nominations: Map<string, number>;
  /** Newest gas day to show: the newsletter's flow day, so every section is the same day. */
  maxDay: string | null;
}) {
  const row = [...balance]
    .reverse()
    .find((b) => (!maxDay || b.date <= maxDay) && sourceMix(b, nominations));
  if (!row) return null;
  const mix = sourceMix(row, nominations)!;
  const total = SOURCE_SERIES.reduce((sum, s) => sum + (mix[s.key] ?? 0), 0);
  return (
    <div className="mt-3">
      <h3 className="text-[12px] font-semibold tracking-wide text-muted-foreground uppercase">
        Source composition · gas day {row.date}
      </h3>
      <table className="mt-1 w-full text-[13px]">
        <tbody className="num">
          {SOURCE_SERIES.map((s) => (
            <tr key={s.key} className="border-t">
              <td className="py-1">
                <span
                  className="mr-2 inline-block h-2 w-2 rounded-full"
                  style={{ background: s.color }}
                />
                {s.name}
              </td>
              <td className="py-1 text-right font-semibold">{n2(mix[s.key])}</td>
              <td className="py-1 text-right text-muted-foreground">
                {total > 0 ? `${((mix[s.key] / total) * 100).toFixed(1)}%` : "—"}
              </td>
            </tr>
          ))}
          <tr className="border-t font-semibold">
            <td className="py-1">Total supply</td>
            <td className="py-1 text-right">{n2(total)}</td>
            <td />
          </tr>
          {/* Supply can exceed modelled demand (the surplus is injection or a residual). */}
          <tr className="text-muted-foreground">
            <td className="py-1 text-[12px]">Modelled demand</td>
            <td className="py-1 text-right">{n2(row.demand_mcm)}</td>
            <td />
          </tr>
          {mix.injection > 0 && (
            <tr className="text-muted-foreground">
              <td className="py-1 text-[12px]">BD injection (implied surplus)</td>
              <td className="py-1 text-right">{n2(mix.injection)}</td>
              <td />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** §13: daily gas burn bars with a 7-day average line, and the latest week against demand. */
function GasToPowerBlock({
  rows,
  ahead,
  balance,
}: {
  rows: GasToPowerRow[];
  ahead: GasToPowerAhead[];
  balance: BalanceRows;
}) {
  const history = rows.map((r, i) => {
    const span = rows
      .slice(Math.max(0, i - 6), i + 1)
      .map((x) => x.gasBurnMcm)
      .filter(ok);
    return {
      date: r.date,
      burn: r.gasBurnMcm,
      avg7: span.length >= 4 ? span.reduce((a, b) => a + b, 0) / span.length : null,
      opacity: 1,
    };
  });
  const data = [
    ...history,
    ...ahead.map((r) => ({
      date: r.date,
      burn: r.gasBurnMcm,
      avg7: null,
      opacity: r.kind === "forecast" ? 0.3 : 0.6,
    })),
  ];
  const week = recentMean(rows, 7);
  const prevWeek = recentMean(rows.slice(0, -7), 7);
  const last = [...rows].reverse().find((r) => ok(r.gasBurnMcm)) ?? null;
  const lastWeekDays = new Set(
    rows
      .slice(-7)
      .filter((r) => ok(r.gasBurnMcm))
      .map((r) => r.date),
  );
  const demandWeek = balance
    .filter((b) => lastWeekDays.has(b.date) && ok(b.demand_mcm))
    .map((b) => b.demand_mcm as number);
  const demandAvg = demandWeek.length
    ? demandWeek.reduce((a, b) => a + b, 0) / demandWeek.length
    : null;
  const missing = rows.filter((r) => r.generationGwh == null).length;
  return (
    <>
      <div className="h-[220px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="date" tick={AXIS} tickFormatter={shortDay} minTickGap={24} />
            <YAxis tick={AXIS} width={36} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Bar
              dataKey="burn"
              name="Gas burn (est.)"
              fill={PALETTE.production}
              isAnimationActive={false}
            >
              {data.map((d) => (
                <Cell key={d.date} fillOpacity={d.opacity} />
              ))}
            </Bar>
            <Line
              dataKey="avg7"
              name="7-day average"
              stroke={PALETTE.demand}
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 text-[13px]">
        {ahead.map((r) => (
          <G2pStat
            key={r.date}
            label={`${shortDay(r.date)} · ${r.kind}`}
            value={r.gasBurnMcm == null ? "—" : `${n2(r.gasBurnMcm)} mcm/d`}
            note={
              r.generationGwh == null
                ? r.basis
                : `${r.generationGwh.toFixed(1)} GWh power · ${r.basis}`
            }
          />
        ))}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 text-[13px] sm:grid-cols-4">
        <G2pStat
          label={last ? `Latest (${shortDay(last.date)})` : "Latest"}
          value={last ? `${n2(last.gasBurnMcm)} mcm/d` : "—"}
          note={last?.generationGwh != null ? `${last.generationGwh.toFixed(1)} GWh power` : ""}
        />
        <G2pStat
          label="Last 7 days"
          value={week ? `${n2(week.burnMcm)} mcm/d` : "—"}
          note={
            week && prevWeek ? `${signed(week.burnMcm - prevWeek.burnMcm, 2)} vs week before` : ""
          }
        />
        <G2pStat
          label="Share of demand"
          value={
            week && ok(demandAvg) && demandAvg > 0 ? pct((week.burnMcm / demandAvg) * 100) : "—"
          }
          note={ok(demandAvg) ? `of ${n1(demandAvg)} mcm/d modelled demand` : ""}
        />
        <G2pStat label="Days without data" value={String(missing)} note={`of ${rows.length}`} />
      </div>
    </>
  );
}

function G2pStat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-md border px-3 py-2">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="font-semibold tabular-nums">{value}</div>
      {note && <div className="text-[11px] text-muted-foreground">{note}</div>}
    </div>
  );
}

/** Screenshot card for a chart embedded in the email (fixed width = email content width). */
const SHOT = "w-[688px] max-w-full rounded-lg border bg-card p-3";
function ShotTitle({ children }: { children: ReactNode }) {
  return (
    <div className="mb-2 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
      {children}
    </div>
  );
}
