import { test } from "node:test";
import assert from "node:assert/strict";
import { buildEmail, sectionList } from "../scripts/newsletter/email-html.mjs";
import { NEWSLETTER_SECTIONS } from "../src/lib/newsletter/headline.ts";

const fallback = NEWSLETTER_SECTIONS.map((s) => ({ id: s.id, title: s.title }));
const info = {
  flowDay: "2026-12-01",
  headline: "Net into Serbia −2.4 mcm/d vs 7-day average (7.1).",
  alerts: ["▲ Kalotina at 98% of technical"],
  summary: ["Line <one> & two"],
  sections: NEWSLETTER_SECTIONS.map((s, i) => ({ id: s.id, n: i + 1, title: s.title })),
};

test("section numbers come from the page and stay fixed when a section is missing", () => {
  const { html, text } = buildEmail({
    today: "2026-12-02",
    info,
    notes: [],
    images: [{ id: "glance" }, { id: "prices" }],
    fallbackSections: fallback,
  });
  assert.match(html, /§6<\/span> Day-ahead hub prices/);
  assert.match(html, /cid:prices/);
  assert.match(text, /In this issue: §1 At a glance · §6 Day-ahead hub prices/);
  assert.match(text, /Not rendered today: §2 Srbijagas storage balance/);
  assert.match(text, /^WHAT CHANGED: Net into Serbia/m);
});

test("Outlook-safe markup and escaped text", () => {
  const { html } = buildEmail({
    today: "2026-12-02",
    info,
    notes: ["Unavailable at send time: prices."],
    images: [{ id: "glance" }],
    fallbackSections: fallback,
  });
  assert.match(html, /bgcolor="#0d1216"/);
  assert.match(html, /<!--\[if mso\]><table role="presentation" width="760"/);
  assert.match(html, /width="728"/);
  assert.match(html, /Line &lt;one&gt; &amp; two/);
  assert.ok(!html.includes("<one>"));
});

test("older pages without metadata sections fall back to the shared list", () => {
  const list = sectionList({}, fallback);
  assert.equal(list[5].n, 6);
  assert.equal(list[5].id, "prices");
  const { html } = buildEmail({
    today: "2026-12-02",
    info: { summary: [] },
    notes: [],
    images: [{ id: "storage" }],
    fallbackSections: fallback,
  });
  assert.match(html, /§12<\/span> Gas storage/);
  assert.ok(!html.includes("What changed"));
});
