// Banatski Dvor stock estimate. Pure; relative imports only (tests/banatski-dvor.test.mjs).
//
// No daily stock is published. The store is assumed full on BD_ASSUMED_FULL_ON and the
// withdrawals of the balance are deducted after it: the reported rate (BD_KNOWN_WITHDRAWAL)
// where there is one, otherwise the inferred withdrawals (deficit > threshold, capped).
// Inferred injections are added back, never above capacity.
import { BD_ASSUMED_FULL_ON, bdKnownWithdrawal } from "./config";

export interface BdStock {
  /** Estimated stock at the end of the last counted day, mcm. */
  stock: number;
  /** Net withdrawal over the counted days, mcm. */
  withdrawn: number;
  /** First and last gas day counted; null when no day could be counted. */
  from: string | null;
  to: string | null;
  /** True when the balance rows start after the full-on day, so earlier days are missing. */
  partial: boolean;
  /**
   * Rate used to project the stock: the reported rate on the day after `to` (assumed flat), else
   * the average inferred withdrawal of the last 7 counted days; null when that is zero.
   */
  rate: number | null;
  /** Where `rate` comes from. */
  rateSource: "reported" | "avg7" | null;
  /** True when every counted withdrawal day used the reported rate. */
  reported: boolean;
  /** At `rate`, whole days of stock left after `to`, and the last gas day it lasts; else null. */
  daysLeft: number | null;
  emptyOn: string | null;
}

export function bdStock(
  rows: {
    date: string;
    is_forecast: boolean;
    balance_available?: boolean;
    storage_withdrawal_mcm: number;
    storage_injection_mcm: number;
  }[],
  capacity: number,
  fullOn: string = BD_ASSUMED_FULL_ON,
  known: (date: string) => number | null = bdKnownWithdrawal,
): BdStock {
  let stock = capacity;
  let from: string | null = null;
  let to: string | null = null;
  let inferred = false;
  const outs: number[] = [];
  for (const r of rows) {
    if (r.date <= fullOn || r.is_forecast) continue;
    // A reported rate counts without a complete balance; an inferred one needs it.
    const k = known(r.date);
    if (k === null && !r.balance_available) continue;
    const out = k ?? r.storage_withdrawal_mcm;
    const inj = k === null ? r.storage_injection_mcm : 0;
    if (k === null && out > 0) inferred = true;
    stock = Math.min(capacity, Math.max(0, stock - out + inj));
    outs.push(out - inj);
    from ??= r.date;
    to = r.date;
  }
  const first = rows.find((r) => !r.is_forecast)?.date ?? null;
  const reportedRate = known(addDay(to ?? fullOn));
  const last7 = outs.slice(-7);
  const avg7 = last7.length ? last7.reduce((s, v) => s + v, 0) / last7.length : 0;
  const rate = reportedRate ?? (avg7 > 0 ? +avg7.toFixed(2) : null);
  const rateSource = reportedRate !== null ? "reported" : rate !== null ? "avg7" : null;
  const daysLeft = rate && rate > 0 ? Math.floor(stock / rate) : null;
  return {
    stock,
    withdrawn: capacity - stock,
    from,
    to,
    partial: first !== null && first > fullOn && first > addDay(fullOn),
    rate,
    rateSource,
    reported: from !== null && !inferred,
    daysLeft,
    emptyOn: daysLeft === null ? null : addDays(to ?? fullOn, daysLeft),
  };
}

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function addDay(iso: string): string {
  return addDays(iso, 1);
}

/**
 * The reported Banatski Dvor withdrawal on a balance row (0 when it is only inferred or absent).
 * A reported withdrawal is known supply, so the dashboard counts it in supply and balance.
 */
export function reportedBdMcm(r: {
  storage_withdrawal_reported?: boolean;
  storage_withdrawal_mcm: number;
}): number {
  return r.storage_withdrawal_reported ? r.storage_withdrawal_mcm : 0;
}
