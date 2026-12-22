// Representative newsletter inputs (test fixture only; production never reads this file).
// Publication 2026-12-22, latest physical flow day 2026-12-20.
import {
  deliveredRanking,
  demandOutlook,
  flowRows,
  forecastQuality,
  hubBoard,
  importBalance,
  serbianStorage,
  transitView,
} from "../../src/lib/newsletter/brief.ts";

export const TODAY = "2026-12-22";
export const D1 = "2026-12-23";
export const FLOW_DAY = "2026-12-20";
export const DEMAND = [8.5, 10.1, 11.6, 12.2, 12.9, 13.2, 13.0];
export const TEMPS = [11.1, 8.6, 6.2, 5.3, 4.2, 3.6, 4.0];

const day = (k) => {
  const d = new Date(`${TODAY}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + k);
  return d.toISOString().slice(0, 10);
};

export function fixtureParts() {
  const demand = demandOutlook({
    today: TODAY,
    days: DEMAND.map((v, k) => ({ date: day(k), demand: v, temperature: TEMPS[k] })),
    history: [9.1, 9.4, 9.0, 8.8, 8.7, 8.9, 8.6].map((v, k) => ({
      date: day(k - 7),
      demand: v,
      temperature: 9,
    })),
    previous: { madeOn: "2026-12-21", byDay: { [D1]: 9.4, [day(2)]: 11.2 } },
  });
  // Expected D+1 import need 9.5 = 10.1 − 0.5 domestic − 0.1 Banatski Dvor.
  const balance = importBalance({
    day: D1,
    demand: 10.1,
    domestic: 0.5,
    storage: 0.1,
    storageBasis: "inferred",
    huNominated: 3.2,
    huDayAheadBooked: 0.73,
    huDayAheadStatus: "published",
  });
  const delivered = deliveredRanking(
    TODAY,
    [
      { id: "bg-rs-gastrans", label: "BG → RS via Gastrans", hub: "BGH", commodity: 66.8, commodityFinal: true, transport: 5.34, delivered: 72.14, tariffStatus: "ESTIMATED" },
      { id: "bg-rs-kalotina", label: "BG → RS via Kalotina", hub: "BGH", commodity: 66.8, commodityFinal: true, transport: 1.61, delivered: 68.41, tariffStatus: "VERIFIED" },
      { id: "hu-rs-kkd1", label: "HU → RS via KKD1", hub: "CEEGEX", commodity: 65.9, commodityFinal: true, transport: 1.92, delivered: 67.82, tariffStatus: "VERIFIED" },
    ],
    { day: "2026-12-21", cheapestId: "bg-rs-kalotina" },
  );
  const pts = (base, final = true) =>
    Array.from({ length: 8 }, (_, k) => ({ date: day(k - 6), price: base + k * 0.3, final: k < 7 || final }));
  const hubs = hubBoard(
    [
      { hub: "TTF", points: [...pts(66.84).slice(0, 7), { date: D1, price: 68.94, final: false }] },
      { hub: "CEEGEX", points: pts(65.0) },
      { hub: "BGH", points: pts(66.0) },
      { hub: "CEGH", points: pts(68.0) },
      { hub: "HENEX", points: [] },
    ],
    D1,
  );
  const flows = flowRows([
    { id: "kireevo", label: "Kireevo / Zaječar", direction: "BG→RS", flow: 6.1, avg7: 7.9, technical: 13.8, booked: 12.0, d1: { status: "none", mcm: null } },
    { id: "kalotina", label: "Kalotina / Dimitrovgrad", direction: "BG→RS", flow: 0.4, avg7: 0.5, technical: 4.2, booked: 1.0, d1: { status: "pending", mcm: null } },
    { id: "kkd1", label: "Kiskundorozsma 1", direction: "HU→RS", flow: 3.3, avg7: 3.1, technical: 3.5, booked: 3.4, d1: { status: "booked", mcm: 0.73 } },
    { id: "kkd2", label: "Kiskundorozsma 2 / Horgoš", direction: "RS→HU", flow: 0, avg7: 0.2, technical: 23.6, booked: null, d1: { status: "unavailable", mcm: null } },
  ]);
  const net = { net: 9.0, avg7: 11.2, change: -2.2 };
  const storage = {
    serbian: serbianStorage([
      { key: "bd", label: "Banatski Dvor", date: "2026-12-21", stock: 398, pctFull: 88.4, weekChange: -7, withdrawal: 1, spark: [405, 404, 403, 402, 401, 399, 398], badge: "ESTIMATED", source: "model" },
      { key: "hu", label: "Srbijagas in Hungary", date: "2026-12-20", stock: 210, pctFull: null, weekChange: -12, withdrawal: 1.8, spark: [222, 220, 218, 216, 214, 212, 210], badge: "ESTIMATED", source: "ENTSOG allocation" },
    ]),
    regional: [
      { key: "hu", label: "Hungary", date: "2026-12-20", stock: null, pctFull: 71.2, weekChange: -2.6, withdrawal: null, spark: [], badge: "ACTUAL", source: "AGSI+" },
      { key: "eu", label: "EU", date: "2026-12-20", stock: null, pctFull: 74.5, weekChange: -1.9, withdrawal: null, spark: [], badge: "ACTUAL", source: "AGSI+" },
    ],
  };
  const transit = transitView([
    { label: "BG→HU via Gastrans", day: D1, spread: -1.1, breakEven: 6.2, netMargin: -7.3, spark: [] },
    { label: "HU→BG via Gastrans reverse", day: D1, spread: 1.1, breakEven: 5.9, netMargin: -4.8, spark: [] },
  ]);
  const quality = forecastQuality(
    [
      { made_on: "2026-12-19", forecast_for: FLOW_DAY, net_mcm: 10.8 },
      { made_on: "2026-12-18", forecast_for: "2026-12-19", net_mcm: 10.6 },
    ],
    (d) => ({ [FLOW_DAY]: 9.0, "2026-12-19": 10.9 })[d] ?? null,
    FLOW_DAY,
  );
  return { demand, balance, delivered, hubs, flows, net, storage, transit, quality };
}

import { bookingTracker } from "../../src/lib/newsletter/brief.ts";

const KKD1 = "Kiskundorozsma (HU) / Kiskundorozsma (RS)";
const VP = "Serbia Virtual Point Gastrans";
const short = (p) =>
  p.startsWith("Kireevo") ? "Kireevo" : p === "Kiskundorozsma 2" ? "Kiskundorozsma 2" : p.startsWith("Serbia") ? "Serbia VP" : p.startsWith("Kalotina") ? "Kalotina" : "Kiskundorozsma 1";

/** RBP day-ahead tracker shaped like the 16–23 Dec picture (D+1 still pending). */
export function fixtureTracker(d1Status = "pending") {
  const days = Array.from({ length: 8 }, (_, k) => day(k - 6));
  const bookings = [
    ...days.slice(0, 7).map((d) => ({ day: d, tso: "FGSZ", point: KKD1, direction: "HU→RS (flow)", reverse: false, mcm: 0.73 })),
    ...days.slice(0, 7).map((d, k) => ({ day: d, tso: "Transportgas Srbija", point: VP, direction: "Gastrans→Transportgas (flow)", reverse: false, mcm: k > 4 ? 0.1 : 0.09 })),
    { day: days[0], tso: "FGSZ", point: "Kiskundorozsma 2", direction: "RS→HU (flow)", reverse: false, mcm: 0.06 },
    { day: days[2], tso: "FGSZ", point: "Kiskundorozsma 2", direction: "RS→HU (flow)", reverse: false, mcm: 0.11 },
  ];
  const defaults = [
    ["Bulgartransgaz", "Kireevo (BG) / Zaychar (RS)", "BG→RS (flow)"],
    ["Gastrans", "Kireevo (BG) / Zaychar (RS)", "BG→RS (flow)"],
    ["Gastrans", "Kiskundorozsma 2", "RS→HU (flow)"],
    ["FGSZ", "Kiskundorozsma 2", "RS→HU (flow)"],
    ["Gastrans", VP, "Gastrans→Transportgas (flow)"],
    ["Transportgas Srbija", VP, "Gastrans→Transportgas (flow)"],
    ["Bulgartransgaz", "Kalotina (BG)/Dimitrovgrad (RS)", "BG→RS (flow)"],
    ["Transportgas Srbija", "Kalotina (BG)/Dimitrovgrad (RS)", "BG→RS (flow)"],
    ["FGSZ", KKD1, "HU→RS (flow)"],
    ["Transportgas Srbija", KKD1, "HU→RS (flow)"],
  ].map(([tso, point, direction]) => ({ tso, point, direction }));
  return bookingTracker({
    days,
    today: TODAY,
    deliveryDay: D1,
    d1Status,
    failed: [],
    defaults,
    bookings,
    shortPoint: short,
    sideOf: (tso, point) => (point.startsWith("Serbia") ? null : tso === "Bulgartransgaz" ? "BG" : tso === "FGSZ" ? "HU" : "RS"),
    pointOrder: ["Kireevo", "Kiskundorozsma 2", "Kalotina", "Kiskundorozsma 1"],
    tsoOrder: ["Bulgartransgaz", "Gastrans", "FGSZ", "Transportgas Srbija"],
  });
}
