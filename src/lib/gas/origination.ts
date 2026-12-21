// Origination pricing: what gas delivered into Serbia costs for a forward product (M+1, Q+1),
// and what to offer a Serbian customer on top of it. Pure; relative imports only
// (unit-tested in tests/origination.test.mjs).
//
// Cost per route = hub forward price for the delivery period
//   + capacity: RBP reserve price of that product on every side the gas crosses, in €/MWh at
//     full use, divided by the load factor (capacity is paid whether gas flows or not)
//   + Gastrans fuel in kind (X1, valued at the hub price) where the route uses Gastrans
//   + flow charges (Bulgartransgaz commodity / neutrality, FGSZ volume fee)
// Offer = cost + risk reserve (balancing, imbalance, volume swing) + margin, both user inputs.
// Reserve prices only: auction premiums, capacity availability and long-term contracts are not
// included, and every result says so.

export type OriginationHub = "BGH" | "CEEGEX";
export type RbpSide = "Bulgartransgaz" | "Gastrans" | "FGSZ" | "Transportgas Srbija";

/** One capacity product the gas needs, identified as on RBP. */
export interface CapacityLeg {
  kind: "capacity";
  /** RBP NetworkPointName. */
  point: string;
  side: RbpSide;
  /** Direction label as in the RBP bookings module, e.g. "BG→RS (flow)". */
  direction: string;
  label: string;
}
export type OriginationLeg =
  | CapacityLeg
  | { kind: "charge"; id: string }
  | { kind: "fuel"; operator: "Gastrans" };

export interface OriginationRoute {
  id: string;
  label: string;
  hub: OriginationHub;
  legs: OriginationLeg[];
}

const KIREEVO = "Kireevo (BG) / Zaychar (RS)";
const KALOTINA = "Kalotina (BG)/Dimitrovgrad (RS)";
const KKD1 = "Kiskundorozsma (HU) / Kiskundorozsma (RS)";
const VP = "Serbia Virtual Point Gastrans";
const BG_RS = "BG→RS (flow)";

export const ORIGINATION_ROUTES: OriginationRoute[] = [
  {
    id: "bg-gastrans",
    label: "BGH → Kireevo → Gastrans → Transportgas",
    hub: "BGH",
    legs: [
      {
        kind: "capacity",
        point: KIREEVO,
        side: "Bulgartransgaz",
        direction: BG_RS,
        label: "Kireevo exit (BG)",
      },
      { kind: "charge", id: "btg-commodity" },
      { kind: "charge", id: "btg-neutrality" },
      {
        kind: "capacity",
        point: KIREEVO,
        side: "Gastrans",
        direction: BG_RS,
        label: "Kireevo entry (Gastrans)",
      },
      { kind: "fuel", operator: "Gastrans" },
      {
        kind: "capacity",
        point: VP,
        side: "Gastrans",
        direction: "Gastrans→Transportgas (flow)",
        label: "Serbia VP exit (Gastrans)",
      },
      {
        kind: "capacity",
        point: VP,
        side: "Transportgas Srbija",
        direction: "Gastrans→Transportgas (flow)",
        label: "Serbia VP entry (Transportgas)",
      },
    ],
  },
  {
    id: "bg-kalotina",
    label: "BGH → Kalotina → Transportgas",
    hub: "BGH",
    legs: [
      {
        kind: "capacity",
        point: KALOTINA,
        side: "Bulgartransgaz",
        direction: BG_RS,
        label: "Kalotina exit (BG)",
      },
      { kind: "charge", id: "btg-commodity" },
      { kind: "charge", id: "btg-neutrality" },
      {
        kind: "capacity",
        point: KALOTINA,
        side: "Transportgas Srbija",
        direction: BG_RS,
        label: "Dimitrovgrad entry (Transportgas)",
      },
    ],
  },
  {
    id: "hu-kkd1",
    label: "CEEGEX → Kiskundorozsma 1 → Transportgas",
    hub: "CEEGEX",
    legs: [
      {
        kind: "capacity",
        point: KKD1,
        side: "FGSZ",
        direction: "HU→RS (flow)",
        label: "Kiskundorozsma exit (FGSZ)",
      },
      { kind: "charge", id: "fgsz-volume-fee" },
      {
        kind: "capacity",
        point: KKD1,
        side: "Transportgas Srbija",
        direction: "HU→RS (flow)",
        label: "Kiskundorozsma entry (Transportgas)",
      },
    ],
  },
];

export const capacityKey = (l: Pick<CapacityLeg, "point" | "side" | "direction">) =>
  `${l.point}|${l.side}|${l.direction}`;

/** Reserve price of one capacity product, €/MWh at 100% use of the booked capacity. */
export interface ReservePrice {
  eurPerMwh: number;
  /** How the number was obtained, shown to the user. */
  working: string;
}

export interface OriginationInputs {
  hubPrice: Record<OriginationHub, number | null>;
  /** RBP reserve prices for the product, by capacityKey. */
  reserves: Record<string, ReservePrice>;
  /** Flow charges in €/MWh by id (null when it cannot be converted). */
  charges: Record<string, { label: string; eurPerMwh: number | null }>;
  /** Gastrans fuel in kind, share of gas entering (X1). */
  gastransFuel: number;
  /** Share of booked capacity actually used over the period, 0–1. */
  loadFactor: number;
  /** Balancing, imbalance and swing reserve, €/MWh. */
  riskReserve: number;
  margin: number;
}

export interface OriginationLegResult {
  label: string;
  kind: OriginationLeg["kind"];
  eurPerMwh: number | null;
  working: string;
}

export interface OriginationResult {
  route: OriginationRoute;
  hubPrice: number | null;
  legs: OriginationLegResult[];
  capacity: number | null;
  fuel: number | null;
  charges: number | null;
  /** Hub + transport: the landed cost in Serbia (seller floor before reserve and margin). */
  cost: number | null;
  offer: number | null;
  /** Labels of capacity legs without an RBP reserve price for the product. */
  missing: string[];
}

const add = (xs: Array<number | null>) =>
  xs.some((x) => x === null) ? null : xs.reduce<number>((s, x) => s + (x as number), 0);

export function computeOrigination(
  route: OriginationRoute,
  inp: OriginationInputs,
): OriginationResult {
  const hub = inp.hubPrice[route.hub];
  const lf = Math.min(1, Math.max(0.05, inp.loadFactor));
  const missing: string[] = [];
  const legs: OriginationLegResult[] = route.legs.map((leg) => {
    if (leg.kind === "capacity") {
      const r = inp.reserves[capacityKey(leg)];
      if (!r) {
        missing.push(leg.label);
        return {
          label: leg.label,
          kind: "capacity",
          eurPerMwh: null,
          working: "no RBP reserve price for this product",
        };
      }
      return {
        label: leg.label,
        kind: "capacity",
        eurPerMwh: r.eurPerMwh / lf,
        working: lf < 1 ? `${r.working} ÷ ${(lf * 100).toFixed(0)}% load factor` : r.working,
      };
    }
    if (leg.kind === "charge") {
      const c = inp.charges[leg.id];
      return {
        label: c?.label ?? leg.id,
        kind: "charge",
        eurPerMwh: c?.eurPerMwh ?? null,
        working: c?.eurPerMwh == null ? "not available" : `${c.eurPerMwh.toFixed(3)} €/MWh moved`,
      };
    }
    const x = inp.gastransFuel;
    return {
      label: `Gastrans fuel X1 ${(x * 100).toFixed(2)}% (in kind)`,
      kind: "fuel",
      eurPerMwh: hub == null ? null : (hub * x) / (1 - x),
      working: `${(x * 100).toFixed(2)}% × hub price / (1 − X1)`,
    };
  });
  const of = (k: OriginationLeg["kind"]) =>
    legs.filter((l) => l.kind === k).map((l) => l.eurPerMwh);
  const capacity = add(of("capacity"));
  const fuel = of("fuel").length ? add(of("fuel")) : 0;
  const charges = of("charge").length ? add(of("charge")) : 0;
  const cost = hub == null ? null : add([hub, capacity, fuel, charges]);
  const offer = cost == null ? null : cost + inp.riskReserve + inp.margin;
  return { route, hubPrice: hub, legs, capacity, fuel, charges, cost, offer, missing };
}

/**
 * RBP reserve price → €/MWh at full use. RBP gives €/MWh itself for most TSOs; otherwise the
 * native price per kWh/h or kWh/d per period is spread over the period's hours or days and
 * converted at the fixing (RSD for Transportgas, HUF for FGSZ).
 */
export function reserveEurPerMwh(args: {
  native: number;
  unit: string;
  currency: string;
  days: number;
  rbpEurMwh?: number | null;
  rsdPerEur?: number | null;
  hufPerEur?: number | null;
}): ReservePrice | null {
  if (typeof args.rbpEurMwh === "number" && args.rbpEurMwh > 0)
    return { eurPerMwh: args.rbpEurMwh, working: `RBP reserve ${args.rbpEurMwh.toFixed(3)} €/MWh` };
  const perHour = /kWh\/h/i.test(args.unit);
  const perDay = /kWh\/d/i.test(args.unit);
  if (!(perHour || perDay) || !(args.days > 0) || !(args.native > 0)) return null;
  const kwh = perHour ? args.days * 24 : args.days;
  const perMwhNative = (args.native / kwh) * 1000;
  const cur = args.currency.toUpperCase();
  const fx =
    cur === "EUR" ? 1 : cur === "RSD" ? args.rsdPerEur : cur === "HUF" ? args.hufPerEur : null;
  if (!fx) return null;
  const eur = perMwhNative / fx;
  return {
    eurPerMwh: eur,
    working: `${args.native} ${cur}/${args.unit} ÷ ${kwh} ${perHour ? "h" : "d"}${cur === "EUR" ? "" : ` ÷ ${fx.toFixed(2)} ${cur}/EUR`}`,
  };
}

/** First day of the month after `day`, and of the quarter after it (gas quarters Jan/Apr/Jul/Oct). */
export function nextPeriods(day: string): {
  m1: { from: string; to: string };
  q1: { from: string; to: string };
} {
  const [y, m] = day.split("-").map(Number);
  const iso = (yy: number, mm: number) =>
    `${yy + Math.floor((mm - 1) / 12)}-${String(((mm - 1) % 12) + 1).padStart(2, "0")}-01`;
  const qStart = Math.floor((m - 1) / 3) * 3 + 1 + 3;
  return {
    m1: { from: iso(y, m + 1), to: iso(y, m + 2) },
    q1: { from: iso(y, qStart), to: iso(y, qStart + 3) },
  };
}
