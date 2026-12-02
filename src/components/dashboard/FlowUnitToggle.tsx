import { cn } from "@/lib/utils";
import type { FlowUnit } from "@/lib/gas/flow-unit";
import { useFlowUnit } from "@/state/use-flow-unit";

const OPTIONS: Array<{ u: FlowUnit; label: string }> = [
  { u: "mcm", label: "mcm/d" },
  { u: "mwh", label: "MWh/d" },
];

/** Dashboard-wide flow unit switch (1 mcm = 10,550 MWh). Prices stay in €/MWh. */
export function FlowUnitToggle({ className }: { className?: string }) {
  const { unit, setUnit } = useFlowUnit();
  return (
    <div
      role="group"
      aria-label="Flow unit"
      title="Show flows in million cubic metres or MWh per day (1 mcm = 10,550 MWh)"
      className={cn("inline-flex h-9 shrink-0 overflow-hidden rounded-md border bg-background", className)}
    >
      {OPTIONS.map(({ u, label }) => (
        <button
          key={u}
          type="button"
          onClick={() => setUnit(u)}
          aria-pressed={unit === u}
          className={cn(
            "px-2.5 text-xs font-medium transition-colors",
            unit === u
              ? "bg-primary/10 text-primary"
              : "text-muted-foreground hover:bg-accent hover:text-foreground",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
