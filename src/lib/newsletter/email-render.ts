// Serbia Gas Daily email: email-safe HTML and a plain-text alternative, built from the typed
// brief (src/lib/newsletter/brief.ts). Pure; relative imports only (unit-tested in
// tests/newsletter-email-render.test.mjs).
//
// Email-client rules followed here: table layout, inline styles, bgcolor attributes (Outlook
// ignores CSS backgrounds), an MSO-only fixed-width wrapper, no CSS grid, no web fonts, no
// scripts. KPI cards sit in a plain two-column table, so the layout survives Outlook
// forwards. Bars are table cells with a width and a background colour; trends are Unicode
// sparklines, so every figure stays readable when images are blocked. Only the demand chart
// and the flow map are images (cid: attachments added by the sender).

import type {
  Badge,
  BookingTracker,
  Brief,
  MonthlyCapacity,
  BriefSectionId,
  DemandRow,
  HubRow,
  KpiCard,
  Signal,
  StorageSiteView,
} from "./brief";
import { shortDate } from "./brief";

export const EMAIL_WIDTH = 720;
const INNER = EMAIL_WIDTH - 32;

export const COLORS = {
  bg: "#0B1118",
  card: "#111B25",
  border: "#223240",
  text: "#F1F5F9",
  muted: "#A1B2C3",
  accent: "#2DD4BF",
  accentDim: "#134E48",
  temp: "#60A5FA",
  good: "#34D399",
  warn: "#FBBF24",
  risk: "#F87171",
  rowHi: "#16232F",
} as const;
const C = COLORS;
const FONT = "'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const NUM = "font-variant-numeric:tabular-nums;";

export const escapeHtml = (s: unknown) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
const e = escapeHtml;

const ok = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);
const fx = (v: number | null | undefined, d = 1) => (ok(v) ? v.toFixed(d) : "—");
const sgn = (v: number | null | undefined, d = 1) =>
  ok(v) ? `${v > 0 ? "+" : v < 0 ? "−" : "±"}${Math.abs(v).toFixed(d)}` : "—";
const pct = (v: number | null | undefined) =>
  ok(v) ? `${v > 0 ? "+" : v < 0 ? "−" : "±"}${Math.abs(Math.round(v))}%` : "—";
const arrow = (v: number | null | undefined) => (!ok(v) || Math.abs(v) < 1e-9 ? "" : v > 0 ? "▲ " : "▼ ");

export function longDate(iso: string) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
const dm = (iso: string | null | undefined) => (iso ? shortDate(iso) : "—");
const d2 = (iso: string) => {
  const d = new Date(`${iso}T12:00:00Z`);
  return `${d.getUTCDate()} ${d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" })}`;
};

const BLOCKS = "▁▂▃▄▅▆▇█";
/** Unicode sparkline (min..max scaled), "" with fewer than 2 points. */
export function sparkline(xs: number[]): string {
  const v = xs.filter(ok);
  if (v.length < 2) return "";
  const lo = Math.min(...v);
  const hi = Math.max(...v);
  return v
    .map((x) => BLOCKS[hi - lo < 1e-9 ? 3 : Math.round(((x - lo) / (hi - lo)) * (BLOCKS.length - 1))])
    .join("");
}

const BADGE_COLOR: Record<Badge, string> = {
  ACTUAL: C.muted,
  FORECAST: C.accent,
  ESTIMATED: C.muted,
  PROVISIONAL: C.warn,
  PENDING: C.warn,
  UNAVAILABLE: C.risk,
};
const badge = (b: Badge) =>
  `<span style="display:inline-block;font-size:9px;line-height:12px;letter-spacing:.6px;font-weight:600;color:${BADGE_COLOR[b]};border:1px solid ${BADGE_COLOR[b]};border-radius:3px;padding:0 3px;">${b}</span>`;

const td = (style = "") => `style="${style}"`;
const th = (label: string, align: "left" | "right" = "right", extra = "", cls = "c") =>
  `<td class="${cls}" align="${align}" ${td(`font-size:10px;letter-spacing:.6px;text-transform:uppercase;color:${C.muted};padding:4px 6px;border-bottom:1px solid ${C.border};${extra}`)}>${label}</td>`;
const cell = (html: string, align: "left" | "right" = "right", extra = "", cls = "c") =>
  `<td class="${cls}" align="${align}" ${td(`font-size:13px;padding:6px;border-bottom:1px solid ${C.border};${extra}`)}>${html}</td>`;
const table = (rows: string, extra = "") =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;${extra}">${rows}</table>`;
const muted = (s: string, size = 11) => `<span style="color:${C.muted};font-size:${size}px;">${s}</span>`;
const note = (s: string) =>
  `<div style="font-family:${FONT};font-size:11px;line-height:15px;color:${C.muted};margin-top:6px;">${s}</div>`;

/** Horizontal bar inside a cell: email-safe nested table, `share` 0..1 of the cell width. */
function bar(share: number, color: string = C.accentDim, height = 6) {
  const w = Math.max(2, Math.min(100, Math.round(share * 100)));
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td width="${w}%" bgcolor="${color}" style="background:${color};height:${height}px;line-height:${height}px;font-size:0;">&nbsp;</td><td style="font-size:0;line-height:0;">&nbsp;</td></tr></table>`;
}

/** Restrained cold-to-mild shading for temperature cells (°C). */
function tempShade(t: number | null) {
  if (!ok(t)) return C.card;
  const cold = Math.max(0, Math.min(1, (12 - t) / 16)); // 12 °C → 0, −4 °C → 1
  const mix = (a: number, b: number) => Math.round(a + (b - a) * cold * 0.55);
  // card #111B25 towards #1E3A8A
  return `#${[mix(0x11, 0x1e), mix(0x1b, 0x3a), mix(0x25, 0x8a)].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
}

// ------------------------------------------------------------------ blocks

function sectionHeader(n: number, title: string, right = "") {
  return `<tr><td style="padding:22px 16px 8px;" bgcolor="${C.bg}">${table(
    `<tr><td ${td(`font-size:15px;font-weight:600;`)}><span style="color:${C.accent};margin-right:8px;">${String(n).padStart(2, "0")}</span>${e(title)}</td><td align="right" ${td(`font-size:11px;color:${C.muted};`)}>${right}</td></tr>`,
  )}</td></tr>`;
}
const body = (html: string) => `<tr><td class="wrap" style="padding:0 16px;" bgcolor="${C.bg}">${html}</td></tr>`;
const card = (html: string, pad = "10px 12px") =>
  table(
    `<tr><td bgcolor="${C.card}" style="background:${C.card};border:1px solid ${C.border};border-radius:6px;padding:${pad};">${html}</td></tr>`,
  );

function kpiCard(k: KpiCard) {
  const value = ok(k.value) ? k.value.toFixed(k.digits) : "—";
  const delta =
    ok(k.delta) || ok(k.deltaPct)
      ? `<div ${td(`font-size:12px;color:${C.muted};margin-top:2px;`)}>${arrow(k.delta ?? k.deltaPct)}${ok(k.delta) ? `${sgn(k.delta, k.deltaDigits)}${k.deltaUnit}` : ""}${ok(k.deltaPct) ? ` (${pct(k.deltaPct)})` : ""} ${e(k.deltaLabel)}</div>`
      : `<div ${td(`font-size:12px;color:${C.muted};margin-top:2px;`)}>&nbsp;</div>`;
  return `<div ${td(`font-size:11px;color:${C.muted};`)}>${e(k.label)}</div>
<div ${td(`font-size:26px;line-height:32px;font-weight:600;`)}>${value} <span style="font-size:12px;font-weight:400;color:${C.muted};">${e(k.unit)}</span></div>
${delta}
<div ${td(`font-size:11px;color:${C.muted};margin-top:4px;`)}>${badge(k.badge)} ${e(k.sub)}</div>`;
}

function kpiGrid(kpis: KpiCard[]) {
  // A plain two-column table, not hybrid inline-block divs behind <!--[if mso]> comments:
  // Outlook strips conditional comments and <style> when a message is forwarded, and its Word
  // engine ignores max-width on divs, so hybrid cards collapsed to one per row in forwards.
  // A table keeps the same two columns everywhere: desktop, phone, and forwarded copies.
  const rows: string[] = [];
  for (let i = 0; i < kpis.length; i += 2) {
    const pair = kpis.slice(i, i + 2);
    rows.push(
      `<tr>${pair
        .map((k) => `<td class="kpi" width="50%" valign="top" style="width:50%;padding:3px;vertical-align:top;">${card(kpiCard(k))}</td>`)
        .join("")}${pair.length < 2 ? `<td width="50%" style="width:50%;padding:3px;">&nbsp;</td>` : ""}</tr>`,
    );
  }
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;table-layout:fixed;width:100%;">${rows.join("")}</table>`;
}

const SIGNAL_MARK: Record<Signal["level"], [string, string]> = {
  critical: ["▲", C.risk],
  watch: ["●", C.warn],
  info: ["●", C.accent],
};
function signalList(signals: Signal[]) {
  if (!signals.length) return "";
  return `<div style="margin-top:10px;">${table(
    signals
      .map(
        (s) =>
          `<tr><td width="18" valign="top" ${td(`font-size:12px;line-height:20px;color:${SIGNAL_MARK[s.level][1]};`)}>${SIGNAL_MARK[s.level][0]}</td><td ${td(`font-size:14px;line-height:20px;padding-bottom:4px;${s.level === "critical" ? `color:${C.risk};` : ""}`)}>${e(s.text)}</td></tr>`,
      )
      .join(""),
  )}</div>`;
}

function demandTable(rows: DemandRow[], showRevision: boolean) {
  const max = Math.max(...rows.map((r) => r.demand ?? 0), 1);
  const head = `<tr>${th("Gas day", "left")}${th("Temp")}${th("", "left", "width:22%;", "c hm")}${th("Demand")}${th("Δ DoD")}${th("vs today")}${showRevision ? th("Rev.") : ""}</tr>`;
  const body = rows
    .map((r) => {
      const hi = r.isToday || r.isD1;
      const bg = hi ? `background:${C.rowHi};` : "";
      const tag = r.isToday ? " Today" : r.isD1 ? " D+1" : "";
      const peak = r.isPeak ? ` <span style="color:${C.accent};font-size:10px;">▲ peak</span>` : "";
      return `<tr>${cell(`<b>${d2(r.date)}</b> ${muted(new Date(`${r.date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" }))}${tag ? ` <span style="color:${C.accent};font-size:10px;font-weight:600;">${tag.trim().toUpperCase()}</span>` : ""}`, "left", bg)}${cell(ok(r.temperature) ? `${r.temperature.toFixed(1)}°C` : "—", "right", `background:${tempShade(r.temperature)};`)}<td class="c hm" ${td(`padding:6px;border-bottom:1px solid ${C.border};${bg}`)}>${ok(r.demand) ? bar(r.demand / max, r.isPeak ? C.accent : C.accentDim, 8) : ""}</td>${cell(`<b>${fx(r.demand)}</b>${peak}`, "right", bg)}${cell(sgn(r.dod), "right", bg)}${cell(pct(r.vsTodayPct), "right", bg)}${showRevision ? cell(sgn(r.revision), "right", `${bg}color:${C.muted};`) : ""}</tr>`;
    })
    .join("");
  return table(head + body);
}

function stats(items: Array<[string, string]>) {
  const w = Math.floor(100 / items.length);
  return table(
    `<tr>${items
      .map(
        ([label, value]) =>
          `<td width="${w}%" valign="top" ${td(`padding:8px 6px 0;`)}><div style="font-size:10px;letter-spacing:.6px;text-transform:uppercase;color:${C.muted};">${label}</div><div style="font-size:15px;font-weight:600;">${value}</div></td>`,
      )
      .join("")}</tr>`,
  );
}

function image(cid: string, alt: string, width = INNER) {
  return `<img src="cid:${e(cid)}" alt="${e(alt)}" width="${width}" style="display:block;width:100%;max-width:${width}px;height:auto;border:0;outline:none;text-decoration:none;margin:0 auto;">`;
}

function hubRow(h: HubRow) {
  return `<tr>${cell(`<b>${e(h.hub === "HENEX" ? "HEnEx" : h.hub)}</b>`, "left")}${cell(h.date ? d2(h.date) : "—", "right", `color:${C.muted};`, "c hm")}${cell(`${fx(h.price, 2)}${h.provisional ? ` <span style="color:${C.warn};font-size:10px;">prov.</span>` : ""}`)}${cell(sgn(h.change, 2))}${cell(h.hub === "TTF" ? muted("—") : sgn(h.spreadTtf, 2))}${cell(`<span style="color:${C.accent};letter-spacing:-1px;">${sparkline(h.spark)}</span>`, "right")}</tr>`;
}

function storageRow(s: StorageSiteView, unit: "mcm" | "%") {
  return `<tr>${cell(`<b>${e(s.label)}</b><br>${muted(`${e(s.source)} · ${dm(s.date)}`, 10)}`, "left")}${cell(unit === "mcm" ? fx(s.stock, 0) : "—")}${cell(ok(s.pctFull) ? `${s.pctFull.toFixed(1)}%` : "—")}${cell(unit === "mcm" ? sgn(s.weekChange, 0) : `${sgn(s.weekChange, 1)} pp`)}${cell(ok(s.withdrawal) ? fx(s.withdrawal, 2) : "—")}${cell(`<span style="color:${C.accent};letter-spacing:-1px;">${sparkline(s.spark)}</span>`, "right", "", "c hm")}${cell(badge(s.badge), "right")}</tr>`;
}

/** Height in px of a booked-volume column at the table's maximum. */
const BAR_MAX = 40;
/**
 * Booked-volume cell drawn as a column standing on the row's bottom line: height = share of
 * the table's maximum (blue = flow, purple = reverse; at least 2 px). Built from nested table
 * cells with a height and a bgcolor, not a CSS gradient, because Outlook drops gradients. The
 * figure sits inside the column when it fits, otherwise right above it.
 */
function barCell(v: number, max: number, reverse: boolean | undefined, font: string) {
  const h = Math.max(2, Math.round(Math.min(1, v / (max || 1)) * BAR_MAX));
  const fill = reverse ? "#6D3FA8" : "#2B5797";
  // Booked but below 0.005 mcm/d: say so instead of a misleading 0.00.
  const figure = v < 0.005 ? "&lt;0.01" : v.toFixed(2);
  const num = `class="tb" align="right" valign="top"`;
  const css = `${font}line-height:14px;padding:1px 2px 0;`;
  const rows =
    h >= 18
      ? `<tr><td ${num} height="${h}" bgcolor="${fill}" style="${css}">${figure}</td></tr>`
      : `<tr><td ${num} style="${css}">${figure}</td></tr><tr><td height="${h}" bgcolor="${fill}" style="font-size:1px;line-height:${h}px;mso-line-height-rule:exactly;">&nbsp;</td></tr>`;
  return `<td valign="bottom" style="padding:0;border-bottom:1px solid ${C.border};"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table></td>`;
}

/** Booked as % of offered; never rounded to 0% or 100% when it is not exactly that. */
export function offeredShare(booked: number | null | undefined, offered: number | null | undefined) {
  if (!ok(offered) || offered <= 0) return null;
  const p = ((ok(booked) ? booked : 0) / offered) * 100;
  if (p > 0 && p < 1) return "&lt;1%";
  // Both figures are rounded to 0.0001 mcm/d, so a sold-out auction can be off by that much.
  if (p >= 99.5 && offered - (booked ?? 0) > 0.0002) return "&gt;99%";
  return `${Math.round(p)}%`;
}

/** RBP day-ahead tracker: lines × gas days, every point's flow direction on both sides. */
function trackerTable(t: BookingTracker) {
  const dayHead = (d: string) => {
    const n = new Date(`${d}T12:00:00Z`).getUTCDate();
    const tag = d === t.today ? "T" : d === t.deliveryDay ? "D+1" : "";
    const pending = d === t.deliveryDay && t.d1Status !== "published";
    return th(
      `${n}<span class="hm"> ${d2(d).split(" ")[1]}</span>${tag ? `<br><span style="color:${pending ? C.warn : C.accent};">${tag}</span>` : ""}`,
      "right",
      `width:${Math.floor(62 / t.days.length)}%;font-size:10px;`,
    );
  };
  const rows = t.lines
    .map((l) => {
      const label = `<b>${e(l.point)}</b> <span style="color:${l.reverse ? "#C4B5FD" : C.temp};">${e(l.direction)}${l.reverse ? " ↩" : ""}</span><br>${muted(l.side ? `<span class="hm">${e(l.tso)} · </span>${l.side} side` : e(l.tso), 10)}`;
      const vals = l.values
        .map((v) =>
          ok(v) && v > 0
            ? barCell(v, t.max, l.reverse, "font-size:11px;")
            : `<td class="tv" align="right" style="font-size:11px;padding:6px 2px;border-bottom:1px solid ${C.border};color:#3B4B5B;">·</td>`,
        )
        .join("");
      return `<tr>${cell(label, "left", "font-size:12px;line-height:15px;")}${vals}</tr>`;
    })
    .join("");
  const total = `<tr>${cell("<b>Total booked</b>", "left", `border-top:1px solid ${C.muted};font-size:12px;`)}${t.totals
    .map((v) => `<td class="tv" align="right" style="font-size:11px;padding:6px 2px;border-top:1px solid ${C.muted};border-bottom:1px solid ${C.border};">${v > 0 ? `<b>${v.toFixed(2)}</b>` : muted("·")}</td>`)
    .join("")}</tr>`;
  const status =
    t.d1Status === "pending"
      ? ` D+1 (${d2(t.deliveryDay)}) results not yet published.`
      : t.d1Status === "unavailable"
        ? ` D+1 results could not be read.`
        : "";
  return (
    `<div style="height:14px;line-height:14px;font-size:0;">&nbsp;</div>` +
    `<div style="font-size:11px;letter-spacing:.6px;text-transform:uppercase;color:${C.muted};font-weight:600;margin-bottom:2px;">Daily bookings tracker · RBP day-ahead · mcm/d</div>` +
    (t.failed.length
      ? `<div style="font-size:12px;color:${C.warn};margin:2px 0 4px;">RBP could not be read for ${e(t.failed.join(", "))}: bookings there are unknown, not zero.</div>`
      : "") +
    table(`<tr>${th("Point · side", "left")}${t.days.map(dayHead).join("")}</tr>${rows}${total}`) +
    note(
      `Blue = flow direction, purple ↩ = reverse. Column height = booked volume on one common scale; · = no daily booking. Each border side is its own auction; a bundled product shows on both sides, the total counts each point and direction once (larger side). Within-day auctions and long-term contracts are not included.${status}`,
    )
  );
}

/** Capacity booked in RBP monthly auctions; only borders with a booking are listed. */
function monthlyTable(m: MonthlyCapacity) {
  const latest = m.months[m.months.length - 1];
  const showShare = m.lines.some((l) => ok(l.offered));
  const share = (l: MonthlyCapacity["lines"][number]) => {
    const p = offeredShare(l.byMonth[latest.key], l.offered);
    return p === null ? muted("·") : `<b>${p}</b><br>${muted(`of ${l.offered! < 0.005 ? "&lt;0.01" : l.offered!.toFixed(2)}`, 10)}`;
  };
  const max = Math.max(0.01, ...m.lines.flatMap((l) => Object.values(l.byMonth).filter(ok)));
  const rows = m.lines
    .map(
      (l) =>
        `<tr>${cell(`<b>${e(l.label).replace(/\S+→\S+( ↩)?$/, (d) => `<span style="font-weight:400;color:${l.reverse ? "#C4B5FD" : C.temp};">${d}</span>`)}</b>${l.sub ? `<br>${muted(e(l.sub), 10)}` : ""}`, "left", "font-size:12px;line-height:15px;")}${m.months
          .map((mo) => {
            const v = l.byMonth[mo.key];
            // Same column fill as the daily tracker, on one scale across the table.
            if (!(ok(v) && v > 0))
              return `<td class="tv" align="right" style="font-size:12px;padding:6px 4px;border-bottom:1px solid ${C.border};color:#3B4B5B;">·</td>`;
            return barCell(v, max, l.reverse, "font-size:12px;font-weight:600;");
          })
          .join("")}${showShare ? cell(share(l), "right", "font-size:12px;line-height:15px;") : ""}</tr>`,
    )
    .join("");
  return (
    `<div style="height:14px;line-height:14px;font-size:0;">&nbsp;</div>` +
    `<div style="font-size:11px;letter-spacing:.6px;text-transform:uppercase;color:${C.muted};font-weight:600;margin-bottom:2px;">Monthly bookings · RBP monthly auctions · mcm/d</div>` +
    (m.incomplete?.length
      ? `<div style="font-size:12px;color:${C.warn};margin:2px 0 4px;">RBP could not be read for ${e(m.incomplete.join(", "))}: monthly bookings may be incomplete.</div>`
      : "") +
    (m.lines.length ? table(
      `<tr>${th("Point · side", "left")}${m.months.map((mo) => th(e(mo.label))).join("")}${showShare ? th(`${e(latest.label)} % of offer`) : ""}</tr>${rows}`,
    ) : "") +
    note("Column height = booked volume, on this table's own scale. Allocated capacity in force for the whole month; only borders with a booking. % of offer = booked share of the capacity offered in the newest month's auction; · = not offered or not published.")
  );
}

// ------------------------------------------------------------------ email

export interface EmailOptions {
  /** Signed-in dashboard (no newsletter token). */
  dashboardUrl: string | null;
  /** cid images the sender attaches; a missing one is simply left out. */
  images: { demandChart: boolean; map: boolean };
  /** Further chart screenshots per section (cid ids the sender attaches), shown at its end. */
  extraImages?: Partial<Record<BriefSectionId, Array<{ id: string; alt: string }>>>;
}

export function renderEmail(b: Brief, opt: EmailOptions): { html: string; text: string } {
  const has = (id: BriefSectionId) => b.sections.find((s) => s.id === id);
  // Sections are rendered by id and emitted in the brief's order (b.sections).
  const built = new Map<BriefSectionId, string>();
  const section = (id: BriefSectionId, html: () => string, right = "") => {
    const s = has(id);
    const extra = (opt.extraImages?.[id] ?? [])
      .map((x) => `<div style="height:12px;line-height:12px;font-size:0;">&nbsp;</div>${image(x.id, x.alt)}`)
      .join("");
    if (s) built.set(id, sectionHeader(s.n, s.title, right) + body(html() + extra));
  };

  // 01 snapshot
  section("snapshot", () => kpiGrid(b.kpis) + signalList(b.signals));

  // 02 capacity bookings
  section(
    "bookings",
    () =>
      (b.tracker ? trackerTable(b.tracker) : "") +
      (b.monthly && (b.monthly.lines.length || b.monthly.incomplete?.length) ? monthlyTable(b.monthly) : ""),
    `day-ahead to ${dm(b.dates.deliveryDay)} · mcm/d`,
  );

  // demand
  section(
    "demand",
    () => {
      const d = b.demand;
      const showRev = d.revisedAgainst !== null;
      return [
        opt.images.demandChart
          ? image("demand-chart", `Forecast Serbian gas demand ${dm(d.from)} to ${dm(d.to)} (bars, mcm/d) and Belgrade temperature (line, °C)`)
          : "",
        `<div style="height:6px;line-height:6px;font-size:0;">&nbsp;</div>`,
        demandTable(d.rows, showRev),
        stats([
          [`7-day avg${d.complete ? "" : " (partial)"}`, `${fx(d.avg)} <span style="font-size:11px;color:${C.muted};">mcm/d</span>`],
          ["Peak", d.peak ? `${d.peak.demand.toFixed(1)} · ${d2(d.peak.date)}` : "—"],
          ["Peak vs today", pct(d.peakVsTodayPct)],
          [`7-day total${d.complete ? "" : " (partial)"}`, `${fx(d.total, 0)} <span style="font-size:11px;color:${C.muted};">mcm</span>`],
        ]),
        note(
          `Model-based forecast (${e(b.model.demand)}); ${e(b.model.weather)} as weather proxy.` +
            (ok(d.hist7Avg) ? ` Previous 7 days averaged ${d.hist7Avg.toFixed(1)} mcm/d.` : "") +
            (showRev ? ` Rev. = change vs the ${d2(d.revisedAgainst!)} issue.` : "") +
            (d.complete ? "" : " Some days have no temperature forecast and are left blank."),
        ),
      ].join("");
    },
    `${dm(b.demand.from)} – ${dm(b.demand.to)} · mcm/d`,
  );

  // 03 balance
  section(
    "balance",
    () => {
      const bl = b.balance;
      const max = Math.max(...bl.lines.map((l) => Math.abs(l.value ?? 0)), 1);
      const lines = bl.lines
        .map((l) => {
          const strong = l.key === "imports";
          const color = l.key === "demand" ? C.accentDim : l.key === "imports" ? C.accent : "#2A3B4C";
          return `<tr>${cell(`${strong ? "<b>" : ""}${e(l.label)}${strong ? "</b>" : ""}${l.note ? `<br>${muted(e(l.note), 10)}` : ""}`, "left", strong ? `border-top:1px solid ${C.muted};` : "")}<td width="34%" ${td(`padding:6px;border-bottom:1px solid ${C.border};${strong ? `border-top:1px solid ${C.muted};` : ""}`)}>${ok(l.value) ? bar(Math.abs(l.value) / max, color, 8) : ""}</td>${cell(`${strong ? "<b>" : ""}${ok(l.value) ? (l.value < 0 ? `−${Math.abs(l.value).toFixed(2)}` : l.value.toFixed(2)) : "—"}${strong ? "</b>" : ""}`, "right", strong ? `border-top:1px solid ${C.muted};font-size:15px;` : "")}${cell(badge(l.badge), "right", strong ? `border-top:1px solid ${C.muted};` : "")}</tr>`;
        })
        .join("");
      const cover = [
        [
          "MET nominations at KKD1 (gas)",
          ok(bl.huNominated) ? bl.huNominated.toFixed(2) : "not available",
          ok(bl.huNominated) ? "ACTUAL" : "UNAVAILABLE",
        ],
        [
          "KKD1 day-ahead booked on RBP (capacity)",
          bl.huDayAheadStatus === "pending"
            ? "results pending"
            : bl.huDayAheadStatus === "unavailable"
              ? "RBP not readable"
              : ok(bl.huDayAheadBooked)
                ? bl.huDayAheadBooked.toFixed(2)
                : "none booked",
          bl.huDayAheadStatus === "pending" ? "PENDING" : bl.huDayAheadStatus === "unavailable" ? "UNAVAILABLE" : "ACTUAL",
        ],
        [
          "Not covered by HU nominations",
          ok(bl.uncoveredAfterHu) ? bl.uncoveredAfterHu.toFixed(2) : "—",
          "ESTIMATED",
        ],
      ] as const;
      const coverRows = cover
        .map(([l, v, bd]) => `<tr>${cell(e(l), "left", `color:${C.muted};font-size:12px;`)}${cell(e(v), "right", "font-size:12px;")}${cell(badge(bd as Badge), "right")}</tr>`)
        .join("");
      const curve = b.importCurve;
      const curveRow = curve.some((r) => ok(r.grossImports))
        ? `<div class="hm" style="margin-top:10px;">${table(
            `<tr>${th("Gross imports before storage", "left")}${curve.map((r) => th(d2(r.date))).join("")}</tr><tr>${cell(muted("mcm/d"), "left")}${curve.map((r) => cell(fx(r.grossImports), "right", "font-size:12px;")).join("")}</tr><tr>${cell(muted("cumulative, mcm"), "left")}${curve.map((r) => cell(fx(r.cumulative, 0), "right", `font-size:12px;color:${C.muted};`)).join("")}</tr>`,
          )}</div>`
        : "";
      const q = b.quality;
      const quality =
        q.n7 > 0 || q.latest
          ? ` Forecast check (D+1 import need vs ENTSOG net inflow): ${q.latest ? `${d2(q.latest.day)} ${sgn(q.latest.error)} mcm/d; ` : ""}MAE 7d ${fx(q.mae7, 2)} (n=${q.n7})${q.n30 > q.n7 ? `, 30d ${fx(q.mae30, 2)} (n=${q.n30})` : ""}, bias ${sgn(q.bias30, 2)}.`
          : "";
      return (
        table(lines) +
        `<div style="margin-top:8px;">${table(coverRows)}</div>` +
        curveRow +
        note(
          `Booked capacity is not gas, nominations are not flow; the uncovered part may come via Bulgaria, storage or linepack (assumption, not a confirmed flow). Storage is not modelled beyond D+1.${quality}`,
        )
      );
    },
    `gas day ${dm(b.balance.day)} · mcm/d`,
  );

  // 04 delivered
  section(
    "delivered",
    () => {
      const rows = b.delivered.rows;
      const priced = rows.filter((r) => ok(r.diff));
      const maxDiff = Math.max(...priced.map((r) => r.diff!), 0.01);
      const head = `<tr>${th("Route", "left")}${th("Commodity")}${th("Transport")}${th("Delivered")}${th("", "left", "width:16%;", "c hm")}${th("vs best")}</tr>`;
      const out = rows
        .map((r) => {
          const hi = r.cheapest ? `background:${C.rowHi};` : "";
          return `<tr>${cell(`<b>${e(r.label)}</b>${r.cheapest ? ` <span style="color:${C.good};font-size:10px;font-weight:600;">CHEAPEST</span>` : ""}<br>${muted(`${e(r.hub)}${r.commodityFinal ? "" : " provisional"}${r.tariffStatus === "ESTIMATED" ? " · tariff est." : r.tariffStatus === "STALE" ? " · tariff stale" : ""}`, 10)}`, "left", hi)}${cell(fx(r.commodity, 2), "right", hi)}${cell(fx(r.transport, 2), "right", hi)}${cell(`<b>${fx(r.delivered, 2)}</b>`, "right", hi)}<td class="c hm" ${td(`padding:6px;border-bottom:1px solid ${C.border};${hi}`)}>${ok(r.diff) && r.diff > 0 ? bar(r.diff / maxDiff, "#2A3B4C", 6) : ""}</td>${cell(ok(r.diff) ? (r.cheapest ? `<span style="color:${C.good};">best</span>` : `+${r.diff.toFixed(2)}`) : muted("n/a"), "right", `${hi}font-size:12px;`)}</tr>`;
        })
        .join("");
      return (
        table(head + out) +
        note(
          `€/MWh, delivery ${d2(b.delivered.day)}, day-ahead hub price + daily firm capacity at reserve prices, fuel and fees, up to Transportgas entry. Indicative: capacity availability not checked, so the cheapest route is not necessarily executable.${b.delivered.provisional ? " Includes provisional prices." : ""}`,
        )
      );
    },
    `delivery ${dm(b.delivered.day)} · €/MWh`,
  );

  // 05 hubs
  section(
    "hubs",
    () => {
      const head = `<tr>${th("Hub", "left")}${th("Delivery", "right", "", "c hm")}${th("Price")}${th("Δ d/d")}${th("vs TTF")}${th("7 days")}</tr>`;
      const rows = b.hubs.rows.filter((h) => ok(h.price)).map(hubRow).join("");
      const spreads = b.hubs.spreads.length
        ? `<div style="margin-top:8px;">${table(
            b.hubs.spreads
              .map(
                (s) =>
                  `<tr>${cell(e(s.label), "left", `font-size:12px;color:${C.muted};`)}${cell(d2(s.date), "right", `font-size:12px;color:${C.muted};`)}${cell(`<b>${sgn(s.value, 2)}</b>`)}${cell(`${sgn(s.change, 2)} ${muted("d/d")}`)}</tr>`,
              )
              .join(""),
          )}</div>`
        : "";
      return table(head + rows) + spreads + note("€/MWh day-ahead; spreads only between prices for the same delivery day.");
    },
    "€/MWh",
  );

  // 06 flows
  section(
    "flows",
    () => {
      const f = b.flows;
      const head = `<tr>${th("Point", "left")}${th("Flow")}${th("vs 7d")}${th("Booked")}${th("Util.")}${th("D+1 DA", "right")}</tr>`;
      const rows = f.rows
        .map((r) => {
          const d1 =
            r.d1.status === "booked"
              ? `${fx(r.d1.mcm, 2)}`
              : r.d1.status === "pending"
                ? `<span style="color:${C.warn};">pending</span>`
                : r.d1.status === "unavailable"
                  ? `<span style="color:${C.risk};">n/a</span>`
                  : muted("none");
          const util = ok(r.utilPct) && r.utilPct >= 90 ? `color:${r.utilPct >= 95 ? C.risk : C.warn};font-weight:600;` : "";
          return `<tr>${cell(`<b>${e(r.label)}</b> ${muted(e(r.direction))}`, "left")}${cell(fx(r.flow, 2))}${cell(sgn(r.dev, 2))}${cell(ok(r.bookedPct) ? `${Math.round(r.bookedPct)}%` : "—")}${cell(ok(r.utilPct) ? `${Math.round(r.utilPct)}%` : "—", "right", util)}${cell(d1)}</tr>`;
        })
        .join("");
      const net = `<tr>${cell("<b>Net into Serbia</b>", "left", `border-top:1px solid ${C.muted};`)}${cell(`<b>${fx(f.net.net, 2)}</b>`, "right", `border-top:1px solid ${C.muted};`)}${cell(sgn(f.net.change, 2), "right", `border-top:1px solid ${C.muted};`)}<td colspan="3" ${td(`font-size:10px;color:${C.muted};padding:6px;border-top:1px solid ${C.muted};border-bottom:1px solid ${C.border};`)}>entry − Horgoš exit − Bosnia (model)</td></tr>`;
      return (
        (opt.images.map
          ? `${image("map-flows", `Physical gas flows around Serbia, gas day ${dm(f.net.day)}`, 560)}<div style="height:8px;line-height:8px;font-size:0;">&nbsp;</div>`
          : "") +
        table(head + rows + net) +
        note(
          `mcm/d, ENTSOG physical flow on gas day ${dm(f.net.day)}${b.dates.flowComplete ? "" : " (incomplete)"}; vs 7d = deviation from the 7 days before. Booked and Util. = firm booked and flow as % of firm technical capacity. D+1 DA = RBP day-ahead capacity for ${dm(b.dates.deliveryDay)} (larger side); "none" means no daily auction booking, not no supply.`,
        )
      );
    },
    `gas day ${dm(b.flows.net.day)} · mcm/d`,
  );

  // 07 storage
  section(
    "storage",
    () => {
      const s = b.storage;
      const head = `<tr>${th("Site", "left")}${th("Stock mcm")}${th("Full")}${th("w/w")}${th("Withdr.")}${th("Trend", "right", "", "c hm")}${th("", "right")}</tr>`;
      const serbian = s.serbian.sites.filter((x) => ok(x.stock)).map((x) => storageRow(x, "mcm")).join("");
      const total = s.serbian.total
        ? `<tr>${cell("<b>Serbian-controlled total</b>", "left")}${cell(`<b>${s.serbian.total.stock.toFixed(0)}</b>`)}<td colspan="5" ${td(`font-size:10px;color:${C.muted};padding:6px;border-bottom:1px solid ${C.border};`)}>both sites, gas day ${d2(s.serbian.total.date)}</td></tr>`
        : "";
      const regional = s.regional.filter((x) => ok(x.pctFull));
      const reg = regional.length
        ? `<div style="margin-top:10px;">${table(
            `<tr>${th("AGSI+", "left")}${regional.map((x) => th(e(x.label))).join("")}</tr><tr>${cell(muted("% full"), "left")}${regional.map((x) => cell(`${x.pctFull!.toFixed(1)}`)).join("")}</tr><tr>${cell(muted("pp w/w"), "left")}${regional.map((x) => cell(sgn(x.weekChange, 1), "right", `color:${C.muted};font-size:12px;`)).join("")}</tr>`,
          )}</div>`
        : "";
      return (
        (serbian ? table(head + serbian + total) : "") +
        reg +
        note(
          "Banatski Dvor and Srbijagas stock in Hungary are estimates from flows and reported anchors, not AGSI observations; they are not added up unless both are for the same gas day. Withdrawal in mcm/d.",
        )
      );
    },
  );

  // 08 arbitrage
  section(
    "arbitrage",
    () => {
      const t = b.transit;
      if (t.collapsed)
        return `<div ${td("font-size:13px;line-height:19px;")}>Both transit directions are below break-even: ${t.rows
          .map((r) => `${e(r.label)} ${sgn(r.netMargin, 2)}`)
          .join("; ")} €/MWh net for ${dm(t.rows[0]?.day)}.</div>${note("Spread between hubs minus daily transport at reserve prices; indicative, capacity not checked. Details on the dashboard.")}`;
      const head = `<tr>${th("Route", "left")}${th("Spread")}${th("Break-even")}${th("Net")}${th("To profit")}${th("Trend")}</tr>`;
      return (
        table(
          head +
            t.rows
              .map(
                (r) =>
                  `<tr>${cell(`<b>${e(r.label)}</b>`, "left")}${cell(sgn(r.spread, 2))}${cell(fx(r.breakEven, 2))}${cell(`<b style="color:${ok(r.netMargin) && r.netMargin >= 0 ? C.good : C.text};">${sgn(r.netMargin, 2)}</b>`)}${cell(ok(r.distance) && r.distance > 0 ? r.distance.toFixed(2) : muted("—"))}${cell(`<span style="color:${C.accent};letter-spacing:-1px;">${sparkline(r.spark)}</span>`)}</tr>`,
              )
              .join(""),
        ) + note(`€/MWh for ${dm(t.rows[0]?.day)}; indicative, daily firm capacity at reserve prices, availability not checked.`)
      );
    },
  );

  // 09 news
  section("news", () => {
    const items = b.news
      .map(
        (n) =>
          `<tr><td ${td("padding:6px 0;border-bottom:1px solid " + C.border + ";")}><a href="${e(n.link)}" style="color:${C.text};font-size:14px;font-weight:600;text-decoration:none;">${e(n.title)}</a> ${muted(e(n.source ?? ""))}<div ${td(`font-size:12px;color:${C.muted};margin-top:2px;`)}>${e(n.implication)}</div></td></tr>`,
      )
      .join("");
    const g2p = b.gasToPower && ok(b.gasToPower.mcm)
      ? note(`Gas-to-power ${b.gasToPower.mcm.toFixed(2)} mcm/d (${dm(b.gasToPower.day)}, ${e(b.gasToPower.note)}).`)
      : "";
    return table(items) + g2p;
  });

  const dates = [
    `Flows: gas day ${dm(b.dates.flowDay)}${b.dates.flowComplete ? "" : " (incomplete)"}`,
    `Prices: delivery ${dm(b.dates.priceDay)}`,
    `Demand: ${dm(b.demand.from)} – ${dm(b.demand.to)}`,
  ];
  const button = opt.dashboardUrl
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto;"><tr><td bgcolor="${C.accent}" style="background:${C.accent};border-radius:6px;"><a href="${e(opt.dashboardUrl)}" style="display:inline-block;padding:10px 22px;font-family:${FONT};font-size:14px;font-weight:600;color:#06201C;text-decoration:none;">Open full dashboard</a></td></tr></table>`
    : "";

  const html = `<!doctype html>
<html lang="en-GB" xmlns="http://www.w3.org/1999/xhtml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>${e(b.subject)}</title>
<!--[if mso]><style>table,td,div,p,a,span{font-family:Segoe UI,Arial,sans-serif !important;}</style><![endif]-->
<style>@media (max-width:480px){.hm{display:none !important;}.c{padding:5px 3px !important;}.tv{font-size:10px !important;padding:5px 1px !important;}.tb{font-size:10px !important;padding:1px 1px 0 !important;}.wrap{padding-left:10px !important;padding-right:10px !important;}}</style>
</head>
<body style="margin:0;padding:0;background:${C.bg};" bgcolor="${C.bg}">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${C.bg};">${e(b.preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.bg}" style="background:${C.bg};"><tr><td align="center" bgcolor="${C.bg}">
<!--[if mso]><table role="presentation" width="${EMAIL_WIDTH}" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="${EMAIL_WIDTH}" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.bg}" style="max-width:${EMAIL_WIDTH}px;width:100%;background:${C.bg};font-family:${FONT};color:${C.text};font-variant-numeric:tabular-nums;">
<tr><td style="padding:22px 16px 4px;" bgcolor="${C.bg}">
<div ${td(`font-size:12px;letter-spacing:3px;font-weight:700;color:${C.accent};`)}>SERBIA GAS DAILY</div>
<div ${td(`font-size:22px;line-height:28px;font-weight:600;margin-top:2px;`)}>${e(longDate(b.dates.publication))}</div>
<div ${td(`font-size:12px;color:${C.muted};margin-top:4px;`)}>${dates.map(e).join(" &nbsp;·&nbsp; ")}</div>
</td></tr>
${b.sections.map((x) => built.get(x.id) ?? "").join("\n")}
<tr><td style="padding:26px 16px 8px;" bgcolor="${C.bg}">${button}</td></tr>
<tr><td style="padding:8px 16px 24px;" bgcolor="${C.bg}">
${b.dataStatus.length ? `<div ${td(`font-size:11px;color:${C.warn};margin-bottom:6px;`)}>Data status: ${e(b.dataStatus.join("; "))}.</div>` : ""}
<div ${td(`font-size:11px;line-height:15px;color:${C.muted};`)}>Sources: ENTSOG, RBP, GIE AGSI+, EEX, CEGH, Balkan Gas Hub, CEEGEX, HEnEx, BRM, ENTSO-E, Open-Meteo. Figures marked ESTIMATED or FORECAST are model results; missing values are shown as —, never as zero. Methodology on the dashboard.</div>
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body></html>`;

  return { html, text: renderText(b) };
}

// ------------------------------------------------------------------ plain text

export function renderText(b: Brief): string {
  const L: string[] = [];
  const has = (id: BriefSectionId) => b.sections.find((s) => s.id === id);
  const head = (id: BriefSectionId) => {
    const s = has(id)!;
    L.push("", `${String(s.n).padStart(2, "0")} ${s.title.toUpperCase()}`);
  };
  L.push(
    "SERBIA GAS DAILY",
    longDate(b.dates.publication),
    `Flows: gas day ${dm(b.dates.flowDay)} · Prices: delivery ${dm(b.dates.priceDay)} · Demand: ${dm(b.demand.from)} – ${dm(b.demand.to)}`,
  );
  if (has("snapshot")) {
    head("snapshot");
    for (const k of b.kpis)
      L.push(
        `- ${k.label}: ${ok(k.value) ? k.value.toFixed(k.digits) : "—"} ${k.unit}` +
          (ok(k.delta) ? ` (${sgn(k.delta, k.deltaDigits)}${k.deltaUnit}${ok(k.deltaPct) ? `, ${pct(k.deltaPct)}` : ""} ${k.deltaLabel})` : "") +
          ` [${k.badge}]`,
      );
    for (const s of b.signals) L.push(`${s.level === "critical" ? "!!" : "*"} ${s.text}`);
  }
  if (has("bookings")) {
    head("bookings");
    if (b.tracker) {
      L.push(`Daily bookings (RBP day-ahead), ${b.tracker.days.map(d2).join(" | ")}:`);
      for (const l of b.tracker.lines.filter((x) => x.values.some((v) => ok(v) && v > 0)))
        L.push(`  ${l.point} ${l.direction} (${l.tso}): ${l.values.map((v) => (ok(v) && v > 0 ? v.toFixed(2) : "·")).join(" | ")}`);
      L.push(`  Total: ${b.tracker.totals.map((v) => (v > 0 ? v.toFixed(2) : "·")).join(" | ")}`);
    }
    if (b.monthly?.lines.length) {
      L.push(`Monthly bookings (RBP), ${b.monthly.months.map((m) => m.label).join(" | ")}:`);
      for (const l of b.monthly.lines)
        L.push(`  ${l.label}${l.sub ? ` (${l.sub})` : ""}: ${b.monthly.months.map((m) => (ok(l.byMonth[m.key]) ? l.byMonth[m.key]!.toFixed(2) : "·")).join(" | ")}${ok(l.offered) ? ` · ${offeredShare(l.byMonth[b.monthly.months.at(-1)!.key], l.offered)!.replace("&lt;", "<").replace("&gt;", ">")} of ${l.offered.toFixed(2)} offered` : ""}`);
    }
  }
  if (has("demand")) {
    head("demand");
    L.push("Gas day   Temp    Demand  dDoD   vs today");
    for (const r of b.demand.rows)
      L.push(
        `${d2(r.date).padEnd(8)} ${(ok(r.temperature) ? `${r.temperature.toFixed(1)}C` : "—").padStart(6)} ${fx(r.demand).padStart(7)} ${sgn(r.dod).padStart(6)} ${pct(r.vsTodayPct).padStart(8)}${r.isPeak ? "  peak" : ""}`,
      );
    L.push(
      `7-day avg ${fx(b.demand.avg)} mcm/d · peak ${b.demand.peak ? `${b.demand.peak.demand.toFixed(1)} on ${d2(b.demand.peak.date)}` : "—"} (${pct(b.demand.peakVsTodayPct)} vs today) · total ${fx(b.demand.total, 0)} mcm${b.demand.complete ? "" : " (partial)"}`,
    );
  }
  if (has("balance")) {
    head("balance");
    for (const l of b.balance.lines) L.push(`${l.label.padEnd(30)} ${fx(l.value, 2).padStart(7)}  [${l.badge}]`);
    L.push(`MET nominations KKD1: ${fx(b.balance.huNominated, 2)} · KKD1 day-ahead booked: ${b.balance.huDayAheadStatus === "published" ? fx(b.balance.huDayAheadBooked, 2) : b.balance.huDayAheadStatus}`);
  }
  if (has("flows")) {
    head("flows");
    for (const r of b.flows.rows)
      L.push(`${r.label} ${r.direction}: ${fx(r.flow, 2)} (${sgn(r.dev, 2)} vs 7d) · util ${ok(r.utilPct) ? `${Math.round(r.utilPct)}%` : "—"} · D+1 DA ${r.d1.status === "booked" ? fx(r.d1.mcm, 2) : r.d1.status}`);
    L.push(`Net into Serbia: ${fx(b.flows.net.net, 2)} (${sgn(b.flows.net.change, 2)} vs 7d), gas day ${dm(b.flows.net.day)}`);
  }
  if (has("storage")) {
    head("storage");
    for (const s of b.storage.serbian.sites.filter((x) => ok(x.stock)))
      L.push(`${s.label}: ${fx(s.stock, 0)} mcm (${sgn(s.weekChange, 0)} w/w) [${s.badge}]`);
    for (const s of b.storage.regional.filter((x) => ok(x.pctFull)))
      L.push(`${s.label}: ${s.pctFull!.toFixed(1)}% (${sgn(s.weekChange, 1)} pp w/w)`);
  }
  if (has("delivered")) {
    head("delivered");
    for (const r of b.delivered.rows)
      L.push(`${r.cheapest ? ">" : " "} ${r.label.padEnd(24)} ${fx(r.delivered, 2).padStart(7)} €/MWh${ok(r.diff) && r.diff > 0 ? ` (+${r.diff.toFixed(2)})` : ""}`);
    L.push(`Delivery ${d2(b.delivered.day)}; indicative, capacity availability not checked.`);
  }
  if (has("hubs")) {
    head("hubs");
    for (const h of b.hubs.rows.filter((x) => ok(x.price)))
      L.push(`${h.hub.padEnd(7)} ${h.date ? d2(h.date) : "—"} ${fx(h.price, 2)}${h.provisional ? " prov." : ""} (${sgn(h.change, 2)} d/d${h.hub === "TTF" ? "" : `, ${sgn(h.spreadTtf, 2)} vs TTF`})`);
    for (const s of b.hubs.spreads) L.push(`${s.label}: ${sgn(s.value, 2)} (${d2(s.date)})`);
  }
  if (has("arbitrage")) {
    head("arbitrage");
    for (const r of b.transit.rows) L.push(`${r.label}: net ${sgn(r.netMargin, 2)} €/MWh (spread ${sgn(r.spread, 2)}, break-even ${fx(r.breakEven, 2)})`);
  }
  if (has("news")) {
    head("news");
    for (const n of b.news) L.push(`- ${n.title}${n.source ? ` (${n.source})` : ""}: ${n.implication}`, `  ${n.link}`);
  }
  if (b.dataStatus.length) L.push("", `Data status: ${b.dataStatus.join("; ")}.`);
  return L.join("\n");
}
