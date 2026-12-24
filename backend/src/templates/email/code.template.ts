import { escapeHtml } from "../../lib/html.js";

interface CodeEmail {
  name: string;
  /** What the code is for. */
  intro: string;
  otp: string;
  /** What to do if the person did not ask for this email. */
  ignoreNote: string;
}

const EXPIRY_NOTE = "This code expires in 10 minutes.";

/** The layout shared by every email that contains a 6-digit code. */
export function codeEmailBody({ name, intro, otp, ignoreNote }: CodeEmail) {
  const text = [`Hi ${name},`, intro, otp, EXPIRY_NOTE, ignoreNote, "FairSeat"].join("\n\n");

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;font-family:Arial,sans-serif;font-size:16px;color:#1f2933">
    <p>Hi ${escapeHtml(name)},</p>
    <p>${escapeHtml(intro)}</p>
    <p style="font-size:32px;font-weight:bold;letter-spacing:6px">${escapeHtml(otp)}</p>
    <p>${EXPIRY_NOTE}</p>
    <p style="color:#52606d">${escapeHtml(ignoreNote)}</p>
    <p>FairSeat</p>
  </body>
</html>`;

  return { text, html };
}
