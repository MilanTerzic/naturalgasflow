import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod/v4";

import { apiDelete, apiError, apiGet, apiHandlers, apiPut } from "@/lib/api-route";
import { GasDay, NominatedMwh, Nomination } from "@/lib/api-schemas/nominations";

type Row = {
  gas_day: string;
  nominated_mwh: number | string;
  updated_at: string;
  updated_by_email: string;
};

const toNomination = (row: Row) => ({
  gasDay: row.gas_day,
  nominatedMwh: Number(row.nominated_mwh),
  updatedAt: row.updated_at,
  updatedByEmail: row.updated_by_email,
});

const COLUMNS = "gas_day,nominated_mwh,updated_at,updated_by_email";

// The nominations table is server-only: every operation checks the caller is an approved account first.
export const Route = createFileRoute("/api/public/nominations")({
  server: {
    handlers: apiHandlers(
      apiGet({
        name: "listNominations",
        input: z.object({ from: GasDay, to: GasDay }),
        output: z.object({ nominations: z.array(Nomination) }),
        handler: async ({ input, userId }) => {
          const { approvedPhoneUser } = await import("@/lib/app-access.server");
          const { admin } = await approvedPhoneUser(userId);
          const span = Date.parse(`${input.to}T00:00:00Z`) - Date.parse(`${input.from}T00:00:00Z`);
          if (span < 0 || span > 730 * 86_400_000) {
            throw apiError(400, "Nomination date range must be 731 days or fewer.");
          }
          const { data, error } = await admin
            .from("met_hu_nominations")
            .select(COLUMNS)
            .gte("gas_day", input.from)
            .lte("gas_day", input.to)
            .order("gas_day", { ascending: true });
          if (error) throw error;
          return { nominations: (data ?? []).map(toNomination) };
        },
      }),
      apiPut({
        name: "saveNomination",
        input: z.object({ gasDay: GasDay, nominatedMwh: NominatedMwh }),
        output: Nomination,
        handler: async ({ input, userId }) => {
          const { approvedPhoneUser } = await import("@/lib/app-access.server");
          const { admin, email } = await approvedPhoneUser(userId);
          const { data, error } = await admin
            .from("met_hu_nominations")
            .upsert(
              {
                gas_day: input.gasDay,
                nominated_mwh: Number(input.nominatedMwh.toFixed(3)),
                updated_at: new Date().toISOString(),
                updated_by: userId,
                updated_by_email: email,
              },
              { onConflict: "gas_day" },
            )
            .select(COLUMNS)
            .single();
          if (error) throw error;
          return toNomination(data);
        },
      }),
      apiDelete({
        name: "removeNomination",
        input: z.object({ gasDay: GasDay }),
        output: z.object({ gasDay: z.string() }),
        handler: async ({ input, userId }) => {
          const { approvedPhoneUser } = await import("@/lib/app-access.server");
          const { admin } = await approvedPhoneUser(userId);
          const { error } = await admin
            .from("met_hu_nominations")
            .delete()
            .eq("gas_day", input.gasDay);
          if (error) throw error;
          return { gasDay: input.gasDay };
        },
      }),
    ),
  },
});
