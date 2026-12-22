// Demand outlook chart for the newsletter: forecast demand bars (turquoise, mcm/d, left axis)
// and Belgrade temperature (blue line, °C, right axis), D+1 highlighted, the peak annotated
// and the previous 7 days' average as a dashed reference. Pure SVG string, no dependencies,
// so the page renders it and the sender screenshots exactly what the tests check.

import type { DemandOutlook } from "./brief";

const ok = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);

export function niceRange(lo: number, hi: number, ticks = 4): { min: number; max: number; step: number } {
  const span = Math.max(hi - lo, 1e-6);
  const raw = span / ticks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  return { min: Math.floor(lo / step) * step, max: Math.ceil(hi / step) * step, step };
}

export function demandChartSvg(d: DemandOutlook, width = 688, height = 250): string {
  // Type is sized for phones, which show the 688 px image at about half size.
  const pad = { l: 46, r: 48, t: 30, b: 46 };
  const w = width - pad.l - pad.r;
  const h = height - pad.t - pad.b;
  const n = d.rows.length;
  const demands = d.rows.map((r) => r.demand).filter(ok);
  const temps = d.rows.map((r) => r.temperature).filter(ok);
  const dMax = niceRange(0, Math.max(...demands, ok(d.hist7Avg) ? d.hist7Avg : 0, 1) * 1.12);
  const tR = temps.length ? niceRange(Math.min(...temps) - 1, Math.max(...temps) + 1) : null;
  const x = (k: number) => pad.l + (w / n) * (k + 0.5);
  const yD = (v: number) => pad.t + h - (v / dMax.max) * h;
  const yT = (v: number) => (tR ? pad.t + h - ((v - tR.min) / (tR.max - tR.min)) * h : 0);
  const bw = Math.min(46, (w / n) * 0.56);
  const out: string[] = [];
  const font = `font-family="Segoe UI,Arial,sans-serif"`;
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img">`,
    `<rect width="${width}" height="${height}" fill="#111B25"/>`,
  );
  for (let v = 0; v <= dMax.max + 1e-9; v += dMax.step) {
    const y = yD(v);
    out.push(
      `<line x1="${pad.l}" x2="${pad.l + w}" y1="${y}" y2="${y}" stroke="#223240" stroke-width="1"/>`,
      `<text x="${pad.l - 6}" y="${y + 5}" text-anchor="end" font-size="15" fill="#A1B2C3" ${font}>${+v.toFixed(1)}</text>`,
    );
  }
  if (tR)
    for (let v = tR.min; v <= tR.max + 1e-9; v += tR.step)
      out.push(
        `<text x="${pad.l + w + 6}" y="${yT(v) + 4}" font-size="15" fill="#60A5FA" ${font}>${+v.toFixed(1)}°</text>`,
      );
  out.push(
    `<text x="4" y="16" font-size="15" fill="#2DD4BF" ${font}>mcm/d</text>`,
    `<text x="${pad.l + w + 6}" y="16" font-size="15" fill="#60A5FA" ${font}>°C</text>`,
  );
  d.rows.forEach((r, k) => {
    const label = new Date(`${r.date}T12:00:00Z`).toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      timeZone: "UTC",
    });
    out.push(
      `<text x="${x(k)}" y="${height - 26}" text-anchor="middle" font-size="16" fill="${r.isD1 ? "#F1F5F9" : "#A1B2C3"}" font-weight="${r.isD1 ? 600 : 400}" ${font}>${label}</text>`,
      r.isToday || r.isD1
        ? `<text x="${x(k)}" y="${height - 7}" text-anchor="middle" font-size="14" font-weight="600" fill="#2DD4BF" ${font}>${r.isToday ? "today" : "D+1"}</text>`
        : "",
    );
    if (!ok(r.demand)) return;
    const y = yD(r.demand);
    out.push(
      `<rect x="${x(k) - bw / 2}" y="${y}" width="${bw}" height="${pad.t + h - y}" rx="2" fill="#2DD4BF" fill-opacity="${r.isD1 ? 1 : r.isToday ? 0.45 : 0.7}"${r.isD1 ? ' stroke="#F1F5F9" stroke-width="1.5"' : ""}/>`,
    );
    if (r.isPeak)
      out.push(
        `<text x="${x(k)}" y="${y - 6}" text-anchor="middle" font-size="17" font-weight="600" fill="#F1F5F9" ${font}>peak ${r.demand.toFixed(1)}</text>`,
      );
    else if (r.isD1)
      out.push(
        `<text x="${x(k)}" y="${y - 6}" text-anchor="middle" font-size="17" font-weight="600" fill="#F1F5F9" ${font}>${r.demand.toFixed(1)}</text>`,
      );
  });
  if (ok(d.hist7Avg)) {
    const y = yD(d.hist7Avg);
    out.push(
      `<line x1="${pad.l}" x2="${pad.l + w}" y1="${y}" y2="${y}" stroke="#A1B2C3" stroke-width="1" stroke-dasharray="4 3"/>`,
      `<text x="${pad.l + 4}" y="${y - 4}" font-size="15" fill="#A1B2C3" ${font}>prev. 7-day avg ${d.hist7Avg.toFixed(1)}</text>`,
    );
  }
  if (tR) {
    const pts = d.rows
      .map((r, k) => (ok(r.temperature) ? `${x(k).toFixed(1)},${yT(r.temperature).toFixed(1)}` : null))
      .filter((p): p is string => p !== null);
    if (pts.length > 1)
      out.push(`<polyline points="${pts.join(" ")}" fill="none" stroke="#60A5FA" stroke-width="2"/>`);
    d.rows.forEach((r, k) => {
      if (ok(r.temperature))
        out.push(`<circle cx="${x(k)}" cy="${yT(r.temperature)}" r="3" fill="#60A5FA"/>`);
    });
  }
  out.push("</svg>");
  return out.join("");
}
