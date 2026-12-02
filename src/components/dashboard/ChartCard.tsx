import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { InfoTip } from "./InfoTip";

export function ChartCard({
  title,
  subtitle,
  description,
  children,
  className,
  height = 320,
  status,
  action,
  legend,
  info,
}: {
  title: string;
  subtitle?: string;
  description?: string;
  children: ReactNode;
  className?: string;
  height?: number;
  status?: ReactNode;
  action?: ReactNode;
  legend?: ReactNode;
  /** Longer explanation behind an (i) button next to the title. */
  info?: ReactNode;
}) {
  const descriptionText = description ?? subtitle;

  return (
    <section
      className={cn(
        "min-w-0 rounded-lg border bg-card p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-4",
        className,
      )}
    >
      <div className="mb-3 flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold tracking-tight text-foreground">{title}</h3>
            {info && <InfoTip label={title}>{info}</InfoTip>}
            {status}
          </div>
          {descriptionText && (
            <p className="mt-1 max-w-3xl text-xs leading-relaxed text-muted-foreground">
              {descriptionText}
            </p>
          )}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      <div aria-label={descriptionText ?? title} style={{ height }}>
        {children}
      </div>
      {legend && <div className="mt-3">{legend}</div>}
    </section>
  );
}
