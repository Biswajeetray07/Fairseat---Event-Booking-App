import type { SMTPTransportOptions } from "nodemailer";
import { env } from "../env.js";

const TIMEOUT_MS = 10_000;

export const mailFrom = env.MAIL_FROM;

export const mailTransportOptions: SMTPTransportOptions = {
  host: env.MAIL_HOST,
  port: env.MAIL_PORT,
  secure: env.MAIL_SECURE,
  // Mailpit needs no login, so credentials are only sent when they are set, and never
  // without encryption
  ...(env.MAIL_USER && {
    auth: { user: env.MAIL_USER, pass: env.MAIL_PASS },
    requireTLS: !env.MAIL_SECURE,
  }),
  connectionTimeout: TIMEOUT_MS,
  greetingTimeout: TIMEOUT_MS,
  socketTimeout: TIMEOUT_MS,
};
