// Daily gas newsletter sender, run by .github/workflows/newsletter.yml.
//
// 1. Checks Belgrade time and whether today's issue already went out (a GitHub
//    artifact named gas-newsletter-sent-YYYY-MM-DD is the record; no database needed).
// 2. Opens /newsletter in Chromium and waits until every RBP day-ahead auction for D+1
//    (both rounds, closing ~17:00 and ~18:00 CET) is final, reloading every 3 minutes, and
//    sends no earlier than 18:30, so the issue shows the actual booking picture. If RBP still has not published by 19:45,
//    the issue goes out with a "not published at send time" note.
// 3. Screenshots each [data-shot] section and emails summary text + inline images,
//    one message per recipient (SMTP when configured, otherwise Resend).
// 4. Writes sent=true to GITHUB_OUTPUT so the workflow uploads the "sent" artifact.
//
// Env: APP_URL, NEWSLETTER_TOKEN, NEWSLETTER_TO (comma-separated), NEWSLETTER_FROM (Resend only)
// Delivery: SMTP_HOST + SMTP_USER + SMTP_PASSWORD (e.g. Gmail app password), else RESEND_API_KEY.
// Optional: TEST_TO (send only there, not recorded), FORCE=true (ignore window and sent record),
//   PREVIEW=true (render only: writes ./preview/ for the workflow artifact, sends nothing)
// GitHub: GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_OUTPUT (set by Actions)
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import nodemailer from "nodemailer";
import { buildEmail, sectionList, withImages } from "./email-html.mjs";

const env = (name, required = true) => {
  const value = process.env[name]?.trim();
  if (required && !value) throw new Error(`Missing ${name}`);
  return value ?? "";
};
const APP_URL = env("APP_URL").replace(/\/$/, "");
const TOKEN = env("NEWSLETTER_TOKEN");
const SMTP_HOST = env("SMTP_HOST", false);
const SMTP_USER = env("SMTP_USER", false);
const SMTP_PASSWORD = env("SMTP_PASSWORD", false);
const USE_SMTP = Boolean(SMTP_HOST && SMTP_USER && SMTP_PASSWORD);
const RESEND_API_KEY = USE_SMTP ? "" : env("RESEND_API_KEY");
const FROM = USE_SMTP ? `Serbia Gas Daily <${SMTP_USER}>` : env("NEWSLETTER_FROM");
const TEST_TO = env("TEST_TO", false);
const FORCE = env("FORCE", false) === "true";
// Preview renders like a test run and stops before any email is sent or recorded.
const PREVIEW = env("PREVIEW", false) === "true";
const RECIPIENTS = (TEST_TO || env("NEWSLETTER_TO"))
  .split(/[,;\s]+/)
  .map((s) => s.trim())
  .filter(Boolean);

// The issue goes out at ~18:30 Belgrade, after all RBP D+1 day-ahead results (incl. the
// ~18:00 CET reverse round) are final. The job starts ~18:02 so the page caches are warm.
const WINDOW_FROM = 18 * 60; // earliest start
const SEND_NOT_BEFORE = 18 * 60 + 30; // never earlier than 18:30, even when RBP is out sooner
const WAIT_UNTIL = 19 * 60 + 45; // stop waiting for RBP at 19:45 and send with a note
const SEND_DEADLINE = 20 * 60; // nothing is sent at or after 20:00
const POLL_MS = 3 * 60_000;
// Fallback when the page metadata has no section list (older deployments). Numbers come
// from the page (src/lib/newsletter/headline.ts) so "§4" means the same block every day.
const FALLBACK_SECTIONS = [
  { id: "glance", title: "At a glance" },
  { id: "bookings", title: "Daily bookings tracker" },
  { id: "hu-storage", title: "Srbijagas storage balance" },
  { id: "map-flows", title: "Balkan physical flows map" },
  { id: "flows", title: "Serbian border points" },
  { id: "prices", title: "Day-ahead hub prices" },
  { id: "arbitrage", title: "Regional arbitrage & transport economics" },
  { id: "arbitrage-analytics", title: "HU ↔ BG arbitrage analytics" },
  { id: "news-brief", title: "Market news & AI view" },
  { id: "balance", title: "Serbian demand, temperature and supply" },
  { id: "capacity", title: "Capacity and bookings" },
  { id: "storage", title: "Gas storage" },
  { id: "gas-to-power", title: "Gas-to-power" },
];
const SENT_ARTIFACT = (day) => `gas-newsletter-sent-${day}`;

function belgradeNow() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Belgrade",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      weekday: "short",
      hourCycle: "h23",
    })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value]),
  );
  return {
    day: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
    weekend: parts.weekday === "Sat" || parts.weekday === "Sun",
  };
}

/** True when today's issue was already recorded as sent by an earlier run. */
async function alreadySent(day) {
  const repo = process.env.GITHUB_REPOSITORY;
  const token = process.env.GITHUB_TOKEN;
  if (!repo || !token) {
    console.warn("GITHUB_REPOSITORY/GITHUB_TOKEN not set; cannot check the sent record.");
    return false;
  }
  const url = `https://api.github.com/repos/${repo}/actions/artifacts?name=${SENT_ARTIFACT(day)}&per_page=1`;
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`GitHub artifacts check HTTP ${response.status}`);
  const body = await response.json();
  return (body.total_count ?? 0) > 0;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function render(page, url) {
  // Three attempts: a first build warms the server caches, so a reload usually renders quickly.
  for (let attempt = 1; ; attempt++) {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
    try {
      await page.waitForSelector('[data-newsletter-ready="true"]', { timeout: 12 * 60_000 });
      const raw = await page
        .locator("[data-newsletter-metadata]")
        .getAttribute("data-newsletter-metadata");
      if (!raw) throw new Error("Newsletter rendered without its metadata");
      return JSON.parse(raw);
    } catch (error) {
      const visible = (
        await page
          .locator("main")
          .first()
          .innerText()
          .catch(() => "")
      ).slice(0, 600);
      console.log(`Render attempt ${attempt}/3 failed: ${visible || error}`);
      if (attempt === 3)
        throw new Error(`Newsletter page did not render: ${visible || error}`, { cause: error });
    }
  }
}

async function main() {
  const now = belgradeNow();
  const today = now.day;
  if (!FORCE && !TEST_TO && !PREVIEW && (now.minutes < WINDOW_FROM || now.minutes >= SEND_DEADLINE)) {
    console.log(`Outside the send window (${now.minutes} min Belgrade); nothing to do.`);
    return;
  }
  if (!FORCE && !TEST_TO && !PREVIEW && (await alreadySent(today))) {
    console.log(`Today's issue (${today}) was already sent; skipping.`);
    return;
  }

  const browser = await chromium.launch();
  const images = [];
  let info;
  try {
    const page = await browser.newPage({
      viewport: { width: 800, height: 1200 },
      // 2x: images are shown at 728 px but stay sharp on phones and high-DPI screens.
      deviceScaleFactor: 2,
      colorScheme: "dark",
    });
    // record=1 only on production runs: the page then stores today's forecast vintage once.
    const record = !TEST_TO && !PREVIEW ? "&record=1" : "";
    const pageUrl = `${APP_URL}/newsletter?token=${encodeURIComponent(TOKEN)}&today=${today}${record}`;
    console.log("Opening newsletter view for rendering.");
    info = await render(page, pageUrl);
    // ENTSOG reads on the hosted app are slow on a cold cache; a second load is warm.
    // Only reload when there is still time to finish before the cut-off.
    if (info.missing?.length && (FORCE || TEST_TO || PREVIEW || belgradeNow().minutes < WAIT_UNTIL)) {
      console.log(`Missing after first load: ${info.missing.join(", ")}; loading once more.`);
      const second = await render(page, pageUrl);
      if ((second.missing?.length ?? 0) <= info.missing.length) info = second;
    }
    // Send only once the D+1 daily booking picture is final (the page reports it in waitFor).
    while (info.waitFor?.length && !FORCE && !TEST_TO && !PREVIEW && belgradeNow().minutes < WAIT_UNTIL) {
      console.log(`Waiting for: ${info.waitFor.join(", ")}`);
      await sleep(POLL_MS);
      info = await render(page, pageUrl);
    }
    // Hold until 18:30, then reload once so the issue carries the latest RBP picture.
    if (!FORCE && !TEST_TO && !PREVIEW && belgradeNow().minutes < SEND_NOT_BEFORE) {
      while (belgradeNow().minutes < SEND_NOT_BEFORE) await sleep(15_000);
      console.log("18:30 reached; reloading for the latest RBP results.");
      info = await render(page, pageUrl);
      while (info.waitFor?.length && belgradeNow().minutes < WAIT_UNTIL) {
        console.log(`Waiting for: ${info.waitFor.join(", ")}`);
        await sleep(POLL_MS);
        info = await render(page, pageUrl);
      }
    }
    if (info.rbpWarnings?.length) console.log(`RBP warnings: ${info.rbpWarnings.join(" | ")}`);
    console.log(
      info.waitFor?.length
        ? `Still not published at ${belgradeNow().minutes} min: ${info.waitFor.join(", ")}; sending with a note.`
        : "D+1 day-ahead results are final; building the issue.",
    );
    if (info.today !== today || !Array.isArray(info.summary)) {
      throw new Error("Newsletter metadata did not match the requested day");
    }
    await page.waitForTimeout(2_000); // map and charts settle

    // Alerts and the summary are in the email as text; don't repeat them in the image.
    await page.addStyleTag({ content: "[data-email-text]{display:none !important}" });
    for (const { id } of sectionList(info, FALLBACK_SECTIONS)) {
      const element = await page.$(`[data-shot="${id}"]`);
      if (!element) continue;
      images.push({ id, png: await element.screenshot({ type: "png" }) });
    }
  } finally {
    await browser.close();
  }
  // The page-built email carries every figure as HTML; images are optional there.
  if (!images.length && typeof info.email?.html !== "string")
    throw new Error("No newsletter sections rendered");
  const imageBytes = images.reduce((sum, im) => sum + im.png.length, 0);
  console.log(`Rendered ${images.length} sections, ${(imageBytes / 1e6).toFixed(1)} MB of images.`);

  const net =
    typeof info.netIntoSerbia === "number"
      ? ` · Net into RS ${info.netIntoSerbia.toFixed(1)} mcm/d`
      : "";
  const ttf = typeof info.ttf === "number" ? ` · TTF €${info.ttf.toFixed(2)}` : "";
  // The page builds the email (HTML, text, subject) from its typed brief; older deployments
  // without it fall back to the screenshot email below.
  const pageEmail =
    info.email && typeof info.email.html === "string" && typeof info.email.subject === "string"
      ? info.email
      : null;
  const subject = pageEmail?.subject || `Serbia gas daily · ${today}${net}${ttf}`;
  const notes = [
    info.missing?.length ? `Unavailable at send time: ${info.missing.join(", ")}.` : "",
    info.awaiting?.length ? `No next-day price yet: ${info.awaiting.join(", ")}.` : "",
    info.waitFor?.length ? `Not published at send time: ${info.waitFor.join(", ")}.` : "",
  ].filter(Boolean);
  // Data-status notes go to the Actions log only; readers don't see them.
  for (const n of notes) console.log(n);
  const { html, text } = pageEmail
    ? withImages(pageEmail, images)
    : buildEmail({ today, info, notes, images, fallbackSections: FALLBACK_SECTIONS });

  if (PREVIEW) {
    // Files for the workflow artifact: the email as sent (cid: images) and a browser copy.
    const dir = new URL("./preview/", import.meta.url);
    mkdirSync(dir, { recursive: true });
    for (const { id, png } of images) writeFileSync(new URL(`${id}.png`, dir), png);
    writeFileSync(new URL("email.html", dir), html);
    writeFileSync(new URL("email-browser.html", dir), html.replace(/src="cid:([^"]+)"/g, 'src="$1.png"'));
    writeFileSync(new URL("email.txt", dir), text);
    writeFileSync(
      new URL("summary.json", dir),
      JSON.stringify(
        {
          subject,
          htmlBytes: Buffer.byteLength(html),
          textBytes: Buffer.byteLength(text),
          images: images.map(({ id, png }) => ({ id, bytes: png.length })),
          imageBytes,
          notes,
        },
        null,
        2,
      ),
    );
    // Rendered height of the email at desktop and phone widths, for before/after comparison.
    const measure = await chromium.launch();
    try {
      for (const width of [720, 375]) {
        const page = await measure.newPage({ viewport: { width, height: 800 } });
        await page.goto(new URL("email-browser.html", dir).href);
        await page.waitForLoadState("load");
        const height = await page.evaluate(() => document.documentElement.scrollHeight);
        console.log(`PREVIEW height @${width}px: ${height}px`);
        await page.close();
      }
    } finally {
      await measure.close();
    }
    const words = text.split(/\s+/).filter(Boolean).length;
    console.log(
      `PREVIEW subject: ${subject} | html ${Buffer.byteLength(html)} B | text ${words} words | images ${images.length}, ${imageBytes} B`,
    );
    console.log(`Preview written (${images.length} images); nothing sent.`);
    return;
  }

  const port = Number(env("SMTP_PORT", false) || 465);
  const transport = USE_SMTP
    ? nodemailer.createTransport({
        host: SMTP_HOST,
        port,
        secure: port === 465,
        auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
        connectionTimeout: 30_000,
        greetingTimeout: 30_000,
        socketTimeout: 90_000,
      })
    : null;
  // Hard cut-off: a slow page build or a late GitHub schedule must not send after 20:00.
  if (!FORCE && !TEST_TO && !PREVIEW && belgradeNow().minutes >= SEND_DEADLINE) {
    console.log("20:00 Belgrade passed before the issue was ready; not sending today.");
    return;
  }
  let sent = 0;
  for (const to of RECIPIENTS) {
    try {
      if (transport) {
        await transport.sendMail({
          from: FROM,
          to,
          subject,
          html,
          text,
          attachments: images.map(({ id, png }) => ({
            filename: `${id}.png`,
            content: png,
            cid: id,
          })),
        });
      } else {
        const response = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            authorization: `Bearer ${RESEND_API_KEY}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            from: FROM,
            to: [to],
            subject,
            html,
            text,
            attachments: images.map(({ id, png }) => ({
              filename: `${id}.png`,
              content: png.toString("base64"),
              content_id: id,
            })),
          }),
          // Not retried: a timeout after acceptance could otherwise send twice.
          signal: AbortSignal.timeout(60_000),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status} ${await response.text()}`);
      }
      sent += 1;
    } catch (error) {
      console.error(
        `Send to recipient ${sent + 1} failed: ${error instanceof Error ? error.message : error}`,
      );
    }
    await sleep(600); // stay under provider rate limits
  }
  console.log(`Sent to ${sent} of ${RECIPIENTS.length} recipients.`);
  if (sent === 0) throw new Error("No email was sent");
  if (!TEST_TO && process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `sent=true\nday=${today}\nrecipients=${sent}\n`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
