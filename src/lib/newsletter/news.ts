// Market headlines for the newsletter's AI news brief: Google News RSS searches on the
// corridor's markets, parsed and de-duplicated. The model only rates these real headlines
// (by index); it never supplies its own. Pure; relative imports only (unit-tested).

export interface Headline {
  id: number;
  title: string;
  source: string | null;
  link: string;
  /** ISO timestamp */
  published: string;
  query: string;
}

/** Search topics: the BG – RS – HU corridor, its supply routes and the EU benchmark. */
export const NEWS_QUERIES: Array<{ key: string; q: string }> = [
  { key: "Bulgaria", q: '"Balkan Gas Hub" OR Bulgartransgaz OR "Bulgaria gas"' },
  { key: "Hungary", q: '"Hungary gas" OR FGSZ OR CEEGEX OR "MVM gas"' },
  { key: "Serbia", q: 'Gastrans OR Srbijagas OR "Serbia gas"' },
  { key: "Supply routes", q: 'TurkStream OR "Vertical Corridor" OR Alexandroupolis LNG' },
  { key: "EU gas", q: '"European gas prices" OR "TTF gas" OR "EU gas storage"' },
];

export const NEWS_MAX_AGE_HOURS = 72;
export const NEWS_MAX_ITEMS = 30;

/** Fallback feed when Google News does not answer (Bing News RSS, same query). */
export function bingNewsUrl(q: string): string {
  return `https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=rss&qft=interval%3d%228%22`;
}

export function newsUrl(q: string): string {
  const query = `${q} when:3d`;
  return `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

export function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const tag = (xml: string, name: string) => {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return m ? decode(m[1]) : null;
};

/** Items of one RSS document; skips items without a title, link or valid date. */
export function parseRss(xml: string, query: string): Array<Omit<Headline, "id">> {
  const out: Array<Omit<Headline, "id">> = [];
  for (const m of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const body = m[1];
    let title = tag(body, "title");
    const link = tag(body, "link");
    const pub = tag(body, "pubDate");
    const source = tag(body, "source") ?? tag(body, "News:Source");
    if (!title || !link || !/^https?:\/\//.test(link) || !pub) continue;
    const t = Date.parse(pub);
    if (!Number.isFinite(t)) continue;
    // Google News appends " - Source" to the title.
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3));
    out.push({
      title: title.slice(0, 300),
      source: source ? source.slice(0, 80) : null,
      link,
      published: new Date(t).toISOString(),
      query,
    });
  }
  return out;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** Newest first, recent only, one per (normalised) title, numbered from 1. */
export function selectHeadlines(
  items: Array<Omit<Headline, "id">>,
  now: Date,
  opts: { maxAgeHours?: number; max?: number } = {},
): Headline[] {
  const cutoff = now.getTime() - (opts.maxAgeHours ?? NEWS_MAX_AGE_HOURS) * 3_600_000;
  const seen = new Set<string>();
  return items
    .filter((h) => {
      const t = Date.parse(h.published);
      return t >= cutoff && t <= now.getTime() + 3_600_000;
    })
    .sort((a, b) => (a.published < b.published ? 1 : -1))
    .filter((h) => {
      const k = norm(h.title);
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, opts.max ?? NEWS_MAX_ITEMS)
    .map((h, i) => ({ ...h, id: i + 1 }));
}

export type NewsHub = "BGH" | "CEEGEX" | "CEGH" | "TTF" | "Serbia supply";
export interface RatedHeadline extends Headline {
  hubs: NewsHub[];
  direction: "bullish" | "bearish" | "neutral";
  impact: "low" | "medium" | "high";
  why: string;
}

/** Joins the model's ratings to the real headlines; ratings for unknown ids are dropped. */
export function joinRatings(
  headlines: Headline[],
  ratings: Array<{
    id: number;
    hubs: NewsHub[];
    direction: RatedHeadline["direction"];
    impact: RatedHeadline["impact"];
    why: string;
  }>,
): RatedHeadline[] {
  const byId = new Map(headlines.map((h) => [h.id, h]));
  const used = new Set<number>();
  const order = { high: 0, medium: 1, low: 2 } as const;
  return ratings
    .filter((r) => byId.has(r.id) && !used.has(r.id) && used.add(r.id))
    .slice(0, 10)
    .map((r) => ({
      ...byId.get(r.id)!,
      hubs: [...new Set(r.hubs)].slice(0, 3),
      direction: r.direction,
      impact: r.impact,
      why: r.why.slice(0, 260),
    }))
    .sort((a, b) => order[a.impact] - order[b.impact] || (a.published < b.published ? 1 : -1));
}

export function headlinesPrompt(headlines: Headline[]): string {
  return headlines
    .map(
      (h) =>
        `[${h.id}] ${h.published.slice(0, 16).replace("T", " ")} UTC · ${h.source ?? "?"} · ${h.title}`,
    )
    .join("\n");
}
