import { createHmac, timingSafeEqual } from "node:crypto";

export const SIGNATURE_HEADER = "fakepay-signature";

/** An older message is refused, so someone who copied one cannot send it again later. */
const MAX_AGE_SECONDS = 5 * 60;

function hash(secret: string, timestamp: number, body: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

/** Proves who sent a message and that nobody changed it. Looks like "t=1700000000,v1=ab12...". */
export function signMessage(secret: string, body: string, now = new Date()): string {
  const timestamp = Math.floor(now.getTime() / 1000);
  return `t=${timestamp},v1=${hash(secret, timestamp, body)}`;
}

export function isValidSignature(
  secret: string,
  body: string,
  signature: unknown,
  now = new Date(),
): boolean {
  const match = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(String(signature));
  if (!match) return false;

  const timestamp = Number(match[1]);
  if (Math.abs(now.getTime() / 1000 - timestamp) > MAX_AGE_SECONDS) return false;

  return timingSafeEqual(Buffer.from(match[2]), Buffer.from(hash(secret, timestamp, body)));
}
