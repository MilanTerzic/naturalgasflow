import { createFileRoute } from "@tanstack/react-router";
import { pageMetadata } from "@/lib/page-metadata";
import { STATUS_CLASS, STATUS_LABEL } from "@/components/health/status";
import { compressRuns, issueCount, type SourceHealth } from "@/lib/health/freshness";
import { cn } from "@/lib/utils";
import { useDataHealth } from "@/state/use-data-health";

export const Route = createFileRoute("/_dash/health")({
  head: () => ({
    meta: pageMetadata(
      "Data health — Serbia Gas Dashboard",
      "Last update, publication delay and missing days for every data source.",
    ),
  }),
  component: HealthPage,
});

const fmtStamp = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Belgrade",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
};

function HealthPage() {
  const { rows, loading, demo, today } = useDataHealth({ extended: true });
  const issues = issueCount(rows);

  return (
    <div className="space-y-4">
      <section className="rounded-lg border bg-card p-4">
        <h2 className="text-base font-semibold">Data health</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          What each source last published, how late it is against its normal delay, and which
          days are missing. Missing days are never filled in anywhere in the dashboard; they show
          as gaps. Times are Belgrade time. Gas day today: {today}.
        </p>
        <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
          <li>
            ENTSOG allocation and physical flow for gas day D are normally published on D+1,
            often in the afternoon. From 16:00 Belgrade time yesterday is expected; before that,
            the day before yesterday. &ldquo;Late&rdquo; means older than that.
          </li>
          <li>AGSI storage for D is published on D+1 around 18:00 CET (two-day allowance).</li>
          <li>
            Exchange prices use each feed&apos;s own trading calendar (weekend products trade on
            Friday), so weekend gaps are not counted.
          </li>
        </ul>
        {!demo && !loading && (
          <p className={cn("mt-3 text-sm font-medium", issues ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300")}>
            {issues
              ? `${issues} source${issues === 1 ? "" : "s"} late, missing days or without data.`
              : "All sources are up to date."}
          </p>
        )}
      </section>

      {demo && (
        <div className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
          Demo mode is on: the dashboard shows generated data and no live source is read.
        </div>
      )}
      {loading && <div className="text-sm text-muted-foreground">Checking sources…</div>}

      {!demo && rows.length > 0 && (
        <section className="overflow-hidden rounded-lg border bg-card">
          <div className="hidden grid-cols-[minmax(0,2.2fr)_8rem_7rem_minmax(0,1.6fr)_7.5rem] gap-3 border-b px-4 py-2 text-xs font-medium text-muted-foreground md:grid">
            <span>Source</span>
            <span>Status</span>
            <span>Latest day</span>
            <span>Missing days / notes</span>
            <span>Fetched</span>
          </div>
          <ul>
            {rows.map((r) => (
              <HealthRow key={r.id} row={r} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function HealthRow({ row }: { row: SourceHealth }) {
  const runs = compressRuns(row.missingDays);
  const notes = [
    ...(row.fallback ? [row.fallback] : []),
    ...(row.error && row.latestDay ? [row.error] : []),
    ...(row.notes ?? []),
  ];
  return (
    <li className="grid gap-1 border-b px-4 py-3 text-sm last:border-b-0 md:grid-cols-[minmax(0,2.2fr)_8rem_7rem_minmax(0,1.6fr)_7.5rem] md:items-start md:gap-3">
      <div className="min-w-0">
        <div className="font-medium">{row.label}</div>
        <div className="text-xs text-muted-foreground">{row.group}</div>
      </div>
      <div>
        <span className={cn("inline-block rounded px-2 py-0.5 text-xs font-medium", STATUS_CLASS[row.status])}>
          {STATUS_LABEL[row.status]}
        </span>
      </div>
      <div className="tabular-nums">
        <span className="text-xs text-muted-foreground md:hidden">Latest day: </span>
        {row.latestDay ?? "—"}
        {row.daysBehind ? (
          <div className="text-xs text-amber-700 dark:text-amber-300">
            {row.daysBehind} day{row.daysBehind === 1 ? "" : "s"} behind
          </div>
        ) : null}
      </div>
      <div className="min-w-0 text-xs">
        {row.unavailable && <div className="text-muted-foreground">{row.unavailable}</div>}
        {!row.latestDay && row.error && <div className="text-red-700 dark:text-red-300">{row.error}</div>}
        {runs.length > 0 && (
          <div>
            <span className="font-medium">Missing:</span> {runs.join(", ")}
          </div>
        )}
        {notes.map((n) => (
          <div key={n} className="text-muted-foreground">
            {n}
          </div>
        ))}
        {!runs.length && !notes.length && !row.unavailable && row.latestDay && (
          <span className="text-muted-foreground">—</span>
        )}
      </div>
      <div className="text-xs tabular-nums text-muted-foreground">
        <span className="md:hidden">Fetched: </span>
        {fmtStamp(row.fetchedAt)}
        {row.sourceUpdatedAt && <div>Source: {fmtStamp(row.sourceUpdatedAt)}</div>}
      </div>
    </li>
  );
}
