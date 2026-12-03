import { test } from "node:test";
import assert from "node:assert/strict";
import { ACADEMY_LESSONS } from "../src/lib/academy/lessons.ts";
import {
  ACADEMY_PASS_MARK,
  ACADEMY_QUESTIONS,
  gradeAcademyQuiz,
  publicQuestions,
  servedOrder,
} from "../src/lib/academy/quiz.ts";
import { buildCertificatePdf } from "../src/lib/academy/certificate-pdf.ts";

test("lessons are numbered in order with unique ids and complete content", () => {
  assert.deepEqual(
    ACADEMY_LESSONS.map((l) => l.number),
    ACADEMY_LESSONS.map((_, i) => i + 1),
  );
  assert.equal(new Set(ACADEMY_LESSONS.map((l) => l.id)).size, ACADEMY_LESSONS.length);
  for (const l of ACADEMY_LESSONS) {
    assert.ok(l.sections.length >= 2, `${l.id} sections`);
    assert.ok(l.example.steps.length >= 2, `${l.id} example`);
    assert.ok(l.terms.length >= 3, `${l.id} terms`);
  }
});

test("every lesson is tested and every question belongs to a lesson", () => {
  const ids = new Set(ACADEMY_LESSONS.map((l) => l.id));
  for (const q of ACADEMY_QUESTIONS) {
    assert.ok(ids.has(q.lesson), `${q.id} → ${q.lesson}`);
    assert.ok(q.correct >= 0 && q.correct < q.options.length, `${q.id} key`);
    assert.equal(new Set(q.options).size, q.options.length, `${q.id} duplicate option`);
  }
  for (const id of ids)
    assert.ok(
      ACADEMY_QUESTIONS.some((q) => q.lesson === id),
      `${id} has no question`,
    );
  assert.equal(new Set(ACADEMY_QUESTIONS.map((q) => q.id)).size, ACADEMY_QUESTIONS.length);
  assert.ok(ACADEMY_PASS_MARK < ACADEMY_QUESTIONS.length);
});

test("served questions carry no answer key and shuffle the correct answer around", () => {
  const pub = publicQuestions();
  for (const q of pub) assert.deepEqual(Object.keys(q).sort(), ["id", "lesson", "options", "text"]);
  const positions = new Set(ACADEMY_QUESTIONS.map((q) => servedOrder(q).indexOf(q.correct)));
  assert.ok(positions.size >= 3, "correct answers are not always in the same position");
  // Same order every time.
  assert.deepEqual(servedOrder(ACADEMY_QUESTIONS[0]), servedOrder(ACADEMY_QUESTIONS[0]));
});

test("grading uses served positions; pass mark applies", () => {
  const perfect = Object.fromEntries(
    ACADEMY_QUESTIONS.map((q) => [q.id, servedOrder(q).indexOf(q.correct)]),
  );
  const all = gradeAcademyQuiz(perfect);
  assert.equal(all.score, ACADEMY_QUESTIONS.length);
  assert.equal(all.passed, true);
  const wrong = Object.fromEntries(
    ACADEMY_QUESTIONS.map((q) => [
      q.id,
      (servedOrder(q).indexOf(q.correct) + 1) % q.options.length,
    ]),
  );
  assert.equal(gradeAcademyQuiz(wrong).score, 0);
  const justFail = { ...perfect };
  for (const q of ACADEMY_QUESTIONS.slice(0, ACADEMY_QUESTIONS.length - ACADEMY_PASS_MARK + 1))
    justFail[q.id] = wrong[q.id];
  assert.equal(gradeAcademyQuiz(justFail).passed, false);
  assert.equal(gradeAcademyQuiz({}).score, 0);
});

test("certificate PDF is a single valid page with the course and all lessons", () => {
  const bytes = buildCertificatePdf({
    fullName: "Milan Terzić",
    title: "Level 1 Balkan Gas Trader",
    level: 1,
    score: 25,
    total: 27,
    passedAt: "2026-12-03T10:00:00Z",
    code: "NGA1-TEST",
    course: "Balkan Gas Markets & the HU–BG Spread",
    lessons: ACADEMY_LESSONS.map((l) => l.title),
  });
  const text = Buffer.from(bytes).toString("latin1");
  assert.ok(text.startsWith("%PDF-1.4"));
  assert.ok(text.trimEnd().endsWith("%%EOF"));
  assert.ok(text.includes("Milan Terzic"), "č transliterated");
  assert.ok(text.includes("HU\x96BG"), "en dash in WinAnsi");
  assert.ok(text.includes("13. Catching the Spread"));
});

test("every lesson has a video and a poster in public/academy", async () => {
  const { existsSync } = await import("node:fs");
  const { lessonVideo, VIDEO_IDS } = await import("../src/lib/academy/videos.ts");
  assert.deepEqual(
    VIDEO_IDS,
    ACADEMY_LESSONS.map((l) => l.id),
  );
  for (const l of ACADEMY_LESSONS) {
    const v = lessonVideo(l.id);
    assert.ok(v && v.seconds > 30, `${l.id} video`);
    assert.ok(existsSync(`public${v.src}`), `${v.src} missing`);
    assert.ok(existsSync(`public${v.poster}`), `${v.poster} missing`);
  }
});
