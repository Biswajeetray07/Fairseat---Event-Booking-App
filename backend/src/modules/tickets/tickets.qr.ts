import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../../config/env.js";

/**
 * The text inside a ticket's QR code: "<ticket ID>.<version>.<signature>".
 *
 * Nobody can make one up without our secret. It is calculated and not stored, so it can always
 * be shown again. Raising a ticket's version makes its old QR code worthless.
 */
export function createQrCode({ id, qrVersion }: { id: string; qrVersion: number }): string {
  const content = `${id}.${qrVersion}`;
  const signature = createHmac("sha256", env.TICKET_SECRET).update(content).digest("base64url");
  return `${content}.${signature}`;
}

const FORMAT = /^([0-9a-f-]{36})\.([1-9]\d{0,8})\.[\w-]{43}$/;

/** Null if we never made this code. The ticket may have a newer version by now. */
export function readQrCode(code: string): { id: string; qrVersion: number } | null {
  const match = FORMAT.exec(code);
  if (!match) return null;

  const ticket = { id: match[1], qrVersion: Number(match[2]) };
  // Takes the same time for every wrong code, so nobody can find a signature step by step
  return timingSafeEqual(Buffer.from(createQrCode(ticket)), Buffer.from(code)) ? ticket : null;
}
