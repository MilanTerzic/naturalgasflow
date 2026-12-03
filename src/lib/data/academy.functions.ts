// Server functions for the Gas Academy: the final test (served without answer keys, graded
// here) and the signed-in user's certificate. The quiz module is imported inside the
// handlers only, so the answer keys never reach the browser bundle.
import { createServerFn } from "@tanstack/react-start";

export interface AcademyCertificate {
  code: string;
  fullName: string;
  level: number;
  title: string;
  score: number;
  total: number;
  passedAt: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;

async function signedInUser(): Promise<{ userId: string; email: string | null }> {
  const { useAppSession } = await import("@/lib/auth-session.server");
  const session = await useAppSession();
  if (session.data.authenticated !== true || !session.data.userId)
    throw new Error("You must sign in first.");
  return { userId: session.data.userId, email: session.data.email ?? null };
}

async function db(): Promise<Loose> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as Loose;
}

async function loadCertificate(userId: string): Promise<AcademyCertificate | null> {
  const { ACADEMY_LEVEL, ACADEMY_TITLE } = await import("@/lib/academy/quiz");
  const { data, error } = await (await db())
    .from("academy_certificates")
    .select("certificate_code,full_name,level,score,total,passed_at")
    .eq("user_id", userId)
    .eq("level", ACADEMY_LEVEL)
    .maybeSingle();
  if (error) throw new Error(`Certificate unavailable: ${error.message}`);
  if (!data) return null;
  return {
    code: String(data.certificate_code),
    fullName: String(data.full_name),
    level: Number(data.level),
    title: ACADEMY_TITLE,
    score: Number(data.score),
    total: Number(data.total),
    passedAt: String(data.passed_at),
  };
}

/** The signed-in user's Gas Academy certificate, if earned. */
export const getMyAcademyCertificate = createServerFn({ method: "GET" }).handler(async () => {
  const { userId } = await signedInUser();
  try {
    return { certificate: await loadCertificate(userId), error: null as string | null };
  } catch (err) {
    return { certificate: null, error: err instanceof Error ? err.message : String(err) };
  }
});

/** The final test without answer keys, options in their served order. */
export const getAcademyQuiz = createServerFn({ method: "GET" }).handler(async () => {
  await signedInUser();
  const { publicQuestions, ACADEMY_LEVEL, ACADEMY_TITLE, ACADEMY_PASS_MARK } = await import(
    "@/lib/academy/quiz"
  );
  return {
    level: ACADEMY_LEVEL,
    title: ACADEMY_TITLE,
    passMark: ACADEMY_PASS_MARK,
    questions: publicQuestions(),
  };
});

/** Grades on the server; a pass stores the certificate (the first pass is kept). */
export const submitAcademyQuiz = createServerFn({ method: "POST" })
  .inputValidator((d: { answers?: Record<string, number>; fullName?: string }) => {
    const answers: Record<string, number> = {};
    for (const [id, v] of Object.entries(d?.answers ?? {}))
      if (/^q\d{2}$/.test(id) && Number.isInteger(v) && v >= 0 && v < 10) answers[id] = v;
    const fullName = String(d?.fullName ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80);
    return { answers, fullName };
  })
  .handler(async ({ data }) => {
    const { userId, email } = await signedInUser();
    const { gradeAcademyQuiz, ACADEMY_LEVEL } = await import("@/lib/academy/quiz");
    const grade = gradeAcademyQuiz(data.answers);
    let certificate = await loadCertificate(userId);
    if (grade.passed && !certificate) {
      if (data.fullName.length < 2) throw new Error("Enter your full name for the certificate.");
      const { randomBytes } = await import("node:crypto");
      const code = `NGA${ACADEMY_LEVEL}-${randomBytes(4).toString("hex").toUpperCase()}`;
      const { error } = await (await db()).from("academy_certificates").insert({
        certificate_code: code,
        user_id: userId,
        email,
        full_name: data.fullName,
        level: ACADEMY_LEVEL,
        score: grade.score,
        total: grade.total,
        answers: data.answers,
      });
      if (error && !/duplicate|unique/i.test(error.message))
        throw new Error(`Certificate could not be saved: ${error.message}`);
      certificate = await loadCertificate(userId);
    }
    return { ...grade, certificate };
  });
