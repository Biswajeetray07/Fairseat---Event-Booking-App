import type { Request, Response } from "express";
import {
  rateLimit,
  clientIp,
  signedInUser,
  validatedEmail,
  validatedBodyField,
} from "../../middleware/rate-limit.middleware.js";
import { hashToken, verifyRefreshToken } from "../../lib/jwt.js";

/**
 * SEC-01: rate limits for the auth routes.
 *
 * Two layers per public route:
 * - per client address, placed BEFORE validation, so malformed floods are counted too;
 * - per client address + email (or + the browser's token for the routes that check a code),
 *   placed AFTER validation. Keying on the pair, never on the email or token alone, means an
 *   attacker cannot lock a real user out by burning that budget from elsewhere.
 * A whole campus can share one address, and everyone signs in right before a sale. So the limits
 * per address are high, and the ones per address + email do the real work.
 * Every request counts, successful or not. Limits are identical for registered and unknown
 * emails, so a 429 says nothing about whether an account exists.
 * All API servers share the counts through Redis (rate-limit.service.ts).
 */

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

function byIp(req: Request): string {
  return clientIp(req);
}

function byIpAndEmail(req: Request, res: Response): string | null {
  const email = validatedEmail(res);
  return email === null ? null : `${clientIp(req)}|${email}`;
}

/** The browser's token is a secret, so only its hash is counted. */
function byIpAndToken(field: "registrationToken" | "resetToken") {
  return (req: Request, res: Response): string | null => {
    const token = validatedBodyField(res, field);
    return token === null ? null : `${clientIp(req)}|${hashToken(token)}`;
  };
}

/** A made-up token is refused without asking the database, so only real ones count. */
function byRefreshToken(req: Request): string | null {
  try {
    return `user|${verifyRefreshToken(req.cookies?.refreshToken).userId}`;
  } catch {
    return null;
  }
}

// login, verify, reset-password: guessing endpoints (passwords and codes)
export const loginIpLimit = rateLimit({
  name: "login:ip",
  windowMs: 15 * MINUTE_MS,
  max: 300,
  key: byIp,
});
export const loginEmailLimit = rateLimit({
  name: "login:ip+email",
  windowMs: 15 * MINUTE_MS,
  max: 10,
  key: byIpAndEmail,
});

export const verifyIpLimit = rateLimit({
  name: "verify:ip",
  windowMs: 15 * MINUTE_MS,
  max: 300,
  key: byIp,
});
export const verifyTokenLimit = rateLimit({
  name: "verify:ip+token",
  windowMs: 15 * MINUTE_MS,
  max: 10,
  key: byIpAndToken("registrationToken"),
});

export const resetPasswordIpLimit = rateLimit({
  name: "reset-password:ip",
  windowMs: 15 * MINUTE_MS,
  max: 50,
  key: byIp,
});
export const resetPasswordTokenLimit = rateLimit({
  name: "reset-password:ip+token",
  windowMs: 15 * MINUTE_MS,
  max: 10,
  key: byIpAndToken("resetToken"),
});

// register, resend-verification, forgot-password: send email (the wait between two emails to the
// same address also applies, see codeEmailCooldownMs)
export const registerIpLimit = rateLimit({
  name: "register:ip",
  windowMs: HOUR_MS,
  max: 200,
  key: byIp,
});
export const registerEmailLimit = rateLimit({
  name: "register:ip+email",
  windowMs: HOUR_MS,
  max: 5,
  key: byIpAndEmail,
});

export const resendVerificationIpLimit = rateLimit({
  name: "resend-verification:ip",
  windowMs: HOUR_MS,
  max: 200,
  key: byIp,
});
export const resendVerificationTokenLimit = rateLimit({
  name: "resend-verification:ip+token",
  windowMs: HOUR_MS,
  max: 5,
  key: byIpAndToken("registrationToken"),
});

export const forgotPasswordIpLimit = rateLimit({
  name: "forgot-password:ip",
  windowMs: HOUR_MS,
  max: 60,
  key: byIp,
});
export const forgotPasswordEmailLimit = rateLimit({
  name: "forgot-password:ip+email",
  windowMs: HOUR_MS,
  max: 5,
  key: byIpAndEmail,
});

// refresh: every page that is opened renews the sign-in, and every renewal writes a row
export const refreshUserLimit = rateLimit({
  name: "refresh:user",
  windowMs: MINUTE_MS,
  max: 60,
  key: byRefreshToken,
});

// change-password: authenticated, so keyed on the user (after authenticate)
export const changePasswordUserLimit = rateLimit({
  name: "change-password:user",
  windowMs: 15 * MINUTE_MS,
  max: 10,
  key: signedInUser,
});
