import { createHmac } from "node:crypto";
import { env } from "../../config/env.js";

// For when a QR code cannot be scanned, for example because the screen is broken. The guest reads
// these 16 characters out, and the organizer types them. The first half finds the ticket, and
// the second half is a short signature. It is long enough here, because only the organizer can
// try codes, and only a limited number of times a minute.

/** Leaves out I, L, O and U, which are easy to confuse with other characters. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const ID_LENGTH = 8;
const SIGNATURE_LENGTH = 8;
const FORMAT = new RegExp(`^([0-9A-F]{${ID_LENGTH}})[${ALPHABET}]{${SIGNATURE_LENGTH}}$`);

/** Changes together with the QR code. */
export function createManualCode({ id, qrVersion }: { id: string; qrVersion: number }): string {
  const hash = createHmac("sha256", env.TICKET_SECRET).update(`manual.${id}.${qrVersion}`).digest();
  // 32 characters fit into a byte 8 times, so each one is equally likely
  const signature = Array.from(hash.subarray(0, SIGNATURE_LENGTH), (byte) => ALPHABET[byte % 32]);
  return id.slice(0, ID_LENGTH).toUpperCase() + signature.join("");
}

export interface ManualCode {
  /** Without spaces, and with the usual mix-ups corrected. */
  code: string;
  /** The start of the ticket's ID. */
  idPrefix: string;
}

/** Null if it does not look like one of our codes. */
export function readManualCode(text: string): ManualCode | null {
  const code = text.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  const match = FORMAT.exec(code);
  return match && { code, idPrefix: match[1].toLowerCase() };
}

/** The version of the ticket that a code was made for, or null if it is not a code for it. */
export function findManualCodeVersion(
  { id, qrVersion }: { id: string; qrVersion: number },
  code: string,
): number | null {
  for (let version = qrVersion; version >= 1; version -= 1) {
    if (createManualCode({ id, qrVersion: version }) === code) return version;
  }
  return null;
}
