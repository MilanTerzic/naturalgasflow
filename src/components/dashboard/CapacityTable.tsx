import { buildCapacityRouteSummaries } from "@/lib/gas/capacity-utils";
import { fmtPct, fmtShortDateYear } from "@/lib/gas/format";
import { useFlowUnit } from "@/state/use-flow-unit";
import type { CapacityRow, FlowRow } from "@/lib/gas/types";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

function fmtMaybePct(value: number | null | undefined) {
  return value == null ? "N/A" : fmtPct(value);
}

function sourceLabel(row: ReturnType<typeof buildCapacityRouteSummaries>[number]) {
  if (row.data_status === "unavailable") return "Unavailable";
  if (row.is_proxy) return "Counterparty proxy";
  if (row.data_status === "cached") return "Cached";
  if (row.data_status === "historical") return "Historical";
  if (row.source === "ENTSOG") return "Live ENTSOG";
  return row.source ?? "N/A";
}

export function CapacityTable({ capacity, flows }: { capacity: CapacityRow[]; flows?: FlowRow[] }) {
  const u = useFlowUnit();
  const fmtMaybeMcm = (value: number | null | undefined) => (value == null ? "N/A" : u.fmt(value));
  // Counterparty-proxy routes repeat the paired operator side; show each border once.
  const rows = buildCapacityRouteSummaries(capacity, flows ?? []).filter((r) => !r.is_proxy);

  return (
    <div className="rounded-md border bg-card p-3 shadow-sm">
      <div className="mb-2">
        <h3 className="text-sm font-semibold">Capacity overview</h3>
        <p className="text-xs text-muted-foreground">
          One row per Serbian border route, from the publishing operator&apos;s side (Gastrans
          publishes nothing on ENTSOG; its sides mirror these). Booked means aggregate firm booked
          capacity. Used is the latest measured physical flow; today&apos;s nominations are not
          counted.
        </p>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>#</TableHead>
            <TableHead>Route</TableHead>
            <TableHead>Dir.</TableHead>
            <TableHead className="text-right">Technical ({u.rate})</TableHead>
            <TableHead className="text-right">Booked ({u.rate})</TableHead>
            <TableHead className="text-right">Used ({u.rate})</TableHead>
            <TableHead className="text-right">Booked %</TableHead>
            <TableHead className="text-right">Used %</TableHead>
            <TableHead>Source</TableHead>
            <TableHead>Reference</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row, idx) => (
            <TableRow key={row.route.id}>
              <TableCell className="text-xs text-muted-foreground">{idx + 1}</TableCell>
              <TableCell className="text-xs">
                <div className="font-medium">{row.route.operator}</div>
                <div className="text-muted-foreground">{row.route.borderPoint}</div>
                {row.is_proxy && (
                  <div className="mt-1 text-[11px] text-amber-700">Counterparty-side proxy</div>
                )}
              </TableCell>
              <TableCell className="text-xs">{row.route.direction}</TableCell>
              <TableCell className="text-right tabular-nums">
                {fmtMaybeMcm(row.technical_mcm)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {fmtMaybeMcm(row.booked_mcm)}
              </TableCell>
              <TableCell className="text-right tabular-nums">{fmtMaybeMcm(row.used_mcm)}</TableCell>
              <TableCell className="text-right tabular-nums">
                {fmtMaybePct(row.utilisation_booked)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {fmtMaybePct(row.utilisation_used)}
              </TableCell>
              <TableCell className="text-xs">
                <div>{sourceLabel(row)}</div>
                {row.is_carried_forward && row.capacity_source_date && (
                  <div className="text-[11px] text-muted-foreground">
                    Capacity as of {fmtShortDateYear(row.capacity_source_date)}
                  </div>
                )}
              </TableCell>
              <TableCell className="text-xs">
                <div>
                  Capacity:{" "}
                  {row.capacity_reference_date
                    ? fmtShortDateYear(row.capacity_reference_date)
                    : "N/A"}
                </div>
                <div className="text-muted-foreground">
                  Flow:{" "}
                  {row.flow_reference_date ? fmtShortDateYear(row.flow_reference_date) : "N/A"}
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
