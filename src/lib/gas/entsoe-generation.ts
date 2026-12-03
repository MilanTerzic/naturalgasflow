// Parser for ENTSO-E actual generation (A75). Pure; relative imports only
// (unit-tested in tests/gas-to-power.test.mjs).
import { G2P_TAIL_HOURS, type DayCoverage } from "./gas-to-power.ts";

export interface ParsedGeneration {
  /** date YYYY-MM-DD (UTC) -> GWh of the published hours. */
  data: Record<string, number>;
  coverage: Record<string, DayCoverage>;
}

// Very small XML extractor (workerd has no DOMParser). We only need
// Period blocks with resolution + timeInterval/start + Point list.
// Handles A03 (stepwise) curves where missing positions inherit the prior value.
export function parseEntsoeXml(xml: string): ParsedGeneration {
  const out: Record<string, number> = {};
  const slots: Record<string, Map<number, { mw: number; hours: number }>> = {};
  const periodRegex = /<Period>([\s\S]*?)<\/Period>/g;
  let pm: RegExpExecArray | null;
  while ((pm = periodRegex.exec(xml)) !== null) {
    const block = pm[1];
    const resMatch = block.match(/<resolution>([^<]+)<\/resolution>/);
    const startMatch = block.match(/<timeInterval>[\s\S]*?<start>([^<]+)<\/start>/);
    const endMatch = block.match(/<timeInterval>[\s\S]*?<end>([^<]+)<\/end>/);
    if (!resMatch || !startMatch || !endMatch) continue;
    const resolution = resMatch[1].trim();
    const start = new Date(startMatch[1].trim());
    const end = new Date(endMatch[1].trim());
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) continue;
    const minutesPerStep =
      resolution === "PT15M"
        ? 15
        : resolution === "PT30M"
          ? 30
          : resolution === "PT60M" || resolution === "PT1H"
            ? 60
            : 60;
    const totalSteps = Math.round((end.getTime() - start.getTime()) / (minutesPerStep * 60_000));

    // Collect sparse points into a position->value map.
    const points = new Map<number, number>();
    const pointRegex =
      /<Point>\s*<position>(\d+)<\/position>\s*<quantity>([\d.\-eE+]+)<\/quantity>\s*<\/Point>/g;
    let qm: RegExpExecArray | null;
    while ((qm = pointRegex.exec(block)) !== null) {
      const pos = parseInt(qm[1], 10);
      const mw = parseFloat(qm[2]);
      if (Number.isFinite(mw)) points.set(pos, mw);
    }
    if (points.size === 0 || totalSteps <= 0) continue;

    // Forward-fill: ENTSO-E A03 curveType repeats prior value until next position.
    let last = points.get(1) ?? 0;
    for (let pos = 1; pos <= totalSteps; pos++) {
      if (points.has(pos)) last = points.get(pos) as number;
      const ts = new Date(start.getTime() + (pos - 1) * minutesPerStep * 60_000);
      const dateKey = ts.toISOString().slice(0, 10);
      const mwh = last * (minutesPerStep / 60);
      out[dateKey] = (out[dateKey] ?? 0) + mwh;
      const day = (slots[dateKey] ??= new Map());
      const slot = day.get(ts.getTime()) ?? { mw: 0, hours: minutesPerStep / 60 };
      day.set(ts.getTime(), { ...slot, mw: slot.mw + last });
    }
  }
  // Convert MWh -> GWh
  for (const k of Object.keys(out)) out[k] = +(out[k] / 1000).toFixed(3);
  const coverage: Record<string, DayCoverage> = {};
  for (const [k, day] of Object.entries(slots)) {
    const ordered = [...day.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
    let hours = 0;
    let tail = 0;
    let tailHours = 0;
    for (let i = ordered.length - 1; i >= 0; i--) {
      hours += ordered[i].hours;
      if (tailHours < G2P_TAIL_HOURS) {
        tail += ordered[i].mw * ordered[i].hours;
        tailHours += ordered[i].hours;
      }
    }
    coverage[k] = { hours, tailMw: tail / tailHours };
  }
  return { data: out, coverage };
}
