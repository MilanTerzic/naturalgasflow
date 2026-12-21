import { expect, test } from "bun:test";

import { addDays, parseAmount } from "./format";

test("amounts are read the way people type them", () => {
  expect(parseAmount("12 000")).toBe(12000);
  expect(parseAmount("12,000.5")).toBe(12000.5);
  expect(parseAmount("12000,5")).toBe(12000.5);
  expect(parseAmount("1,250,000")).toBe(1250000);
  expect(parseAmount("8500 MWh")).toBe(8500);
  expect(parseAmount("abc")).toBeNull();
  expect(parseAmount("-5")).toBeNull();
});

test("tomorrow follows today across a month end", () => {
  expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
});
