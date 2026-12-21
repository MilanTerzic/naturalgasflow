const DAY = 86_400_000;

/** Today's gas day in Belgrade, YYYY-MM-DD. */
export function belgradeToday(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Belgrade" }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}

const parse = (date: string) => new Date(`${date}T00:00:00Z`);

/** "Mon 21 Dec 2026" */
export function longDay(date: string): string {
  return parse(date).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function weekdayLetter(date: string): string {
  return ["S", "M", "T", "W", "T", "F", "S"][parse(date).getUTCDay()] ?? "";
}

export function dayOfMonth(date: string): string {
  return String(parse(date).getUTCDate());
}

export function mcm(value: number | null): string {
  return value === null ? "n/a" : value.toFixed(2);
}

export function signedMcm(value: number): string {
  return `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(2)}`;
}

export function mwh(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 3 });
}

/** Reads "12 000", "12,000.5" or "12000,5" as a number; null when it is not one. */
export function parseAmount(text: string): number | null {
  let cleaned = text.replace(/\s/g, "").replace(/mwh(\/d(ay)?)?$/i, "");
  if (!cleaned) return null;
  if (cleaned.includes(",") && cleaned.includes(".")) cleaned = cleaned.replace(/,/g, "");
  else if (/,\d{3}(,|$)/.test(cleaned)) cleaned = cleaned.replace(/,/g, "");
  else cleaned = cleaned.replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  return Number(cleaned);
}
