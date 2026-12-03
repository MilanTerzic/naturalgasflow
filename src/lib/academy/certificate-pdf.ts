// Dependency-free PDF certificate for the Gas Academy (one landscape A4 page, standard
// Helvetica fonts). Adapted from Power Pulse's Power Academy certificate.
// Text is encoded in WinAnsi; characters it lacks are transliterated (č → c, đ → dj).

export type CertificateInput = {
  fullName: string;
  title: string;
  level: number;
  score: number;
  total: number;
  passedAt: string;
  code: string;
  course: string;
  lessons: string[];
};

const W = 842;
const H = 595;

// Adobe AFM advance widths (1/1000 em) for ASCII 32..126.
const HELVETICA = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556,
  556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833,
  722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556,
  556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334,
  260, 334, 584,
];
const HELVETICA_BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556,
  556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833,
  722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611,
  556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389,
  280, 389, 584,
];

type Font = "F1" | "F2" | "F3"; // Helvetica, Helvetica-Bold, Helvetica-Oblique

// WinAnsi code points for letters outside Latin-1 that Serbian names use.
const WIN_ANSI: Record<string, number> = { "Š": 0x8a, "š": 0x9a, "Ž": 0x8e, "ž": 0x9e, "–": 0x96, "—": 0x97, "·": 0xb7, "€": 0x80, "’": 0x92 };
const TRANSLIT: Record<string, string> = { "Č": "C", "č": "c", "Ć": "C", "ć": "c", "Đ": "Dj", "đ": "dj", "→": "->", "↔": "<->", "₁": "1", "₂": "2" };

/** Text as WinAnsi byte values (each char < 256). */
export function toWinAnsi(text: string): string {
  let out = "";
  for (const ch of text) {
    if (WIN_ANSI[ch] !== undefined) { out += String.fromCharCode(WIN_ANSI[ch]); continue; }
    if (TRANSLIT[ch] !== undefined) { out += TRANSLIT[ch]; continue; }
    const code = ch.charCodeAt(0);
    if (code < 256) { out += ch; continue; }
    out += ch.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\x20-\xff]/g, "?");
  }
  return out;
}

function width(text: string, font: Font, size: number) {
  const table = font === "F2" ? HELVETICA_BOLD : HELVETICA;
  let units = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    units += code >= 32 && code <= 126 ? table[code - 32] : 556;
  }
  return (units * size) / 1000;
}

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => (v / 255).toFixed(3)).join(" ");
};

class Page {
  ops: string[] = [];
  fill(hex: string) { this.ops.push(`${rgb(hex)} rg`); return this; }
  stroke(hex: string) { this.ops.push(`${rgb(hex)} RG`); return this; }
  rect(x: number, y: number, w: number, h: number, mode: "f" | "S") { this.ops.push(`${x} ${y} ${w} ${h} re ${mode}`); return this; }
  lineWidth(w: number) { this.ops.push(`${w} w`); return this; }
  line(x1: number, y1: number, x2: number, y2: number) { this.ops.push(`${x1} ${y1} m ${x2} ${y2} l S`); return this; }
  circle(cx: number, cy: number, r: number, mode: "f" | "S") {
    const k = 0.5523 * r;
    this.ops.push(
      `${cx + r} ${cy} m`,
      `${cx + r} ${cy + k} ${cx + k} ${cy + r} ${cx} ${cy + r} c`,
      `${cx - k} ${cy + r} ${cx - r} ${cy + k} ${cx - r} ${cy} c`,
      `${cx - r} ${cy - k} ${cx - k} ${cy - r} ${cx} ${cy - r} c`,
      `${cx + k} ${cy - r} ${cx + r} ${cy - k} ${cx + r} ${cy} c`,
      mode,
    );
    return this;
  }
  text(raw: string, x: number, y: number, font: Font, size: number, hex: string, align: "left" | "center" | "right" = "left", spacing = 0) {
    const s = toWinAnsi(raw);
    const w = width(s, font, size) + spacing * Math.max(0, s.length - 1);
    const left = align === "center" ? x - w / 2 : align === "right" ? x - w : x;
    this.ops.push(`BT /${font} ${size} Tf ${rgb(hex)} rg ${spacing} Tc ${left.toFixed(2)} ${y} Td (${esc(s)}) Tj ET`);
    return this;
  }
}

function longDate(iso: string) {
  const d = new Date(iso);
  return Number.isFinite(d.getTime())
    ? d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Belgrade" })
    : iso.slice(0, 10);
}

/** Build the certificate and return it as PDF bytes. */
export function buildCertificatePdf(input: CertificateInput): Uint8Array {
  const NAVY = "#0d1b2a";
  const TEAL = "#14a3a3";
  const GOLD = "#c9a227";
  const INK = "#1f2933";
  const MUTED = "#5b6875";
  const p = new Page();

  // Background and frame.
  p.fill("#fbfaf7").rect(0, 0, W, H, "f");
  p.fill(NAVY).rect(0, H - 92, W, 92, "f");
  p.fill(TEAL).rect(0, H - 98, W, 6, "f");
  p.stroke(GOLD).lineWidth(2).rect(22, 22, W - 44, H - 44, "S");
  p.stroke(GOLD).lineWidth(0.6).rect(30, 30, W - 60, H - 60, "S");

  // Header band.
  p.text("SERBIA GAS DASHBOARD  ·  GAS ACADEMY", W / 2, H - 52, "F2", 13, "#e8edf2", "center", 2.5);
  p.text("Balkan gas markets and the HU–BG spread", W / 2, H - 72, "F3", 10, "#9fb3c8", "center");

  // Badge (right).
  const bx = W - 128;
  const by = H - 205;
  p.fill(GOLD).circle(bx, by, 50, "f");
  p.fill(NAVY).circle(bx, by, 43, "f");
  p.stroke(GOLD).lineWidth(1).circle(bx, by, 38, "S");
  p.text(`L${input.level}`, bx, by - 4, "F2", 28, "#ffffff", "center");
  p.text("GAS TRADER", bx, by - 21, "F2", 6, GOLD, "center", 0.6);

  // Body.
  p.text("CERTIFICATE OF ACHIEVEMENT", W / 2, H - 160, "F2", 26, NAVY, "center", 1.5);
  p.stroke(TEAL).lineWidth(1.2).line(W / 2 - 90, H - 176, W / 2 + 90, H - 176);
  p.text("This certifies that", W / 2, H - 212, "F3", 13, MUTED, "center");
  p.text(input.fullName, W / 2, H - 258, "F2", 34, INK, "center");
  p.stroke("#c8ced6").lineWidth(0.8).line(W / 2 - 220, H - 270, W / 2 + 220, H - 270);
  p.text(`has completed ${input.course} and passed its final test, and is awarded the title`, W / 2, H - 300, "F1", 13, MUTED, "center");
  p.text(input.title, W / 2, H - 336, "F2", 24, TEAL, "center");
  const pct = input.total ? Math.round((input.score / input.total) * 100) : 0;
  p.text(`Score ${input.score} / ${input.total} (${pct}%)   ·   ${longDate(input.passedAt)}`, W / 2, H - 364, "F1", 12, INK, "center");

  // Lessons covered.
  p.text("LESSONS COMPLETED", 70, 176, "F2", 8, MUTED, "left", 1.2);
  const perCol = Math.ceil(input.lessons.length / 2);
  input.lessons.forEach((lesson, i) => {
    const col = i < perCol ? 0 : 1;
    const row = i % perCol;
    p.text(`${i + 1}. ${lesson}`, 70 + col * 360, 162 - row * 12, "F1", 8, INK);
  });

  // Footer.
  p.stroke("#c8ced6").lineWidth(0.6).line(70, 66, W - 70, 66);
  p.text(`Certificate ID ${input.code}`, 70, 50, "F2", 9, NAVY);
  p.text("Issued by the Serbia Gas Dashboard · naturalgasflow.lovable.app", W - 70, 50, "F1", 9, MUTED, "right");

  return assemble(p.ops.join("\n"));
}

function assemble(content: string): Uint8Array {
  const fonts = (base: string) => `<< /Type /Font /Subtype /Type1 /BaseFont /${base} /Encoding /WinAnsiEncoding >>`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R /F3 7 0 R >> >> >>`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    fonts("Helvetica"),
    fonts("Helvetica-Bold"),
    fonts("Helvetica-Oblique"),
    "<< /Title (Gas Academy certificate) /Producer (Serbia Gas Dashboard) >>",
  ];
  let out = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) out += `${String(offset).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 8 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
  return bytes;
}

/** Trigger a browser download of the certificate. */
export function downloadCertificatePdf(input: CertificateInput) {
  const bytes = buildCertificatePdf(input);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Gas-Academy-Level-${input.level}-${toWinAnsi(input.fullName).replace(/[^A-Za-z0-9]+/g, "-")}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5_000);
}
