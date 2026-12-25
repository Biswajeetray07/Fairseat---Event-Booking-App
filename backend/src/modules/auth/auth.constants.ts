// Auth timing rules shared by the repository (which enforces them) and the service (which
// reports them to clients as countdowns). Kept apart from the repository so tests that mock
// the repository still get the real values.

const MINUTE_MS = 60 * 1000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

/** SEC-01: minimum time between two emails with a code to the same address. */
export const OTP_RESEND_COOLDOWN_MS = MINUTE_MS;

/** After this many emails with a code within an hour, we slow down. */
export const FAST_CODE_EMAILS_PER_HOUR = 5;
const SLOW_RESEND_COOLDOWN_MS = 8 * MINUTE_MS;

/**
 * How long to wait after an email with a code before the next one. This stops strangers from
 * filling someone's inbox. It is always shorter than a code lasts, so for a password reset it
 * cannot lock the owner out: whenever we do not send a new code, the last one still works.
 */
export function codeEmailCooldownMs(sentWithinTheHour: number): number {
  return sentWithinTheHour < FAST_CODE_EMAILS_PER_HOUR
    ? OTP_RESEND_COOLDOWN_MS
    : SLOW_RESEND_COOLDOWN_MS;
}

/** How long an emailed sign-up code is valid. */
export const REGISTRATION_CODE_TTL_MS = 10 * MINUTE_MS;

export const PASSWORD_RESET_CODE_TTL_MS = 10 * MINUTE_MS;

/**
 * Every browser that asks for a reset code gets 5 guesses. This is the limit for all browsers
 * together, for one account. There are a million codes.
 */
export const PASSWORD_RESET_GUESSES_PER_DAY = 100;

/** Reset codes stay in the database for as long as we count guesses. */
export const PASSWORD_RESET_KEPT_MS = DAY_MS;

/**
 * For this long after a sign in was renewed, the old token gets the same answer again. Several tabs
 * can ask at once, and an answer can get lost when someone reloads the page.
 */
export const RENEWAL_GRACE_MS = MINUTE_MS;

/** Longer browser names are cut off. The part that we show comes first. */
export const MAX_USER_AGENT_LENGTH = 300;

/** How long a sign-up can be finished (with "resend code") before registering again. */
export const REGISTRATION_TTL_MS = DAY_MS;
