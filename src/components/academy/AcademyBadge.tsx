import { useQuery } from "@tanstack/react-query";
import { Award } from "lucide-react";
import type { ReactNode } from "react";
import { getMyAcademyCertificate, type AcademyCertificate } from "@/lib/data/academy.functions";
import { downloadCertificatePdf } from "@/lib/academy/certificate-pdf";
import { ACADEMY_LESSONS, COURSE_TITLE } from "@/lib/academy/lessons";
import { cn } from "@/lib/utils";

export const ACADEMY_CERTIFICATE_QUERY = ["academy-certificate"] as const;

export function useAcademyCertificate() {
  return useQuery({
    queryKey: ACADEMY_CERTIFICATE_QUERY,
    queryFn: () => getMyAcademyCertificate(),
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  });
}

/** Gold certificate badge, e.g. "Level 1 Balkan Gas Trader". */
export function AcademyBadge({
  title,
  compact = false,
  className,
}: {
  title: string;
  compact?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-[#c9a227]/60 bg-[#c9a227]/15 font-semibold text-[#a8841a] dark:text-[#e0bb3c]",
        compact ? "px-2 py-0.5 text-[10px]" : "px-3 py-1 text-xs",
        className,
      )}
      title={title}
    >
      <Award className={compact ? "h-3 w-3" : "h-3.5 w-3.5"} aria-hidden />
      {title}
    </span>
  );
}

export function downloadAcademyCertificate(c: AcademyCertificate) {
  downloadCertificatePdf({
    fullName: c.fullName,
    title: c.title,
    level: c.level,
    score: c.score,
    total: c.total,
    passedAt: c.passedAt,
    code: c.code,
    course: COURSE_TITLE,
    lessons: ACADEMY_LESSONS.map((l) => l.title),
  });
}

/** A bordered card in the dashboard's style. */
export function Panel({
  title,
  children,
  className,
}: {
  title?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("rounded-lg border bg-card p-4", className)}>
      {title && <h3 className="mb-3 text-base font-semibold">{title}</h3>}
      {children}
    </section>
  );
}
