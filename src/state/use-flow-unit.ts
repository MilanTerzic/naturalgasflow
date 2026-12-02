import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
  fmtAxis,
  fmtConverted,
  fmtFlow,
  fromMcm,
  parseFlowUnit,
  rateLabel,
  volumeLabel,
  type FlowUnit,
} from "@/lib/gas/flow-unit";

// One display unit for the whole dashboard, remembered per browser. A tiny external store,
// so every tab, the flow tape and the header switch stay in step without a provider.
const KEY = "gas-dashboard.flow-unit";
const listeners = new Set<() => void>();
let current: FlowUnit | null = null;

function read(): FlowUnit {
  if (current) return current;
  if (typeof window === "undefined") return "mcm";
  try {
    current = parseFlowUnit(window.localStorage.getItem(KEY));
  } catch {
    current = "mcm";
  }
  return current;
}

function write(u: FlowUnit) {
  current = u;
  try {
    window.localStorage.setItem(KEY, u);
  } catch {
    // Private mode: keep the choice for this visit only.
  }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useFlowUnit() {
  const unit = useSyncExternalStore(subscribe, read, () => "mcm" as FlowUnit);
  const setUnit = useCallback((u: FlowUnit) => write(u), []);
  return useMemo(
    () => ({
      unit,
      setUnit,
      /** "mcm/d" or "MWh/d" */
      rate: rateLabel(unit),
      /** "mcm" or "MWh" */
      volume: volumeLabel(unit),
      conv: (mcm: number | null | undefined) => fromMcm(mcm, unit),
      fmt: (mcm: number | null | undefined, signed = false) => fmtFlow(mcm, unit, signed),
      fmtConverted: (v: number | null | undefined) => fmtConverted(v, unit),
      axis: (v: number) => fmtAxis(v, unit),
    }),
    [unit, setUnit],
  );
}

export type FlowUnitApi = ReturnType<typeof useFlowUnit>;
