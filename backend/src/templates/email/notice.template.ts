import { escapeHtml } from "../../lib/html.js";

export interface NoticeEmail {
  name: string;
  /** What happened. */
  intro: string;
  /** The most important fact, in large letters. */
  highlight: string;
  /** What it means for the person. */
  details: string;
  link: { url: string; label: string };
  note?: string;
}

/** The layout shared by every email about something that happened. */
export function noticeEmailBody({ name, intro, highlight, details, link, note }: NoticeEmail) {
  const text = [`Hi ${name},`, intro, highlight, details, link.url, note, "FairSeat"]
    .filter((part) => part !== undefined)
    .join("\n\n");

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;font-family:Arial,sans-serif;font-size:16px;color:#1f2933">
    <p>Hi ${escapeHtml(name)},</p>
    <p>${escapeHtml(intro)}</p>
    <p style="font-size:20px;font-weight:bold">${escapeHtml(highlight)}</p>
    <p>${escapeHtml(details)}</p>
    <p><a href="${escapeHtml(link.url)}">${escapeHtml(link.label)}</a></p>
    ${note === undefined ? "" : `<p style="color:#52606d">${escapeHtml(note)}</p>`}
    <p>FairSeat</p>
  </body>
</html>`;

  return { text, html };
}
