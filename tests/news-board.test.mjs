import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decode,
  headlinesPrompt,
  joinRatings,
  newsUrl,
  parseRss,
  selectHeadlines,
} from "../src/lib/newsletter/news.ts";
import { boardFacts, forecastRow, moveRow, spreadSeries } from "../src/lib/gas/arb/board.ts";
import { addDays } from "../src/lib/gas/arb/series.ts";

const RSS = `<?xml version="1.0"?><rss><channel><title>x</title>
<item><title>Bulgaria raises gas price for December - Reuters</title><link>https://news.google.com/rss/articles/a1</link><pubDate>Fri, 27 Nov 2026 09:00:00 GMT</pubDate><source url="https://reuters.com">Reuters</source></item>
<item><title><![CDATA[Hungary &amp; Serbia sign &quot;gas&quot; deal]]></title><link>https://news.google.com/rss/articles/a2</link><pubDate>Thu, 26 Nov 2026 12:00:00 GMT</pubDate><source url="https://x">Portfolio</source></item>
<item><title>Old story - Reuters</title><link>https://news.google.com/rss/articles/a3</link><pubDate>Mon, 16 Nov 2026 12:00:00 GMT</pubDate><source url="https://reuters.com">Reuters</source></item>
<item><title>Bulgaria raises gas price for December</title><link>https://example.com/dup</link><pubDate>Fri, 27 Nov 2026 08:00:00 GMT</pubDate></item>
<item><title>No link</title><pubDate>Fri, 27 Nov 2026 08:00:00 GMT</pubDate></item>
<item><title>Bad link</title><link>javascript:alert(1)</link><pubDate>Fri, 27 Nov 2026 08:00:00 GMT</pubDate></item>
</channel></rss>`;

test("RSS parsing strips the source suffix, decodes entities and rejects bad items", () => {
  const items = parseRss(RSS, "Bulgaria");
  assert.equal(items.length, 4);
  assert.equal(items[0].title, "Bulgaria raises gas price for December");
  assert.equal(items[0].source, "Reuters");
  assert.equal(items[1].title, 'Hungary & Serbia sign "gas" deal');
  assert.equal(decode("a &#233; &#x41; <b>b</b>"), "a é A b");
  assert.match(newsUrl('"Serbia gas"'), /when%3A3d/);
});

test("selection keeps recent, de-duplicated headlines newest first and numbers them", () => {
  const sel = selectHeadlines(parseRss(RSS, "x"), new Date("2026-11-28T12:00:00Z"));
  assert.deepEqual(
    sel.map((h) => [h.id, h.title]),
    [
      [1, "Bulgaria raises gas price for December"],
      [2, 'Hungary & Serbia sign "gas" deal'],
    ],
  );
  assert.equal(sel[0].link, "https://news.google.com/rss/articles/a1");
  assert.match(headlinesPrompt(sel), /^\[1\] 2026-11-27 09:00 UTC · Reuters · Bulgaria/);
});

test("ratings join only to real headline ids, once each, high impact first", () => {
  const sel = selectHeadlines(parseRss(RSS, "x"), new Date("2026-11-28T12:00:00Z"));
  const r = (id, impact) => ({ id, hubs: ["BGH"], direction: "bullish", impact, why: "w" });
  const out = joinRatings(sel, [r(2, "low"), r(99, "high"), r(1, "high"), r(1, "low")]);
  assert.deepEqual(
    out.map((x) => [x.id, x.impact, x.title.slice(0, 8)]),
    [
      [1, "high", "Bulgaria"],
      [2, "low", "Hungary "],
    ],
  );
});

test("price moves: deltas by calendar window, range and percentile", () => {
  const xs = Array.from({ length: 400 }, (_, i) => ({
    date: addDays("2025-10-01", i),
    price: 50 + (i % 20),
  }));
  const m = moveRow("BGH", xs);
  const last = xs[xs.length - 1];
  assert.equal(m.date, last.date);
  assert.equal(m.d1, last.price - xs[xs.length - 2].price);
  assert.equal(m.d7, last.price - xs[xs.length - 8].price);
  assert.equal(m.d30, last.price - xs[xs.length - 31].price);
  assert.equal(m.min30, 50);
  assert.equal(m.max30, 69);
  assert.ok(m.pct12m > 0.9);
  assert.equal(moveRow("x", []), null);
  assert.equal(moveRow("x", xs.slice(-10)).pct12m, null);
  assert.deepEqual(
    spreadSeries(
      [
        { date: "a", price: 5 },
        { date: "b", price: 7 },
      ],
      [{ date: "b", price: 3 }],
    ),
    [{ date: "b", price: 4 }],
  );
});

test("forecast rows pick horizon steps and facts list only shown numbers", () => {
  const path = Array.from({ length: 14 }, (_, i) => ({
    date: addDays("2026-11-27", i + 1),
    p50: 80 + i,
    lo: 78 + i,
    hi: 82 + i,
  }));
  const r = forecastRow("BGH", { date: "2026-11-27", price: 79 }, path, [1, 3, 7], {
    skill: [0.1, 0, 0, 0, 0, 0, 0.05],
    ta: 0.5,
  });
  assert.deepEqual(
    r.steps.map((p) => p.p50),
    [80, 82, 86],
  );
  assert.equal(r.change, 7);
  assert.equal(r.skill, 0.05);
  const empty = forecastRow("CEEGEX", null, undefined, [1, 3, 7]);
  assert.deepEqual(empty.steps, [null, null, null]);
  assert.equal(empty.change, null);
  assert.equal(empty.ta, null);
  const facts = boardFacts(
    [
      moveRow(
        "BGH",
        path.map((p) => ({ date: p.date, price: p.p50 })),
      ),
    ],
    [r, empty],
    ["- extra"],
  );
  assert.match(facts, /BGH 2026-12-11: 93\.00/);
  assert.match(facts, /2026-12-04 86\.00 \[84\.00–88\.00\]; skill vs random walk 5%/);
  assert.match(facts, /CEEGEX: last n\/a \(n\/a\); n\/a; n\/a; n\/a/);
  assert.ok(facts.endsWith("- extra"));
});

test("Bing News RSS fallback: source tag, URL, and rating limits enforced in code", async () => {
  const { bingNewsUrl } = await import("../src/lib/newsletter/news.ts");
  const xml = `<rss xmlns:News="https://www.bing.com/news/search?q=x&amp;format=rss"><channel>
<item><title>Gastrans books more capacity</title><link>https://www.bing.com/news/apiclick.aspx?url=x</link><pubDate>Fri, 27 Nov 2026 10:00:00 GMT</pubDate><News:Source>SeeNews</News:Source></item>
</channel></rss>`;
  const items = parseRss(xml, "Serbia");
  assert.equal(items.length, 1);
  assert.equal(items[0].source, "SeeNews");
  assert.match(
    bingNewsUrl("Gastrans"),
    /^https:\/\/www\.bing\.com\/news\/search\?q=Gastrans&format=rss/,
  );
  const sel = selectHeadlines(items, new Date("2026-11-28T00:00:00Z"));
  const out = joinRatings(sel, [
    {
      id: 1,
      hubs: ["BGH", "BGH", "TTF", "CEGH", "CEEGEX"],
      direction: "neutral",
      impact: "low",
      why: "x".repeat(500),
    },
  ]);
  assert.deepEqual(out[0].hubs, ["BGH", "TTF", "CEGH"]);
  assert.equal(out[0].why.length, 260);
});
