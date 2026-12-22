// Local preview of the newsletter email from the test fixture (no network, nothing sent):
//   bun scripts/newsletter/preview-fixture.ts [outDir]
// Writes email.html (cid: images as in the real email), email-browser.html (images as files),
// email.txt and demand-chart.svg. The flow map is a labelled placeholder here; in the real
// email it is a screenshot of the live map.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assembleBrief } from "../../src/lib/newsletter/brief";
import { demandChartSvg } from "../../src/lib/newsletter/demand-chart";
import { renderEmail } from "../../src/lib/newsletter/email-render";
import { D1, FLOW_DAY, TODAY, fixtureParts, fixtureTracker } from "../../tests/fixtures/newsletter-brief-input.mjs";

const out = process.argv[2] ?? "newsletter-preview";
mkdirSync(out, { recursive: true });
const p = fixtureParts();
const brief = assembleBrief({
  today: TODAY,
  deliveryDay: D1,
  flowDay: FLOW_DAY,
  flowComplete: true,
  domestic: 0.5,
  ...p,
  news: [
    {
      title: "Fixture headline: Bulgartransgaz schedules maintenance at Kireevo",
      source: "Example News",
      link: "https://example.com/news/1",
      implication: "Lower BG→RS capacity on the maintenance days could tighten the Gastrans route.",
    },
  ],
  gasToPower: { day: TODAY, mcm: 0.42, note: "estimate, already inside modelled demand" },
  tracker: fixtureTracker(),
  monthly: {
    months: [
      { key: "2026-12", label: "Dec" },
      { key: "2027-01", label: "Jan" },
    ],
    lines: [
      { label: "Kireevo BG→RS", sub: "Bulgartransgaz · BG side", byMonth: { "2026-12": 2.77, "2027-01": 2.28 }, offered: 3.26 },
      { label: "Kireevo BG→RS", sub: "Gastrans · RS side", byMonth: { "2026-12": 2.28, "2027-01": 1.59 }, offered: 2.28 },
      { label: "Kiskundorozsma 2 RS→HU", sub: "Gastrans · RS side", byMonth: { "2026-12": 1.49, "2027-01": null }, offered: 2.33 },
      { label: "Kiskundorozsma 2 RS→HU", sub: "FGSZ · HU side", byMonth: { "2026-12": 1.52, "2027-01": 1.52 }, offered: 2.54 },
      { label: "Serbia VP Gastrans→Transportgas", sub: "Gastrans", byMonth: { "2026-12": 0.59, "2027-01": 1.59 }, offered: 1.59 },
    ],
  },
  critical: [],
  dataStatus: [],
  model: { demand: "temperature-driven HDD model", weather: "Belgrade daily mean temperature" },
});
const { html, text } = renderEmail(brief, {
  dashboardUrl: "https://example.com/",
  images: { demandChart: true, map: true },
});
const chart = demandChartSvg(brief.demand);
const map = `<svg xmlns="http://www.w3.org/2000/svg" width="560" height="420"><rect width="560" height="420" fill="#111B25" stroke="#223240"/><text x="280" y="214" text-anchor="middle" font-family="Arial" font-size="14" fill="#A1B2C3">Flow map (screenshot of the live map in the real email)</text></svg>`;
writeFileSync(join(out, "demand-chart.svg"), chart);
writeFileSync(join(out, "map-flows.svg"), map);
writeFileSync(join(out, "email.html"), html);
writeFileSync(
  join(out, "email-browser.html"),
  html.replace(/src="cid:([^"]+)"/g, 'src="$1.svg"'),
);
writeFileSync(join(out, "email.txt"), text);
writeFileSync(join(out, "brief.json"), JSON.stringify(brief, null, 2));
console.log(`${brief.subject}\n${brief.preheader}\nhtml ${Buffer.byteLength(html)} B, text ${text.split(/\s+/).length} words → ${out}`);
