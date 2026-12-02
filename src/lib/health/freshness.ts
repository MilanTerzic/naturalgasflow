// Data freshness and gap assessment for every source the dashboard reads.
// Pure; relative imports only (unit-tested in tests/freshness.test.mjs).
//
// Nothing here fills anything in: a source is judged only on the gas days it actually
// published, against the days it should have published by now given its normal delay.

export type HealthStatus = "ok" | "late" | "gaps" | "fallback" | "error" | "unavailable";

export interface SourceHealthInput {
  id: string;
  label: string;
  group: "Flows" | "Weather" | "Storage" | "Prices" | "Capacity";
  /** Gas days (YYYY-MM-DD) with a published value. */
  observedDays: string[];
  /** First gas day this source should cover in the current view. */
  expectedFrom: string;
  /**
   * Normal publication delay in days: the latest gas day expected by `today` is
   * today − lagDays (e.g. ENTSOG allocation for D appears on D+1, so lagDays = 1).
   * Sources that publish ahead (weather forecast) use a negative lag.
   */
  lagDays: number;
  /** When the app last fetched the source (ISO). */
  fetchedAt?: string | null;
  /** The source's own last-update stamp, when it publishes one (ISO). */
  sourceUpdatedAt?: string | null;
  /** Hard failure: nothing usable came back. */
  error?: string | null;
  /** Fallback in use (stale cache, secondary provider, stored snapshot). */
  fallback?: string | null;
  notes?: string[];
  /** Source intentionally not configured or not public (e.g. needs a key or licence). */
  unavailable?: string | null;
  /**
   * Status already judged by the source's own schedule-aware logic (e.g. exchange prices,
   * which skip weekends). Used instead of the day-count rule; the summary still shows dates.
   */
  statusOverride?: HealthStatus;
}

export interface SourceHealth extends SourceHealthInput {
  status: HealthStatus;
  latestDay: string | null;
  /** Expected latest day for today, given lagDays. */
  expectedLatestDay: string;
  /** Days the latest published day trails the expected latest day (0 = on time). */
  daysBehind: number | null;
  /** Expected days with no published value, oldest first (excludes the not-yet-due tail). */
  missingDays: string[];
  summary: string;
}

const DAY_MS = 86_400_000;

export function addDaysIso(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
}

export function isoRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDaysIso(d, 1)) out.push(d);
  return out;
}

/** Collapse sorted days into readable runs: ["2026-11-03", "2026-11-05–2026-11-07"]. */
export function compressRuns(days: string[]): string[] {
  const sorted = [...new Set(days)].sort();
  const runs: string[] = [];
  let start: string | null = null;
  let prev: string | null = null;
  for (const d of sorted) {
    if (start && prev && addDaysIso(prev, 1) === d) {
      prev = d;
      continue;
    }
    if (start && prev) runs.push(start === prev ? start : `${start}–${prev}`);
    start = d;
    prev = d;
  }
  if (start && prev) runs.push(start === prev ? start : `${start}–${prev}`);
  return runs;
}

export function assessSource(input: SourceHealthInput, today: string): SourceHealth {
  const expectedLatestDay = addDaysIso(today, -input.lagDays);
  const observed = new Set(input.observedDays);
  const sorted = [...observed].sort();
  const latestDay = sorted.length ? sorted[sorted.length - 1] : null;

  const expected =
    input.expectedFrom <= expectedLatestDay ? isoRange(input.expectedFrom, expectedLatestDay) : [];
  // Days after the latest published one are "behind", not gaps; gaps are holes before it.
  const missingDays = expected.filter((d) => !observed.has(d) && latestDay !== null && d < latestDay);
  const daysBehind =
    latestDay === null ? null : Math.max(0, daysBetween(latestDay, expectedLatestDay));

  let status: HealthStatus;
  if (input.unavailable) status = "unavailable";
  else if (input.error && !latestDay) status = "error";
  else if (latestDay === null) status = "error";
  else if (daysBehind !== null && daysBehind > 0) status = "late";
  else if (missingDays.length) status = "gaps";
  else if (input.fallback || input.error) status = "fallback";
  else status = "ok";
  if (input.statusOverride) status = input.statusOverride;

  const parts: string[] = [];
  if (input.unavailable) parts.push(input.unavailable);
  else if (latestDay === null) parts.push(input.error ? `No data: ${input.error}` : "No data returned");
  else {
    parts.push(
      input.statusOverride
        ? `Latest day ${latestDay}`
        : daysBehind
          ? `Latest gas day ${latestDay}, ${daysBehind} day${daysBehind === 1 ? "" : "s"} later than usual`
          : `Up to date (latest gas day ${latestDay})`,
    );
    if (missingDays.length) {
      parts.push(`${missingDays.length} missing day${missingDays.length === 1 ? "" : "s"}`);
    }
    if (input.fallback) parts.push(input.fallback);
    if (input.error) parts.push(input.error);
  }

  return {
    ...input,
    status,
    latestDay,
    expectedLatestDay,
    daysBehind,
    missingDays,
    summary: parts.join(" · "),
  };
}

const RANK: Record<HealthStatus, number> = {
  error: 5,
  late: 4,
  gaps: 3,
  fallback: 2,
  unavailable: 1,
  ok: 0,
};

/** Worst status first, then by group and label. */
export function sortByConcern(rows: SourceHealth[]): SourceHealth[] {
  return [...rows].sort(
    (a, b) => RANK[b.status] - RANK[a.status] || a.group.localeCompare(b.group) || a.label.localeCompare(b.label),
  );
}

export function issueCount(rows: SourceHealth[]): number {
  return rows.filter((r) => r.status === "error" || r.status === "late" || r.status === "gaps").length;
}
