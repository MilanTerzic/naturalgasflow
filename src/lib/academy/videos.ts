// Gas Academy video lessons: one narrated MP4 per lesson (English voiceover, burned-in captions)
// in public/academy/videos, with a poster frame in public/academy/posters. Figures in the
// videos' worked examples are illustrative unless the slide says they come from this dashboard.

/** Running time of each lesson video, in seconds. */
const SECONDS: Record<string, number> = {
  ga01: 156,
  ga02: 136,
  ga03: 153,
  ga04: 142,
  ga05: 116,
  ga06: 106,
  ga07: 97,
  ga08: 100,
  ga09: 143,
  ga10: 152,
  ga11: 128,
  ga12: 115,
  ga13: 140,
};

export interface LessonVideo {
  src: string;
  poster: string;
  seconds: number;
}

export function lessonVideo(id: string): LessonVideo | null {
  const seconds = SECONDS[id];
  if (!seconds) return null;
  return { src: `/academy/videos/${id}.mp4`, poster: `/academy/posters/${id}.jpg`, seconds };
}

export const VIDEO_IDS = Object.keys(SECONDS);

export const COURSE_VIDEO_SECONDS = Object.values(SECONDS).reduce((s, v) => s + v, 0);

/** 156 → "2:36". */
export function formatDuration(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;
}
