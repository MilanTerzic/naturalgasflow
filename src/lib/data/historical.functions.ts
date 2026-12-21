// Historical data fetches for the Srbijagas analysis tab.
// - fetchHistoricalFlows: wraps ENTSOG (works ~2 years back).
// - fetchEcbFx: pulls EUR/USD monthly averages from ECB Statistical Data Warehouse (free, no key).
// - fetchEntsoeGasGeneration: ENTSO-E Transparency – actual generation per type (Fossil Gas = B04) for Serbia.
import { createServerFn } from "@tanstack/react-start";
import { fetchEntsogFlows } from "./entsog.functions";
import { parseEntsoeXml, type ParsedGeneration } from "../gas/entsoe-generation";
import type { DayCoverage } from "../gas/gas-to-power";

export interface HistoricalFlowsArgs {
  from: string;
  to: string;
}

export const fetchHistoricalFlows = createServerFn({ method: "POST" })
  .inputValidator((d: HistoricalFlowsArgs) => d)
  .handler(async ({ data }) => {
    // ENTSOG typically caps at ~2 years; we attempt the requested window and return
    // whatever rows are available. Caller is responsible for noting gaps.
    return await fetchEntsogFlows({ data });
  });

// ECB EXR series: D.USD.EUR.SP00.A -> daily reference rate (USD per 1 EUR).
// We monthly-average client-side.
interface FxArgs {
  fromISO: string; // YYYY-MM-DD
  toISO: string;
}
export interface FxResult {
  data: Record<string, number>; // month YYYY-MM -> EUR/USD avg
  error: string | null;
  fetchedAt: string;
}

export const fetchEcbFx = createServerFn({ method: "POST" })
  .inputValidator((d: FxArgs) => d)
  .handler(async ({ data }): Promise<FxResult> => {
    try {
      const url = `https://data-api.ecb.europa.eu/service/data/EXR/D.USD.EUR.SP00.A?startPeriod=${data.fromISO}&endPeriod=${data.toISO}&format=csvdata`;
      const res = await fetch(url, { headers: { accept: "text/csv" } });
      if (!res.ok) throw new Error(`ECB HTTP ${res.status}`);
      const csv = await res.text();
      const lines = csv.trim().split("\n");
      const header = lines[0].split(",").map((s) => s.replace(/^"|"$/g, ""));
      const dateIdx = header.indexOf("TIME_PERIOD");
      const valIdx = header.indexOf("OBS_VALUE");
      if (dateIdx < 0 || valIdx < 0) throw new Error("ECB: unexpected CSV header");
      const agg: Record<string, { sum: number; n: number }> = {};
      for (let i = 1; i < lines.length; i++) {
        const parts = lines[i].split(",").map((s) => s.replace(/^"|"$/g, ""));
        const date = parts[dateIdx];
        const val = parseFloat(parts[valIdx]);
        if (!date || Number.isNaN(val)) continue;
        const m = date.slice(0, 7);
        const a = (agg[m] ??= { sum: 0, n: 0 });
        a.sum += val;
        a.n += 1;
      }
      const out: Record<string, number> = {};
      for (const [m, a] of Object.entries(agg)) out[m] = +(a.sum / a.n).toFixed(4);
      return { data: out, error: null, fetchedAt: new Date().toISOString() };
    } catch (err) {
      return {
        data: {},
        error: err instanceof Error ? err.message : "Unknown ECB error",
        fetchedAt: new Date().toISOString(),
      };
    }
  });

// ---------------------------------------------------------------------------
// ENTSO-E – Actual Generation per Production Type (A75 / Fossil Gas B04)
// Serbia bidding zone EIC: 10YCS-SERBIATSOV
// Docs: https://documenter.getpostman.com/view/7009892/2s93JtP3F6
// Max ~1 year per call, hourly resolution → daily GWh.
// ---------------------------------------------------------------------------
interface EntsoeArgs {
  fromISO: string; // YYYY-MM-DD
  toISO: string;
}
export interface EntsoeGenResult {
  data: Record<string, number>; // date YYYY-MM-DD -> GWh/day (fossil gas)
  /** Published hours per day, used to estimate a day that is still filling. */
  coverage: Record<string, DayCoverage>;
  error: string | null;
  fetchedAt: string;
  source: "entsoe";
}

function toEntsoeStamp(iso: string, end = false): string {
  // periodStart/periodEnd format: yyyyMMddHHmm (UTC).
  const d = new Date(`${iso}T00:00:00Z`);
  if (end) d.setUTCDate(d.getUTCDate() + 1);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}${m}${day}0000`;
}

function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function minIso(a: string, b: string): string {
  return a < b ? a : b;
}

/** Per-request limit: a hung ENTSO-E call must not hold the page in "Loading". */
const ENTSOE_CHUNK_TIMEOUT_MS = 30_000;
/** Shorter windows return faster and fail alone; they are requested in parallel. */
const ENTSOE_CHUNK_DAYS = 120;
/** Finished chunks (all days before yesterday) are kept for six hours per server instance. */
const ENTSOE_CHUNK_TTL_MS = 6 * 60 * 60 * 1000;
const entsoeChunkCache = new Map<string, { at: number; part: ParsedGeneration }>();

async function fetchEntsoeChunk(
  token: string,
  fromISO: string,
  toISO: string,
): Promise<ParsedGeneration> {
  const params = new URLSearchParams({
    securityToken: token,
    documentType: "A75",
    processType: "A16",
    in_Domain: "10YCS-SERBIATSOV",
    psrType: "B04",
    periodStart: toEntsoeStamp(fromISO),
    periodEnd: toEntsoeStamp(toISO, true),
  });
  const res = await fetch(`https://web-api.tp.entsoe.eu/api?${params.toString()}`, {
    headers: { accept: "application/xml" },
    signal: AbortSignal.timeout(ENTSOE_CHUNK_TIMEOUT_MS),
  });
  const text = await res.text();
  if (!res.ok) {
    // ENTSO-E returns Acknowledgement_MarketDocument with reason on no-data; treat as empty
    if (/No matching data found/i.test(text)) return { data: {}, coverage: {} };
    throw new Error(`ENTSO-E HTTP ${res.status}`);
  }
  return parseEntsoeXml(text);
}

export const fetchEntsoeGasGeneration = createServerFn({ method: "POST" })
  .inputValidator((d: EntsoeArgs) => d)
  .handler(async ({ data }): Promise<EntsoeGenResult> => {
    const token = process.env.ENTSOE_API_TOKEN;
    if (!token) {
      return {
        data: {},
        coverage: {},
        error: "ENTSOE_API_TOKEN not configured",
        fetchedAt: new Date().toISOString(),
        source: "entsoe",
      };
    }
    try {
      const merged: ParsedGeneration = { data: {}, coverage: {} };
      const windows: Array<[string, string]> = [];
      for (let start = data.fromISO; start <= data.toISO; ) {
        const end = minIso(addDaysIso(start, ENTSOE_CHUNK_DAYS - 1), data.toISO);
        windows.push([start, end]);
        start = addDaysIso(end, 1);
      }
      const settled = addDaysIso(new Date().toISOString().slice(0, 10), -2);
      const failed: string[] = [];
      const parts = await Promise.all(
        windows.map(async ([from, to]) => {
          const key = `${from}|${to}`;
          const hit = entsoeChunkCache.get(key);
          if (hit && Date.now() - hit.at < ENTSOE_CHUNK_TTL_MS) return hit.part;
          try {
            const part = await fetchEntsoeChunk(token, from, to);
            if (to <= settled) entsoeChunkCache.set(key, { at: Date.now(), part });
            return part;
          } catch (err) {
            failed.push(`${from}→${to} (${err instanceof Error ? err.message : "error"})`);
            return null;
          }
        }),
      );
      for (const part of parts) {
        if (!part) continue;
        Object.assign(merged.data, part.data);
        Object.assign(merged.coverage, part.coverage);
      }
      // A failed window is a gap, not zero generation: say which, keep the rest.
      const error =
        failed.length === windows.length
          ? `all requests failed: ${failed[0]}`
          : failed.length
            ? `partial: ${failed.length} of ${windows.length} windows missing (${failed.join("; ")})`
            : null;
      return { ...merged, error, fetchedAt: new Date().toISOString(), source: "entsoe" };
    } catch (err) {
      return {
        data: {},
        coverage: {},
        error: err instanceof Error ? err.message : "Unknown ENTSO-E error",
        fetchedAt: new Date().toISOString(),
        source: "entsoe",
      };
    }
  });
