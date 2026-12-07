// Newsletter headline ("what changed") and the numbered section list (§) used for feedback.
// Pure; relative imports only (unit-tested in tests/newsletter-headline.test.mjs).
// A change is only reported when both of its values were published; nothing is inferred.

/**
 * Sections in email order. The number is fixed per section (not per issue), so "§5" means
 * the same block every day even when another section is missing that day.
 */
export const NEWSLETTER_SECTIONS = [
  { id: "glance", title: "At a glance" },
  { id: "bookings", title: "Daily bookings tracker" },
  { id: "balance", title: "Serbian demand, temperature and supply" },
  { id: "hu-storage", title: "Srbijagas storage balance" },
  { id: "map-flows", title: "Balkan physical flows map" },
  { id: "flows", title: "Serbian border points" },
  { id: "prices", title: "Day-ahead hub prices" },
  { id: "arbitrage", title: "Regional arbitrage & transport economics" },
  { id: "arbitrage-analytics", title: "HU ↔ BG arbitrage analytics" },
  { id: "news-brief", title: "Market news & AI view" },
  { id: "capacity", title: "Capacity and bookings" },
  { id: "storage", title: "Gas storage" },
  { id: "gas-to-power", title: "Gas-to-power" },
] as const;

export type NewsletterSectionId = (typeof NEWSLETTER_SECTIONS)[number]["id"];

export function sectionNumber(id: string): number | null {
  const i = NEWSLETTER_SECTIONS.findIndex((s) => s.id === id);
  return i === -1 ? null : i + 1;
}

/** "§4 Day-ahead hub prices"; the title alone for an unknown id. */
export function sectionLabel(id: string, title?: string): string {
  const n = sectionNumber(id);
  const t = title ?? NEWSLETTER_SECTIONS.find((s) => s.id === id)?.title ?? id;
  return n === null ? t : `§${n} ${t}`;
}

export interface ChangeItem {
  key: string;
  /** Change divided by the threshold for that driver; ≥ 1 counts as a notable move. */
  score: number;
  text: string;
}

export interface HeadlineInput {
  /** Net into Serbia on the flow day and its change vs the 7-day average, mcm/d. */
  net: { value: number | null; change: number | null };
  /** Modelled Serbian demand today and for the delivery day, mcm/d. */
  demand: { today: number | null; d1: number | null };
  /** Day-ahead price change between the two delivery days, €/MWh, per hub. */
  prices: Array<{ hub: string; from: number | null; to: number | null; provisional?: boolean }>;
  /** Storage fill change week on week, percentage points, and its scope label. */
  storage: { label: string; changeWeek: number | null } | null;
  highAlerts: number;
}

export const HEADLINE_THRESHOLDS = {
  netMcm: 1,
  demandMcm: 0.5,
  priceEur: 1,
  storagePp: 1.5,
} as const;

const s1 = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(1)}`;
const s2 = (v: number) => `${v >= 0 ? "+" : "−"}€${Math.abs(v).toFixed(2)}`;
const ok = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);

/** Every computable change with its size relative to its threshold, largest first. */
export function changeItems(i: HeadlineInput): ChangeItem[] {
  const out: ChangeItem[] = [];
  if (ok(i.net.value) && ok(i.net.change)) {
    out.push({
      key: "net",
      score: Math.abs(i.net.change) / HEADLINE_THRESHOLDS.netMcm,
      text: `net into Serbia ${s1(i.net.change)} mcm/d vs 7-day average (${i.net.value.toFixed(1)})`,
    });
  }
  if (ok(i.demand.today) && ok(i.demand.d1)) {
    const d = i.demand.d1 - i.demand.today;
    out.push({
      key: "demand",
      score: Math.abs(d) / HEADLINE_THRESHOLDS.demandMcm,
      text: `demand tomorrow ${s1(d)} mcm/d vs today (${i.demand.d1.toFixed(1)})`,
    });
  }
  for (const p of i.prices) {
    if (!ok(p.from) || !ok(p.to)) continue;
    const d = p.to - p.from;
    out.push({
      key: `price-${p.hub}`,
      score: Math.abs(d) / HEADLINE_THRESHOLDS.priceEur,
      text: `${p.hub} ${s2(d)} day on day (€${p.to.toFixed(2)}${p.provisional ? ", provisional" : ""})`,
    });
  }
  if (i.storage && ok(i.storage.changeWeek)) {
    out.push({
      key: "storage",
      score: Math.abs(i.storage.changeWeek) / HEADLINE_THRESHOLDS.storagePp,
      text: `${i.storage.label} ${s1(i.storage.changeWeek)} pp week on week`,
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * One line for the top of the email: the (up to three) largest notable moves, led by the
 * number of high alerts. "No big moves" only when flows and at least one price were
 * computable; with too little data there is no headline (the email lists what is missing).
 */
export function whatChanged(i: HeadlineInput, max = 3): string | null {
  const items = changeItems(i);
  const notable = items.filter((c) => c.score >= 1).slice(0, max);
  const alerts =
    i.highAlerts > 0 ? `${i.highAlerts} high alert${i.highAlerts === 1 ? "" : "s"}` : null;
  if (notable.length) {
    const body = notable.map((c) => c.text).join("; ");
    return alerts ? `${alerts} · ${cap(body)}.` : `${cap(body)}.`;
  }
  const enough = items.some((c) => c.key === "net") && items.some((c) => c.key.startsWith("price-"));
  if (!enough) return alerts ? `${cap(alerts)}.` : null;
  return alerts
    ? `${cap(alerts)} · otherwise no big moves in flows, demand or prices.`
    : "No big moves in flows, demand or prices.";
}
