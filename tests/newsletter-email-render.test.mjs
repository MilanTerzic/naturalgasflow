import { test } from "node:test";
import assert from "node:assert/strict";
import { assembleBrief } from "../src/lib/newsletter/brief.ts";
import { offeredShare, renderEmail, sparkline } from "../src/lib/newsletter/email-render.ts";
import { demandChartSvg } from "../src/lib/newsletter/demand-chart.ts";
import { withImages } from "../scripts/newsletter/email-html.mjs";
import { D1, FLOW_DAY, TODAY, fixtureParts, fixtureTracker } from "./fixtures/newsletter-brief-input.mjs";

const make = (over = {}) =>
  assembleBrief({
    today: TODAY,
    deliveryDay: D1,
    flowDay: FLOW_DAY,
    flowComplete: true,
    domestic: 0.5,
    news: [],
    gasToPower: null,
    critical: [],
    dataStatus: [],
    model: { demand: "HDD model", weather: "Belgrade daily mean temperature" },
    ...fixtureParts(),
    ...over,
  });
const render = (b = make(), opt = {}) =>
  renderEmail(b, { dashboardUrl: "https://app.example/", images: { demandChart: true, map: true }, ...opt });

test("email: compact, email-safe, numbered sections without §", () => {
  const { html } = render();
  assert.ok(Buffer.byteLength(html) < 90_000, `html ${Buffer.byteLength(html)} B`);
  assert.doesNotMatch(html, /<script|display:\s*grid|@import|<link /i);
  assert.doesNotMatch(html, /§/);
  for (const n of ["01", "02", "03", "04", "05", "06", "07", "08"]) assert.match(html, new RegExp(`>${n}<`));
  assert.doesNotMatch(html, />09</); // no news: section hidden, no "no news" text
  assert.doesNotMatch(html, /no news/i);
  assert.match(html, /SERBIA GAS DAILY/);
  assert.match(html, /Tuesday, 22 December 2026/);
  assert.match(html, /<!--\[if mso\]>/);
  assert.match(html, /bgcolor="#0B1118"/);
});

test("email: header keeps publication, flow, price and demand dates apart", () => {
  const { html } = render();
  assert.match(html, /Flows: gas day Sun 20 Dec/);
  assert.match(html, /Prices: delivery Wed 23 Dec/);
  assert.match(html, /Demand: Tue 22 Dec – Mon 28 Dec/);
});

test("email: key figures present as text (readable with images blocked)", () => {
  const { html } = render();
  for (const v of ["10.1", "9.50", "67.82", "68.41", "72.14", "68.94", "+19%", "13.2", "81"]) assert.ok(html.includes(v), v);
  assert.match(html, /alt="Forecast Serbian gas demand/);
  assert.match(html, /PROVISIONAL/);
});

test("email: missing, pending and unavailable are distinct from zero", () => {
  const { html } = render();
  assert.match(html, /pending/); // Kalotina D+1 day-ahead not yet published
  assert.match(html, />n\/a</); // KKD2 RBP not readable
  assert.match(html, /none/); // Kireevo: no daily booking (not "no supply")
  assert.match(html, /not no supply/);
  assert.doesNotMatch(html, /<b>HEnEx<\/b>/); // hub without a price is left out, not shown as 0
});

test("email: images only when captured; no dashboard button without a URL; no token", () => {
  const { html } = render(make(), { dashboardUrl: null, images: { demandChart: false, map: false } });
  assert.doesNotMatch(html, /cid:/);
  assert.doesNotMatch(html, /Open full dashboard/);
  const withUrl = render().html;
  assert.match(withUrl, /href="https:\/\/app\.example\/"/);
  assert.doesNotMatch(withUrl, /token=/);
  const stripped = withImages({ html: withUrl, text: "t" }, [{ id: "demand-chart" }]);
  assert.match(stripped.html, /cid:demand-chart/);
  assert.doesNotMatch(stripped.html, /cid:map-flows/);
});

test("email: news shown (max three, escaped) and critical warnings always on top", () => {
  const news = [1, 2, 3].map((k) => ({
    title: `<b>Headline ${k}</b>`,
    source: "Src",
    link: `https://n.example/${k}`,
    implication: "Tighter BG supply.",
  }));
  const { html, text } = render(make({ news, critical: ["RBP read failed for Kalotina."] }));
  assert.match(html, />09</);
  assert.match(html, /&lt;b&gt;Headline 1&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<b>Headline 1<\/b>/);
  // (the preheader at the very top repeats the lead signal; compare within the signal list)
  assert.ok(html.indexOf("RBP read failed") < html.lastIndexOf("Demand rises"));
  assert.match(text, /!! RBP read failed for Kalotina\./);
});

test("plain text: every section with its figures", () => {
  const { text } = render();
  assert.match(text, /^SERBIA GAS DAILY/);
  assert.match(text, /02 SERBIAN DEMAND OUTLOOK/);
  assert.match(text, /Required net imports\s+9\.50/);
  assert.match(text, /> HU → RS via KKD1\s+67\.82/);
  assert.match(text, /peak 13\.2 on 27 Dec \(\+55% vs today\)/);
});

test("demand chart: bars, temperature line, D+1 and peak annotated, 7-day reference", () => {
  const svg = demandChartSvg(make().demand);
  assert.match(svg, /^<svg/);
  assert.equal((svg.match(/<rect x=/g) ?? []).length, 7);
  assert.match(svg, /peak 13\.2/);
  assert.match(svg, /D\+1/);
  assert.match(svg, /<polyline/);
  assert.match(svg, /prev\. 7-day avg 8\.9/);
});

test("sparkline: scaled blocks, empty for fewer than two points", () => {
  assert.equal(sparkline([1, 2, 3]), "▁▅█");
  assert.equal(sparkline([5]), "");
  assert.equal(sparkline([2, 2]), "▄▄");
});

test("email: native bookings tracker and monthly table are section 02; prices after storage", () => {
  const monthly = {
    months: [{ key: "2026-12", label: "Dec" }, { key: "2027-01", label: "Jan" }],
    lines: [{ label: "Kiskundorozsma 1 HU→RS", sub: "FGSZ · HU side", byMonth: { "2026-12": 0.73, "2027-01": 0.5 }, offered: 2 }],
  };
  const { html, text } = render(make({ monthly, tracker: fixtureTracker() }));
  assert.doesNotMatch(html, /cid:bookings/);
  assert.match(html, /Daily bookings tracker · RBP day-ahead/);
  assert.match(html, /Monthly bookings · RBP monthly auctions/);
  assert.match(html, /Jan % of offer/);
  assert.match(html, /<b>25%<\/b><br><span[^>]*>of 2\.00</);
  assert.doesNotMatch(html, /Prem\./);
  assert.match(text, /25% of 2\.00 offered/);
  assert.match(html, /results not yet published/);
  assert.equal((html.match(/>0\.73</g) ?? []).length >= 8, true); // 7 tracker days + monthly
  const order = ["Market snapshot", "Capacity bookings, daily and monthly", "Daily bookings tracker", "Monthly bookings · RBP", "Serbian demand outlook", "Physical flows and capacity", "Serbian and regional gas storage", "Delivered gas prices", "Regional hub prices"];
  const pos = order.map((t) => html.indexOf(t));
  assert.deepEqual([...pos].sort((a, b) => a - b), pos, pos.join(","));
  assert.match(text, /Kiskundorozsma 1 HU→RS \(FGSZ\): 0\.73/);
  assert.ok(text.indexOf("07 DELIVERED") > text.indexOf("06 SERBIAN AND REGIONAL"));
  assert.ok(text.indexOf("02 CAPACITY BOOKINGS") > 0 && text.indexOf("Daily bookings (RBP") < text.indexOf("03 SERBIAN DEMAND"));
});

test("email: monthly table warns when RBP could not be read for a point, even with no lines", () => {
  const base = { months: [{ key: "2026-12", label: "Dec" }] };
  const withLines = render(
    make({ monthly: { ...base, incomplete: ["Kalotina / Dimitrovgrad"], lines: [{ label: "Kireevo BG→RS", byMonth: { "2026-12": 2.77 } }] } }),
  ).html;
  assert.match(withLines, /RBP could not be read for Kalotina \/ Dimitrovgrad: monthly bookings may be incomplete/);
  const empty = render(make({ monthly: { ...base, incomplete: ["Kalotina / Dimitrovgrad"], lines: [] } })).html;
  assert.match(empty, /monthly bookings may be incomplete/);
  const fine = render(make({ monthly: { ...base, lines: [] } })).html;
  assert.doesNotMatch(fine, /Monthly bookings · RBP/);
});

test("email: chart screenshots go to the end of their own section, in section order", () => {
  const { html } = renderEmail(make({ gasToPower: { day: TODAY, mcm: 0.4, note: "estimate" } }), {
    dashboardUrl: null,
    images: { demandChart: true, map: true },
    extraImages: {
      flows: [{ id: "capacity", alt: "Capacity" }],
      storage: [{ id: "hu-storage", alt: "Srbijagas storage" }],
      news: [{ id: "gas-to-power", alt: "Gas-to-power" }],
      delivered: [],
    },
  });
  const at = (s) => html.indexOf(s);
  assert.ok(at("cid:capacity") > at("Net into Serbia") && at("cid:capacity") < at("Serbian and regional gas storage"));
  assert.ok(at("cid:hu-storage") > at("Serbian and regional gas storage") && at("cid:hu-storage") < at("Delivered gas prices"));
  assert.ok(at("cid:gas-to-power") > at("Market news"));
  assert.match(html, />09</); // news section shown for gas-to-power alone
});

test("email: daily and monthly bookings are columns as high as the booked volume, without CSS gradients", () => {
  const { html } = render(
    make({
      tracker: fixtureTracker(),
      monthly: {
        months: [{ key: "2026-12", label: "Dec" }, { key: "2027-01", label: "Jan" }],
        lines: [{ label: "Kireevo BG→RS", byMonth: { "2026-12": 2.77, "2027-01": null } },
          { label: "Kireevo RS→BG ↩", reverse: true, byMonth: { "2026-12": 1.385, "2027-01": null } }],
      },
    }),
  );
  const row = html.slice(html.indexOf("Monthly bookings · RBP"));
  assert.match(row, /height="40" bgcolor="#2B5797"[^>]*>2\.77</);
  assert.match(row, /height="20" bgcolor="#6D3FA8"[^>]*>1\.3[89]</); // reverse, half the max
  const daily = html.slice(html.indexOf("Daily bookings tracker"), html.indexOf("Monthly bookings · RBP"));
  assert.match(daily, /height="40" bgcolor="#2B5797"[^>]*>0\.73</);
  assert.match(daily, />0\.09<\/td><\/tr><tr><td height="5" bgcolor="#2B5797"/); // too low for the figure: above
  assert.doesNotMatch(html, /linear-gradient/);
});

test("email: a tiny booking shows as <0.01, never as 0.00", () => {
  const { html } = render(
    make({
      monthly: {
        months: [{ key: "2026-12", label: "Dec" }],
        lines: [{ label: "Serbia VP Gastrans→Transportgas", byMonth: { "2026-12": 0.002 } }],
      },
    }),
  );
  const part = html.slice(html.indexOf("Monthly bookings · RBP"), html.indexOf("Serbian demand outlook"));
  assert.match(part, /&lt;0\.01/);
  assert.doesNotMatch(part, />0\.00</);
});

test("share of offered: no rounding to 0% or 100%, unknown offer is not 0%", () => {
  assert.equal(offeredShare(1.52, 2.54), "60%");
  assert.equal(offeredShare(null, 2.33), "0%");
  assert.equal(offeredShare(0.005, 2.33), "&lt;1%");
  assert.equal(offeredShare(2.325, 2.33), "&gt;99%");
  assert.equal(offeredShare(2.3295, 2.3295), "100%");
  assert.equal(offeredShare(1, null), null);
});

test("email: snapshot KPI cards are a two-column table that survives an Outlook forward", () => {
  const { html } = render();
  // A forward drops conditional comments and <style>; the cards must still pair up.
  const fw = html.replace(/<!--\[if mso\]>[\s\S]*?<!\[endif\]-->/g, "").replace(/<style>[\s\S]*?<\/style>/g, "");
  const kpiCells = fw.match(/<td class="kpi"/g) ?? [];
  assert.equal(kpiCells.length, make().kpis.length);
  assert.doesNotMatch(html, /class="kpi"[^>]*display:inline-block/);
  assert.doesNotMatch(html, /<!--\[if mso\]><td width="\d+" valign="top">/);
  assert.match(fw, /<td class="kpi" width="50%"/);
});
