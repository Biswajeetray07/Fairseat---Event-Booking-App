import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { env } from "../config/env.js";

export type OtpPurpose = "email-verification" | "password-reset";

export function generateOTP(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

/**
 * A 6-digit code is easy to guess from a plain hash, so the hash needs a secret key.
 * Including the purpose stops a sign-up code from working as a password reset code.
 */
export function hashOTP(otp: string, purpose: OtpPurpose): string {
  return createHmac("sha256", env.OTP_SECRET).update(`${purpose}:${otp}`).digest("hex");
}

export function otpMatches(otp: string, storedHash: string, purpose: OtpPurpose): boolean {
  const expected = Buffer.from(storedHash);
  const actual = Buffer.from(hashOTP(otp, purpose));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
