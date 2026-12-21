import { z } from "zod/v4";

/** A gas day as YYYY-MM-DD that is a real calendar date. */
export const GasDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, "Invalid gas day");

/** MET nomination at Hungary → Serbia, MWh/day: 0 to 1,000,000. */
export const NominatedMwh = z.number().min(0).max(1_000_000);

export const Nomination = z.object({
  gasDay: z.string(),
  nominatedMwh: z.number(),
  updatedAt: z.string(),
  updatedByEmail: z.string(),
});
