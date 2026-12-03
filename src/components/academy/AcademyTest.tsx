import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Award, CheckCircle2, Download, RotateCcw, XCircle } from "lucide-react";
import { useState } from "react";
import { getAcademyQuiz, submitAcademyQuiz } from "@/lib/data/academy.functions";
import { ACADEMY_LESSONS, COURSE_TITLE } from "@/lib/academy/lessons";
import { cn } from "@/lib/utils";
import {
  ACADEMY_CERTIFICATE_QUERY,
  AcademyBadge,
  Panel,
  downloadAcademyCertificate,
  useAcademyCertificate,
} from "./AcademyBadge";

const LESSON_NUMBER = new Map(ACADEMY_LESSONS.map((l) => [l.id, l.number]));

/** Final test: questions per lesson, graded on the server. */
export function AcademyTest() {
  const queryClient = useQueryClient();
  const quiz = useQuery({
    queryKey: ["academy-quiz"],
    queryFn: () => getAcademyQuiz(),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const certificate = useAcademyCertificate();
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [fullName, setFullName] = useState("");
  const submit = useMutation({
    mutationFn: () => submitAcademyQuiz({ data: { answers, fullName } }),
    onSuccess: (r) => {
      if (r.certificate)
        queryClient.setQueryData(ACADEMY_CERTIFICATE_QUERY, {
          certificate: r.certificate,
          error: null,
        });
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
  });

  const earned = certificate.data?.certificate ?? null;
  const result = submit.data;
  const questions = quiz.data?.questions ?? [];
  const answered = questions.filter((q) => answers[q.id] !== undefined).length;
  const byId = new Map(result?.results.map((r) => [r.id, r]) ?? []);

  if (quiz.isLoading)
    return (
      <Panel title="Final test">
        <p className="text-sm text-muted-foreground">Loading the test…</p>
      </Panel>
    );
  if (quiz.isError || !quiz.data)
    return (
      <Panel title="Final test">
        <p className="text-sm text-destructive">
          The test could not be loaded: {quiz.error instanceof Error ? quiz.error.message : "try again later"}.
        </p>
      </Panel>
    );

  return (
    <div className="space-y-4">
      {earned && (
        <Panel title="Your certificate">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <AcademyBadge title={earned.title} />
              <p className="text-sm text-muted-foreground">
                {earned.fullName} · {earned.score}/{earned.total} ·{" "}
                {new Date(earned.passedAt).toLocaleDateString("en-GB")} · ID {earned.code}
              </p>
            </div>
            <button
              type="button"
              onClick={() => downloadAcademyCertificate(earned)}
              className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90"
            >
              <Download className="h-4 w-4" aria-hidden /> Download PDF certificate
            </button>
          </div>
        </Panel>
      )}

      {result && (
        <Panel title={result.passed ? "Passed" : "Not passed yet"}>
          <div className="flex flex-wrap items-center gap-3">
            {result.passed ? (
              <Award className="h-6 w-6 text-[#c9a227]" aria-hidden />
            ) : (
              <XCircle className="h-6 w-6 text-destructive" aria-hidden />
            )}
            <p className="text-sm">
              You scored{" "}
              <span className="font-semibold">
                {result.score} / {result.total}
              </span>
              .{" "}
              {result.passed
                ? `Your ${quiz.data.title} badge is earned and the certificate is ready to download.`
                : `You need ${quiz.data.passMark} correct answers. Read the explanations below, review the lessons and try again.`}
            </p>
            {!result.passed && (
              <button
                type="button"
                onClick={() => {
                  submit.reset();
                  setAnswers({});
                }}
                className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm hover:bg-accent"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Try again
              </button>
            )}
          </div>
        </Panel>
      )}

      <Panel title={`${COURSE_TITLE} · Final test`}>
        <p className="text-sm text-muted-foreground">
          {questions.length} questions covering all {ACADEMY_LESSONS.length} lessons. Pass with{" "}
          {quiz.data.passMark} correct answers to earn the{" "}
          <span className="font-medium text-foreground">{quiz.data.title}</span> badge and a PDF
          certificate.
          {earned ? " You have already passed; you can retake it for practice." : ""}
        </p>
        <ol className="mt-4 space-y-5">
          {questions.map((q, index) => {
            const graded = byId.get(q.id);
            return (
              <li key={q.id} className="rounded-md border p-3">
                <p className="text-sm font-medium">
                  <span className="mr-2 text-muted-foreground">{index + 1}.</span>
                  {q.text}
                  <span className="ml-2 text-[11px] font-normal text-muted-foreground">
                    Lesson {LESSON_NUMBER.get(q.lesson)}
                  </span>
                </p>
                <div className="mt-2 grid gap-1.5">
                  {q.options.map((option, i) => {
                    const chosen = answers[q.id] === i;
                    const isCorrect = graded && graded.correct === i;
                    const isWrongChoice = graded && chosen && !graded.ok;
                    return (
                      <label
                        key={option}
                        className={cn(
                          "flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2 text-sm transition-colors",
                          graded
                            ? isCorrect
                              ? "border-emerald-500/60 bg-emerald-500/10"
                              : isWrongChoice
                                ? "border-destructive/60 bg-destructive/10"
                                : "border-transparent"
                            : chosen
                              ? "border-primary/60 bg-primary/10"
                              : "hover:bg-accent",
                        )}
                      >
                        <input
                          type="radio"
                          name={q.id}
                          className="mt-0.5"
                          checked={chosen}
                          disabled={Boolean(result)}
                          onChange={() => setAnswers((cur) => ({ ...cur, [q.id]: i }))}
                        />
                        <span className="flex-1">{option}</span>
                        {graded && isCorrect && (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
                        )}
                      </label>
                    );
                  })}
                </div>
                {graded && <p className="mt-2 text-xs text-muted-foreground">{graded.explanation}</p>}
              </li>
            );
          })}
        </ol>

        {!result && (
          <div className="mt-5 flex flex-wrap items-end gap-3 border-t pt-4">
            {!earned && (
              <label className="grid gap-1 text-sm">
                <span className="text-xs text-muted-foreground">Full name for the certificate</span>
                <input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  maxLength={80}
                  placeholder="First and last name"
                  className="w-72 rounded-md border bg-background px-3 py-2"
                />
              </label>
            )}
            <button
              type="button"
              disabled={
                answered < questions.length ||
                submit.isPending ||
                (!earned && fullName.trim().length < 2)
              }
              onClick={() => submit.mutate()}
              className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submit.isPending ? "Checking…" : "Submit answers"}
            </button>
            <span className="text-xs text-muted-foreground">
              {answered}/{questions.length} answered
              {!earned && fullName.trim().length < 2 ? " · enter your name" : ""}
            </span>
            {submit.isError && (
              <span className="text-xs text-destructive">{(submit.error as Error).message}</span>
            )}
          </div>
        )}
      </Panel>
    </div>
  );
}
