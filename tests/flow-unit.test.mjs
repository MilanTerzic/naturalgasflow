import { test } from "node:test";
import assert from "node:assert/strict";
import {
  fmtAxis,
  fmtFlow,
  fromMcm,
  parseFlowUnit,
  rateLabel,
  volumeLabel,
} from "../src/lib/gas/flow-unit.ts";

test("converts mcm with the dashboard factor and keeps missing values missing", () => {
  assert.equal(fromMcm(11, "mwh"), 116_050);
  assert.equal(fromMcm(11, "mcm"), 11);
  assert.equal(fromMcm(null, "mwh"), null);
  assert.equal(fromMcm(Number.NaN, "mcm"), null);
});

test("formats per unit", () => {
  assert.equal(fmtFlow(11, "mwh"), "116,050");
  assert.equal(fmtFlow(11.004, "mcm"), "11.00");
  assert.equal(fmtFlow(-0.5, "mcm"), "−0.50");
  assert.equal(fmtFlow(0.5, "mcm", true), "+0.50");
  assert.equal(fmtFlow(undefined, "mwh"), "-");
  assert.equal(fmtAxis(116_050, "mwh"), "116k");
  assert.equal(fmtAxis(2.5, "mcm"), "2.5");
});

test("labels and parsing", () => {
  assert.equal(rateLabel("mwh"), "MWh/d");
  assert.equal(rateLabel("mcm"), "mcm/d");
  assert.equal(volumeLabel("mwh"), "MWh");
  assert.equal(parseFlowUnit("mwh"), "mwh");
  assert.equal(parseFlowUnit("gwh"), "mcm");
  assert.equal(parseFlowUnit(undefined), "mcm");
});
