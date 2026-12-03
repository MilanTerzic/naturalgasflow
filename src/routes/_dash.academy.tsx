import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  GraduationCap,
  PlayCircle,
} from "lucide-react";
import { useEffect, useState } from "react";
import { AcademyBadge, Panel, useAcademyCertificate } from "@/components/academy/AcademyBadge";
import { AcademyTest } from "@/components/academy/AcademyTest";
import { ACADEMY_LESSONS, COURSE_TITLE, type AcademyLesson } from "@/lib/academy/lessons";
import { COURSE_VIDEO_SECONDS, formatDuration, lessonVideo } from "@/lib/academy/videos";
import { pageMetadata } from "@/lib/page-metadata";
import { cn } from "@/lib/utils";

type Search = { lesson?: string; tab?: "test" };

export const Route = createFileRoute("/_dash/academy")({
  head: () => ({
    meta: pageMetadata(
      "Gas Academy — Serbia Gas Dashboard",
      "Short video lessons on Balkan gas markets, infrastructure, fundamentals, technical analysis and trading the HU–BG spread.",
    ),
  }),
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(typeof s.lesson === "string" && ACADEMY_LESSONS.some((l) => l.id === s.lesson)
      ? { lesson: s.lesson }
      : {}),
    ...(s.tab === "test" ? { tab: "test" as const } : {}),
  }),
  component: AcademyPage,
});

const READ_KEY = "gas-academy-read";

/** Lessons marked as read, kept in this browser only. */
function useReadLessons() {
  const [read, setRead] = useState<Set<string>>(new Set());
  useEffect(() => {
    try {
      const raw = localStorage.getItem(READ_KEY);
      if (raw) setRead(new Set(JSON.parse(raw) as string[]));
    } catch {
      // Unreadable storage: start with nothing marked.
    }
  }, []);
  const mark = (id: string) =>
    setRead((cur) => {
      const next = new Set(cur).add(id);
      try {
        localStorage.setItem(READ_KEY, JSON.stringify([...next]));
      } catch {
        // Private mode: progress is kept for this visit only.
      }
      return next;
    });
  return { read, mark };
}

function AcademyPage() {
  const { lesson: lessonId, tab } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const certificate = useAcademyCertificate().data?.certificate ?? null;
  const { read, mark } = useReadLessons();
  const testOpen = tab === "test";
  const lesson = ACADEMY_LESSONS.find((l) => l.id === lessonId) ?? ACADEMY_LESSONS[0];
  const idx = ACADEMY_LESSONS.indexOf(lesson);

  const open = (id: string) => {
    navigate({ search: { lesson: id } });
    window.scrollTo({ top: 0 });
  };
  const openTest = () => {
    navigate({ search: { tab: "test" } });
    window.scrollTo({ top: 0 });
  };

  const parts = [...new Set(ACADEMY_LESSONS.map((l) => l.part))];

  return (
    <div className="space-y-4">
      <section className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-4">
        <span className="grid h-10 w-10 place-items-center rounded-md bg-primary/10 text-primary">
          <GraduationCap className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold">Gas Academy · {COURSE_TITLE}</h2>
          <p className="text-xs text-muted-foreground">
            {ACADEMY_LESSONS.length} short video lessons · {Math.round(COURSE_VIDEO_SECONDS / 60)}{" "}
            min in total · final test · badge and PDF certificate · {read.size}/
            {ACADEMY_LESSONS.length} watched
          </p>
        </div>
        {certificate ? (
          <AcademyBadge title={certificate.title} />
        ) : (
          <button
            type="button"
            onClick={openTest}
            className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm hover:bg-accent"
          >
            <Award className="h-3.5 w-3.5" aria-hidden /> Go to the final test
          </button>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          {testOpen ? (
            <AcademyTest />
          ) : (
            <LessonView
              lesson={lesson}
              isRead={read.has(lesson.id)}
              onWatched={() => mark(lesson.id)}
              onDone={() => {
                mark(lesson.id);
                if (idx + 1 < ACADEMY_LESSONS.length) open(ACADEMY_LESSONS[idx + 1].id);
                else openTest();
              }}
              onPrev={idx > 0 ? () => open(ACADEMY_LESSONS[idx - 1].id) : undefined}
            />
          )}
        </div>

        <Panel className="h-fit lg:sticky lg:top-28">
          <nav aria-label="Lessons" className="space-y-3">
            {parts.map((part) => (
              <div key={part}>
                <h3 className="mb-1 px-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {part}
                </h3>
                <ol className="space-y-0.5">
                  {ACADEMY_LESSONS.filter((l) => l.part === part).map((l) => {
                    const active = !testOpen && l.id === lesson.id;
                    const video = lessonVideo(l.id);
                    return (
                      <li key={l.id}>
                        <button
                          type="button"
                          onClick={() => open(l.id)}
                          aria-current={active ? "page" : undefined}
                          className={cn(
                            "flex w-full items-start gap-2.5 rounded-md border px-2.5 py-2 text-left transition-colors",
                            active
                              ? "border-primary/50 bg-primary/10"
                              : "border-transparent hover:bg-accent",
                          )}
                        >
                          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-semibold">
                            {read.has(l.id) ? (
                              <CheckCircle2
                                className="h-3.5 w-3.5 text-emerald-600"
                                aria-label="Watched"
                              />
                            ) : (
                              l.number
                            )}
                          </span>
                          <span className="min-w-0">
                            <span className="block text-sm leading-snug">{l.title}</span>
                            <span className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
                              {video ? (
                                <>
                                  <PlayCircle className="h-3 w-3" aria-hidden />{" "}
                                  {formatDuration(video.seconds)}
                                </>
                              ) : (
                                <>
                                  <Clock className="h-3 w-3" aria-hidden /> {l.minutes} min read
                                </>
                              )}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </div>
            ))}
            <button
              type="button"
              onClick={openTest}
              aria-current={testOpen ? "page" : undefined}
              className={cn(
                "flex w-full items-start gap-2.5 rounded-md border px-2.5 py-2 text-left transition-colors",
                testOpen
                  ? "border-[#c9a227]/60 bg-[#c9a227]/10"
                  : "border-transparent hover:bg-accent",
              )}
            >
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#c9a227]/20 text-[#a8841a]">
                {certificate ? (
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                ) : (
                  <Award className="h-3 w-3" aria-hidden />
                )}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium leading-snug">Final test</span>
                <span className="mt-0.5 block text-[11px] text-muted-foreground">
                  {certificate
                    ? `Passed · ${certificate.score}/${certificate.total}`
                    : "Badge and PDF certificate"}
                </span>
              </span>
            </button>
          </nav>
        </Panel>
      </div>
    </div>
  );
}

function LessonView({
  lesson,
  isRead,
  onWatched,
  onDone,
  onPrev,
}: {
  lesson: AcademyLesson;
  isRead: boolean;
  onWatched: () => void;
  onDone: () => void;
  onPrev?: () => void;
}) {
  const last = lesson.number === ACADEMY_LESSONS.length;
  const video = lessonVideo(lesson.id);
  return (
    <article className="space-y-4">
      <Panel>
        <p className="text-xs font-medium uppercase tracking-wide text-primary">
          {lesson.part} · Lesson {lesson.number} of {ACADEMY_LESSONS.length}
          {video ? ` · ${formatDuration(video.seconds)} video` : ""}
        </p>
        <h2 className="mt-1 text-xl font-semibold tracking-tight">{lesson.title}</h2>
        {video ? (
          <video
            key={lesson.id}
            className="mt-3 aspect-video w-full rounded-md bg-black"
            src={video.src}
            poster={video.poster}
            controls
            playsInline
            preload="metadata"
            onEnded={onWatched}
          >
            Your browser cannot play this video.
          </video>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">{lesson.summary}</p>
        )}
        <div className="mt-4 rounded-md bg-muted/50 p-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            What you will learn
          </h3>
          <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
            {lesson.learn.map((item) => (
              <li key={item} className="flex gap-2">
                <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
                {item}
              </li>
            ))}
          </ul>
        </div>
      </Panel>

      <details className="group rounded-lg border bg-card" open={!video}>
        <summary className="flex cursor-pointer items-center gap-2 p-4 text-sm font-medium">
          <FileText className="h-4 w-4 text-muted-foreground" aria-hidden />
          Lesson notes
          <span className="font-normal text-muted-foreground">
            · optional reading: full text, worked example and key terms
          </span>
          <ChevronRight
            className="ml-auto h-4 w-4 text-muted-foreground transition-transform group-open:rotate-90"
            aria-hidden
          />
        </summary>
        <div className="space-y-4 border-t p-4">
          <Panel>
            <div className="max-w-3xl space-y-5">
              {lesson.sections.map((s) => (
                <section key={s.heading}>
                  <h3 className="text-base font-semibold">{s.heading}</h3>
                  {s.paragraphs.map((p) => (
                    <p
                      key={p.slice(0, 40)}
                      className="mt-2 text-sm leading-relaxed text-foreground/90"
                    >
                      {p}
                    </p>
                  ))}
                </section>
              ))}
            </div>
          </Panel>

          <Panel title={`Worked example: ${lesson.example.title}`}>
            <ol className="list-decimal space-y-1 pl-5 text-sm tabular-nums">
              {lesson.example.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            <p className="mt-3 rounded-md border-l-4 border-primary bg-primary/5 px-3 py-2 text-sm font-medium">
              {lesson.example.result}
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              Figures in worked examples are illustrative, not market quotations or tariffs, unless
              the example says they come from this dashboard.
            </p>
          </Panel>

          <div className="grid gap-4 md:grid-cols-2">
            <Panel title="Key terms">
              <dl className="space-y-2 text-sm">
                {lesson.terms.map((t) => (
                  <div key={t.term}>
                    <dt className="font-medium">{t.term}</dt>
                    <dd className="text-muted-foreground">{t.meaning}</dd>
                  </div>
                ))}
              </dl>
            </Panel>
            {lesson.dashboard && (
              <Panel title="In this dashboard">
                <p className="text-sm text-muted-foreground">{lesson.dashboard.text}</p>
                <Link
                  to={lesson.dashboard.to as never}
                  className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
                >
                  Open {lesson.dashboard.label} <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                </Link>
              </Panel>
            )}
          </div>
        </div>
      </details>

      <div className="flex flex-wrap items-center justify-between gap-2">
        {onPrev ? (
          <button
            type="button"
            onClick={onPrev}
            className="inline-flex items-center gap-1 rounded-md border px-3 py-2 text-sm hover:bg-accent"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden /> Previous lesson
          </button>
        ) : (
          <span />
        )}
        <button
          type="button"
          onClick={onDone}
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90"
        >
          {isRead ? "" : "Mark as watched · "}
          {last ? "Take the final test" : "Next lesson"}
          {last ? (
            <Award className="h-4 w-4" aria-hidden />
          ) : (
            <ChevronRight className="h-4 w-4" aria-hidden />
          )}
        </button>
      </div>
    </article>
  );
}
