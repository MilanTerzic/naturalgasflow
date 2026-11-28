// Newsletter: price moves and model forecasts next to the arbitrage table, and the AI news
// brief (real headlines rated by Gemini). Same data and models as the Arbitrage tab.
import type { ForecastRow, MoveRow } from "@/lib/gas/arb/board";
import type { MonthOutlook } from "@/lib/gas/arb/monthly";
import type { NewsBrief } from "@/lib/newsletter/newsletter.functions";
import { cn } from "@/lib/utils";
import { n2, pct, sgn, toneOf } from "./format";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
const monthName = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(2, 4)}`;
const th = "px-1.5 py-1.5 text-right font-medium";
const td = "num border-t px-1.5 py-1 text-right";
const head = "text-[10px] tracking-wide text-muted-foreground uppercase";

function H3({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="mb-1 text-[12px] font-semibold tracking-wide text-muted-foreground uppercase">
      {children}
    </h3>
  );
}

export function PriceMovesTable({ rows }: { rows: Array<MoveRow & { spread?: boolean }> }) {
  if (!rows.length) return <p className="text-[12px] text-muted-foreground">No price history.</p>;
  return (
    <table className="w-full border-separate border-spacing-0 text-[12px]">
      <thead className={head}>
        <tr className="whitespace-nowrap">
          <th className="py-1.5 pr-1.5 text-left font-medium">€/MWh</th>
          <th className={th}>Day</th>
          <th className={th}>Last</th>
          <th className={th}>Δ 1d</th>
          <th className={th}>Δ 7d</th>
          <th className={th}>Δ 30d</th>
          <th className={th}>30d range</th>
          <th className="py-1.5 pl-1.5 text-right font-medium">12M pctile</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.label} className={cn(r.spread && "text-[11.5px]")}>
            <td
              className={cn(
                "border-t py-1 pr-1.5",
                r.spread && "text-muted-foreground",
                r.spread && !rows[i - 1]?.spread && "border-t-2",
              )}
            >
              {r.label}
            </td>
            <td className={cn(td, "text-muted-foreground")}>{short(r.date)}</td>
            <td className={cn(td, "font-semibold", r.spread && toneOf(r.last))}>
              {r.spread ? sgn(r.last) : n2(r.last)}
            </td>
            <td className={cn(td, toneOf(r.d1))}>{sgn(r.d1)}</td>
            <td className={cn(td, toneOf(r.d7))}>{sgn(r.d7)}</td>
            <td className={cn(td, toneOf(r.d30))}>{sgn(r.d30)}</td>
            <td className={cn(td, "text-muted-foreground")}>
              {n2(r.min30)} – {n2(r.max30)}
            </td>
            <td className="num border-t py-1 pl-1.5 text-right">{pct(r.pct12m)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const taWord = (s: number | null) =>
  s === null ? "—" : s >= 0.34 ? "▲ up" : s <= -0.34 ? "▼ down" : "◆ mixed";

export function ForecastTable({
  rows,
  steps,
  months,
}: {
  rows: ForecastRow[];
  steps: number[];
  months: MonthOutlook[];
}) {
  if (!rows.some((r) => r.steps.some(Boolean)))
    return (
      <p className="text-[12px] text-muted-foreground">
        No forecast: the models need at least 10 days of BGH and CEEGEX history.
      </p>
    );
  return (
    <div className="space-y-2">
      <table className="w-full border-separate border-spacing-0 text-[12px]">
        <thead className={head}>
          <tr className="whitespace-nowrap">
            <th className="py-1.5 pr-1.5 text-left font-medium">€/MWh</th>
            <th className={th}>Last</th>
            {steps.map((k) => (
              <th key={k} className={th}>
                +{k}d p50 [80%]
              </th>
            ))}
            <th className={th}>Δ +{steps[steps.length - 1]}d</th>
            <th className={th}>Technical</th>
            <th className="py-1.5 pl-1.5 text-right font-medium">Skill</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <td className="border-t py-1 pr-1.5">{r.label}</td>
              <td className={cn(td, "font-semibold")}>{n2(r.last)}</td>
              {r.steps.map((p, i) => (
                <td key={i} className={td}>
                  {p ? (
                    <>
                      <span className="font-semibold">{n2(p.p50)}</span>{" "}
                      <span className="text-[10.5px] text-muted-foreground">
                        [{n2(p.lo)}–{n2(p.hi)}]
                      </span>
                    </>
                  ) : (
                    "—"
                  )}
                </td>
              ))}
              <td className={cn(td, "font-semibold", toneOf(r.change))}>{sgn(r.change)}</td>
              <td className={td}>{taWord(r.ta)}</td>
              <td
                className={cn(
                  "num border-t py-1 pl-1.5 text-right",
                  r.skill !== null && r.skill <= 0 && "text-muted-foreground",
                )}
              >
                {pct(r.skill)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {months.length > 0 && (
        <table className="w-full border-separate border-spacing-0 text-[12px]">
          <thead className={head}>
            <tr className="whitespace-nowrap">
              <th className="py-1.5 pr-1.5 text-left font-medium">Spread by month</th>
              <th className={th}>p50 [80%]</th>
              <th className={th}>Seasonal norm</th>
              <th className={th}>Forward (imported)</th>
              <th className="py-1.5 pl-1.5 text-right font-medium">BG→HU open, hist.</th>
            </tr>
          </thead>
          <tbody>
            {months.map((m) => (
              <tr key={m.month}>
                <td className="border-t py-1 pr-1.5">{monthName(m.month)}</td>
                <td className={td}>
                  <span className={cn("font-semibold", toneOf(m.p50))}>{sgn(m.p50)}</span>{" "}
                  <span className="text-[10.5px] text-muted-foreground">
                    [{n2(m.lo)}–{n2(m.hi)}]
                  </span>
                </td>
                <td className={td}>
                  {m.seasonal === null ? "—" : `${sgn(m.seasonal)} (${m.years} yr)`}
                </td>
                <td className={td}>{m.forwardSpread === null ? "—" : sgn(m.forwardSpread)}</td>
                <td className="num border-t py-1 pl-1.5 text-right">{pct(m.histShareBgHu)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function PriceBoard(props: {
  moves: Array<MoveRow & { spread?: boolean }>;
  forecasts: ForecastRow[];
  steps: number[];
  months: MonthOutlook[];
}) {
  return (
    <div className="space-y-3">
      <div>
        <H3>Price moves</H3>
        <PriceMovesTable rows={props.moves} />
      </div>
      <div>
        <H3>Model forecasts</H3>
        <ForecastTable rows={props.forecasts} steps={props.steps} months={props.months} />
      </div>
    </div>
  );
}

const DIR = {
  bullish: { mark: "▲", cls: "text-red-400", word: "bullish" },
  bearish: { mark: "▼", cls: "text-emerald-400", word: "bearish" },
  neutral: { mark: "◆", cls: "text-muted-foreground", word: "neutral" },
} as const;

export function NewsBriefView({ brief }: { brief: NewsBrief }) {
  const o = brief.overall;
  return (
    <div className="space-y-3">
      {o && (
        <div className="rounded-md border px-3 py-2">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-[13px] font-semibold">{o.headline}</span>
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] tracking-wide uppercase">
              View: {o.view} · confidence {o.confidence}
            </span>
          </div>
          {o.bullets.length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[12px]">
              {o.bullets.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          )}
          {o.risks.length > 0 && (
            <p className="mt-1 text-[11.5px] text-muted-foreground">
              <span className="font-semibold">Risks:</span> {o.risks.join(" · ")}
            </p>
          )}
        </div>
      )}
      {brief.items.length > 0 ? (
        <table className="w-full border-separate border-spacing-0 text-[12px]">
          <thead className={head}>
            <tr className="whitespace-nowrap">
              <th className="py-1.5 pr-1.5 text-left font-medium">Headline</th>
              <th className="px-1.5 py-1.5 text-left font-medium">Hubs</th>
              <th className="px-1.5 py-1.5 text-left font-medium">Effect</th>
              <th className="py-1.5 pl-1.5 text-left font-medium">Why it matters</th>
            </tr>
          </thead>
          <tbody>
            {brief.items.map((h) => {
              const d = DIR[h.direction];
              return (
                <tr key={h.id} className="align-top">
                  <td className="w-[38%] border-t py-1 pr-1.5">
                    <a href={h.link} className="underline-offset-2 hover:underline">
                      {h.title}
                    </a>
                    <div className="text-[10.5px] text-muted-foreground">
                      {h.source ?? "—"} · {short(h.published.slice(0, 10))}
                    </div>
                  </td>
                  <td className="border-t px-1.5 py-1 text-[11px] whitespace-nowrap">
                    {h.hubs.join(", ")}
                  </td>
                  <td className="border-t px-1.5 py-1 text-[11px] whitespace-nowrap">
                    <span className={d.cls}>{d.mark}</span> {d.word}
                    <div className="text-muted-foreground">{h.impact}</div>
                  </td>
                  <td className="border-t py-1 pl-1.5 text-[11.5px] leading-snug">{h.why}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p className="text-[12px] text-muted-foreground">
          {brief.error ?? "No headline rated as relevant to corridor prices."}
        </p>
      )}
      <p className="text-[11px] leading-snug text-muted-foreground">
        {brief.scanned} headlines from the last 72 h (Google News search on Bulgaria, Hungary,
        Serbia, supply routes and EU gas) rated by Gemini against the price moves and forecasts
        above · bullish = price up · AI judgement from headlines only, not verified — open the
        article before acting
        {brief.failedFeeds.length ? ` · feeds unavailable: ${brief.failedFeeds.join(", ")}` : ""}.
      </p>
    </div>
  );
}
