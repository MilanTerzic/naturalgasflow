import { describe, expect, test } from "bun:test";
import { GasDay, NominatedMwh } from "../src/lib/api-schemas/nominations.ts";

describe("phone nomination input", () => {
  test("a nomination is 0 to 1,000,000 MWh/day", () => {
    expect(NominatedMwh.safeParse(0).success).toBe(true);
    expect(NominatedMwh.safeParse(1_000_000).success).toBe(true);
    expect(NominatedMwh.safeParse(-1).success).toBe(false);
    expect(NominatedMwh.safeParse(1_000_000.5).success).toBe(false);
  });
  test("a gas day is a real calendar date", () => {
    expect(GasDay.safeParse("2026-12-22").success).toBe(true);
    expect(GasDay.safeParse("2026-02-30").success).toBe(false);
    expect(GasDay.safeParse("22.12.2026").success).toBe(false);
  });
});
