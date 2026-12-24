import { createHmac } from "node:crypto";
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
