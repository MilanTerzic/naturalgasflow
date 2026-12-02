import type { HealthStatus } from "@/lib/health/freshness";

export const STATUS_LABEL: Record<HealthStatus, string> = {
  ok: "Up to date",
  late: "Late",
  gaps: "Missing days",
  fallback: "Fallback in use",
  error: "No data",
  unavailable: "Not configured",
};

export const STATUS_CLASS: Record<HealthStatus, string> = {
  ok: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  late: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  gaps: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  fallback: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
  error: "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200",
  unavailable: "bg-muted text-muted-foreground",
};
