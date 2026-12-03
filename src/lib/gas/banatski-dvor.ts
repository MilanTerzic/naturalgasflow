// Banatski Dvor stock estimate. Pure; relative imports only (tests/banatski-dvor.test.mjs).
//
// No daily stock is published. The store is assumed full on BD_ASSUMED_FULL_ON and the
// inferred withdrawals of the balance (deficit > threshold, capped) are deducted after it;
// inferred injections are added back, never above capacity.
import { BD_ASSUMED_FULL_ON } from "./config";

export interface BdStock {
  /** Estimated stock at the end of the last counted day, mcm. */
  stock: number;
  /** Net inferred withdrawal over the counted days, mcm. */
  withdrawn: number;
  /** First and last gas day counted; null when no day could be counted. */
  from: string | null;
  to: string | null;
  /** True when the balance rows start after the full-on day, so earlier days are missing. */
  partial: boolean;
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
): BdStock {
  let stock = capacity;
  let from: string | null = null;
  let to: string | null = null;
  for (const r of rows) {
    if (r.date <= fullOn || r.is_forecast || !r.balance_available) continue;
    stock = Math.min(capacity, Math.max(0, stock - r.storage_withdrawal_mcm + r.storage_injection_mcm));
    from ??= r.date;
    to = r.date;
  }
  const first = rows.find((r) => !r.is_forecast)?.date ?? null;
  return {
    stock,
    withdrawn: capacity - stock,
    from,
    to,
    partial: first !== null && first > fullOn && first > addDay(fullOn),
  };
}

function addDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
