import type SMTPTransport from "nodemailer/lib/smtp-transport/index.js";
import { env } from "../env.js";

const TIMEOUT_MS = 10_000;

export const mailFrom = env.MAIL_FROM;

export const mailTransportOptions: SMTPTransport.Options = {
  host: env.MAIL_HOST,
  port: env.MAIL_PORT,
  secure: env.MAIL_SECURE,
  // Mailpit needs no login, so credentials are only sent when they are set
  ...(env.MAIL_USER && { auth: { user: env.MAIL_USER, pass: env.MAIL_PASS } }),
  connectionTimeout: TIMEOUT_MS,
  greetingTimeout: TIMEOUT_MS,
  socketTimeout: TIMEOUT_MS,
};
