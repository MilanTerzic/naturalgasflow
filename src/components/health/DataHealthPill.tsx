import { Link } from "@tanstack/react-router";
import { issueCount } from "@/lib/health/freshness";
import { cn } from "@/lib/utils";
import { useDataHealth } from "@/state/use-data-health";

/**
 * Header status for the core sources (ENTSOG allocation and physical flow, weather).
 * Reuses the dashboard's queries, so it adds no requests. Links to the Data health page.
 */
export function DataHealthPill() {
  const { rows, loading, demo } = useDataHealth();
  if (demo) return null;
  const issues = issueCount(rows);
  const latestAllocation = rows
    .filter((r) => r.id.startsWith("entsog-allocation-") && r.latestDay)
    .map((r) => r.latestDay as string)
    .sort()[0];

  const tone = loading ? "neutral" : issues ? "warn" : "ok";
  const text = loading
    ? "Checking data…"
    : issues
      ? `${issues} data issue${issues === 1 ? "" : "s"}`
      : "Data up to date";

  return (
    <Link
      to="/health"
      title={
        latestAllocation
          ? `ENTSOG allocation complete for all points through ${latestAllocation}. Open Data health for details.`
          : "Open Data health for details."
      }
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors hover:bg-accent",
        tone === "warn" && "border-amber-400 text-amber-800 dark:text-amber-200",
        tone === "ok" && "text-emerald-800 dark:text-emerald-200",
        tone === "neutral" && "text-muted-foreground",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "h-2 w-2 rounded-full",
          tone === "warn" && "bg-amber-500",
          tone === "ok" && "bg-emerald-500",
          tone === "neutral" && "bg-muted-foreground/50",
        )}
      />
      <span className="hidden sm:inline">{text}</span>
      <span className="sm:hidden">{loading ? "…" : issues || "OK"}</span>
      {latestAllocation && !loading && (
        <span className="hidden text-muted-foreground lg:inline">· ENTSOG to {latestAllocation.slice(5)}</span>
      )}
    </Link>
  );
}
