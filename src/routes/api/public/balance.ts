import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod/v4";

import { apiGet, apiHandlers } from "@/lib/api-route";
import { fetchEntsogAllocations } from "@/lib/data/entsog.functions";
import { fetchBelgradeTemperatures } from "@/lib/data/openmeteo.functions";
import {
  BIH_FROM_TEMPERATURE,
  DEFAULT_DEMAND_MODEL,
  DEMAND_MODEL_DEFAULT_SHIFT,
} from "@/lib/gas/config";
import { buildModelBalance, dateRangeIso, todayIso } from "@/lib/gas/demand";

const PAST_DAYS = 10;
const FUTURE_DAYS = 10;

const BalanceDay = z.object({
  date: z.string(),
  isForecast: z.boolean(),
  provisional: z.boolean(),
  temperatureC: z.number().nullable(),
  demandMcm: z.number().nullable(),
  supplyMcm: z.number().nullable(),
  hungaryMcm: z.number().nullable(),
  bulgariaMcm: z.number().nullable(),
  domesticMcm: z.number().nullable(),
  balanceMcm: z.number().nullable(),
});

const round = (value: number) => Number(value.toFixed(3));

// The Serbian gas balance with the dashboard's default demand scenario, mcm/day.
export const Route = createFileRoute("/api/public/balance")({
  server: {
    handlers: apiHandlers(
      apiGet({
        name: "getBalance",
        // savedOnly answers from saved ENTSOG observations at once; without it missing days are fetched first.
        input: z.object({ savedOnly: z.boolean().optional() }),
        output: z.object({
          today: z.string(),
          days: z.array(BalanceDay),
          warnings: z.array(z.string()),
        }),
        handler: async ({ input, userId }) => {
          const { approvedPhoneUser } = await import("@/lib/app-access.server");
          await approvedPhoneUser(userId);

          const today = todayIso();
          const start = new Date(`${today}T00:00:00Z`);
          start.setUTCDate(start.getUTCDate() - PAST_DAYS);
          const end = new Date(`${today}T00:00:00Z`);
          end.setUTCDate(end.getUTCDate() + FUTURE_DAYS);
          const dates = dateRangeIso(start, end);
          const from = dates[0] ?? today;
          const to = dates[dates.length - 1] ?? today;

          const [allocations, temps] = await Promise.all([
            fetchEntsogAllocations({
              data: { from, to, ...(input.savedOnly ? { savedOnly: true } : {}) },
            }),
            fetchBelgradeTemperatures({ data: { from, to } }),
          ]);

          const warnings: string[] = [];
          if (allocations.error) warnings.push("ENTSOG allocation data is unavailable right now.");
          warnings.push(...allocations.warnings);
          if (temps.error) warnings.push("Belgrade temperature is unavailable right now.");
          else if (temps.warning) warnings.push(temps.warning);

          const balance = buildModelBalance({
            dates,
            todayIso: today,
            flows: allocations.data,
            temps: temps.data,
            demandModel: DEFAULT_DEMAND_MODEL,
            usePolynomial: true,
            curveShift: DEMAND_MODEL_DEFAULT_SHIFT[DEFAULT_DEMAND_MODEL],
            curveDistortion: 1,
            bihShare: 0.07,
            bihFromTemperature: BIH_FROM_TEMPERATURE,
            domesticProduction: 0.5,
          });

          return {
            today,
            warnings,
            days: balance.map((row) => {
              const supply = row.supply_available;
              const balanced = row.balance_available ?? (supply && row.demand_mcm !== null);
              return {
                date: row.date,
                isForecast: row.is_forecast,
                provisional: row.source_type !== "actual" && supply,
                temperatureC: row.temperature_c,
                demandMcm: row.demand_mcm === null ? null : round(row.demand_mcm),
                supplyMcm: supply ? round(row.serbian_available_supply_mcm) : null,
                hungaryMcm: supply ? round(row.kiskundorozsma_entry_mcm) : null,
                bulgariaMcm: supply ? round(row.imports_from_bulgaria_available_mcm) : null,
                domesticMcm: supply ? round(row.domestic_production_mcm) : null,
                balanceMcm: balanced ? round(row.storage_imbalance_raw_mcm) : null,
              };
            }),
          };
        },
      }),
    ),
  },
});
