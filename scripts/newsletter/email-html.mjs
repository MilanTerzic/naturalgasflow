// Builds the newsletter email (HTML + plain text) from the page metadata and the section
// screenshots. Pure and dependency-free (unit-tested in tests/newsletter-email.test.mjs).
//
// Outlook desktop renders with Word: it ignores CSS backgrounds on <body>, max-width and
// border-radius, so colours are also set with bgcolor attributes, widths with width
// attributes, and an MSO-only fixed-width table keeps the layout at 760 px. Phones scale
// the 728 px images to the screen width; the sender captures them at 2x so they stay sharp.

const BG = "#0d1216";
const FG = "#e8edf2";
const MUTED = "#8b98a5";
const ACCENT = "#5fd4cf";

export const escapeHtml = (s) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );

/** Section list in email order: from the page metadata, else the fallback list. */
export function sectionList(info, fallback) {
  if (Array.isArray(info?.sections) && info.sections.length) {
    return info.sections
      .filter((s) => s && typeof s.id === "string")
      .map((s, i) => ({ id: s.id, n: Number.isFinite(s.n) ? s.n : i + 1, title: String(s.title ?? s.id) }));
  }
  return fallback.map((s, i) => ({ ...s, n: i + 1 }));
}

const label = (s) => `§${s.n} ${s.title}`;

/**
 * @param {object} args
 * @param {string} args.today
 * @param {object} args.info    page metadata (headline, summary, alerts, flowDay, ...)
 * @param {string[]} args.notes  lines about missing or late data
 * @param {Array<{id: string}>} args.images  rendered sections, in order
 * @param {Array<{id: string, title: string}>} args.fallbackSections
 */
export function buildEmail({ today, info, notes, images, fallbackSections }) {
  const sections = sectionList(info, fallbackSections);
  const byId = new Map(sections.map((s) => [s.id, s]));
  const shown = images.map(({ id }) => byId.get(id) ?? { id, n: "?", title: id });
  const missingSections = sections.filter((s) => !images.some((im) => im.id === s.id));
  const headline = typeof info.headline === "string" && info.headline ? info.headline : null;
  const alerts = Array.isArray(info.alerts) ? info.alerts : [];
  const summary = Array.isArray(info.summary) ? info.summary : [];
  const td = `font-family:Segoe UI,Arial,sans-serif;color:${FG};`;

  const contents = shown
    .map((s) => `<span style="white-space:nowrap;">${escapeHtml(label(s))}</span>`)
    .join(` <span style="color:${MUTED};">·</span> `);

  const html = `<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<meta name="supported-color-schemes" content="dark light">
<title>Serbia gas daily · ${escapeHtml(today)}</title>
<!--[if mso]><style>table,td,div,p,li{font-family:Segoe UI,Arial,sans-serif !important;}</style><![endif]-->
</head>
<body style="margin:0;padding:0;background:${BG};" bgcolor="${BG}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${BG}" style="background:${BG};"><tr><td align="center" bgcolor="${BG}">
<!--[if mso]><table role="presentation" width="760" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="760" cellpadding="0" cellspacing="0" border="0" bgcolor="${BG}" style="max-width:760px;width:100%;background:${BG};">
<tr><td style="padding:24px 16px 8px;${td}" bgcolor="${BG}">
<div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;color:${ACCENT};font-weight:600;">Serbia gas daily</div>
<div style="font-size:24px;line-height:1.25;font-weight:600;margin-top:4px;color:${FG};">${escapeHtml(today)}${info.flowDay ? ` · flows for gas day ${escapeHtml(info.flowDay)}` : ""}</div>
${
  headline
    ? `<div style="font-size:12px;letter-spacing:1px;text-transform:uppercase;color:${MUTED};font-weight:600;margin-top:16px;">What changed</div>
<div style="font-size:18px;line-height:1.45;font-weight:600;margin-top:4px;color:${FG};">${escapeHtml(headline)}</div>`
    : ""
}
${
  alerts.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:14px;"><tr><td bgcolor="#1f1a10" style="padding:10px 12px;border:1px solid #b7791f;background:#1f1a10;${td}">
<div style="font-size:11px;letter-spacing:1px;text-transform:uppercase;color:#f6ad55;font-weight:600;">Alerts</div>
${alerts.map((a) => `<div style="font-size:15px;line-height:1.5;margin-top:4px;color:${FG};">${escapeHtml(a)}</div>`).join("\n")}
</td></tr></table>`
    : ""
}
<ul style="font-size:16px;line-height:1.55;padding-left:20px;margin:14px 0 0;color:${FG};">
${summary.map((line) => `<li style="margin-bottom:8px;">${escapeHtml(line)}</li>`).join("\n")}
</ul>
${notes.map((n) => `<p style="font-size:14px;color:#e5a13a;margin:8px 0 0;">${escapeHtml(n)}</p>`).join("\n")}
<p style="font-size:13px;line-height:1.5;color:${MUTED};margin:16px 0 0;">In this issue: ${contents}</p>
${
  missingSections.length
    ? `<p style="font-size:13px;line-height:1.5;color:#e5a13a;margin:6px 0 0;">Not rendered today: ${missingSections.map((s) => escapeHtml(label(s))).join(", ")}.</p>`
    : ""
}
<p style="font-size:13px;line-height:1.5;color:${MUTED};margin:6px 0 0;">Feedback: reply and quote the section number, e.g. &ldquo;§4: add CEGH month-ahead&rdquo;.</p>
</td></tr>
${shown
  .map(
    (s) =>
      `<tr><td style="padding:14px 16px 0;${td}font-size:14px;font-weight:600;" bgcolor="${BG}"><span style="color:${ACCENT};">§${escapeHtml(s.n)}</span> ${escapeHtml(s.title)}</td></tr>
<tr><td style="padding:6px 16px 8px;" bgcolor="${BG}"><img src="cid:${escapeHtml(s.id)}" alt="${escapeHtml(label(s))}" width="728" style="display:block;width:100%;max-width:728px;height:auto;border:0;outline:none;text-decoration:none;"></td></tr>`,
  )
  .join("\n")}
<tr><td style="padding:16px;font-family:Segoe UI,Arial,sans-serif;font-size:13px;color:${MUTED};" bgcolor="${BG}">Sources: ENTSOG, RBP, GIE AGSI+, EEX, CEGH, Balkan Gas Hub, CEEGEX, HEnEx, BRM, Open-Meteo. Automated daily summary from the Serbia gas dashboard.</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body></html>`;

  const text = [
    `Serbia gas daily · ${today}`,
    "",
    ...(headline ? [`WHAT CHANGED: ${headline}`, ""] : []),
    ...(alerts.length ? ["ALERTS", ...alerts, ""] : []),
    ...summary,
    "",
    ...notes,
    ...(notes.length ? [""] : []),
    `In this issue: ${shown.map(label).join(" · ")}`,
    ...(missingSections.length ? [`Not rendered today: ${missingSections.map(label).join(", ")}`] : []),
    "Feedback: reply and quote the section number, e.g. \"§4: ...\".",
  ].join("\n");

  return { html, text };
}
