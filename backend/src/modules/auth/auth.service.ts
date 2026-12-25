import { randomBytes } from "node:crypto";
import type { Session } from "../../generated/prisma/client.js";
import { authRepository, type OtpUnavailableReason } from "./auth.repository.js";
import { REGISTRATION_CODE_TTL_MS, RENEWAL_GRACE_MS } from "./auth.constants.js";
import { emailService } from "../../service/email/email.service.js";
import {
  ConflictError,
  BadRequestError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
  TooManyRequestsError,
} from "../../errors/app.error.js";
import {
  hashPassword,
  comparePassword,
  comparePasswordForMissingUser,
} from "../../lib/password.js";
import { generateOTP, hashOTP, otpMatches } from "../../lib/otp.js";
import {
  signAccessToken,
  signRefreshToken,
  signNextRefreshToken,
  refreshTokenExpiry,
  verifyRefreshToken,
  hashToken,
  getTokenExpiresAt,
} from "../../lib/jwt.js";
import type {
  RegisterInput,
  ResendVerificationInput,
  VerifyEmailInput,
  LoginInput,
  ForgotPasswordInput,
  ResetPasswordInput,
  ChangePasswordInput,
} from "./auth.validator.js";
import {
  toRegisterResponseDTO,
  toResendVerificationResponseDTO,
  toAuthMessageDTO,
  toForgotPasswordResponseDTO,
  toLoginResult,
  toRefreshSessionResult,
  type RegisterResponseDTO,
  type ResendVerificationResponseDTO,
  type AuthMessageDTO,
  type ForgotPasswordResponseDTO,
  type LoginResult,
  type RefreshSessionResult,
} from "./auth.dto.js";
import { logger } from "../../lib/logger.js";
import { waitTime } from "../../lib/wait-time.js";

/** Used in emails when the person gave no name: "Hi there,". */
const FALLBACK_NAME = "there";

type EmailOperation = "VERIFICATION_OTP" | "PASSWORD_RESET_OTP";

/** Who an email was for, in logs: an account, or a sign-up that has no account yet. */
type EmailLogSubject = { userId: string } | { registrationId: string };

type SessionMeta = { userAgent?: string | null; ipAddress?: string | null };

/**
 * Starts a post-commit email send WITHOUT awaiting it (best effort): the committed
 * operation's response never waits for, or fails because of, SMTP. Also keeps response
 * timing independent of whether an email was sent (anti-enumeration).
 * Only delivery errors are caught here; callers must invoke this after their DB work.
 * Logs safe fields only: never the recipient, OTP, message body, or SMTP response text.
 */
function sendEmailInBackground(
  operation: EmailOperation,
  subject: EmailLogSubject,
  send: () => Promise<void>,
): void {
  const logFailure = (err: unknown) => {
    const e = (err ?? {}) as {
      name?: unknown;
      code?: unknown;
      responseCode?: unknown;
      command?: unknown;
    };
    logger.error(
      {
        operation,
        ...subject,
        error: { name: e.name, code: e.code, responseCode: e.responseCode, command: e.command },
      },
      "Email delivery failed after a committed operation",
    );
  };

  try {
    Promise.resolve(send()).catch(logFailure);
  } catch (err) {
    logFailure(err);
  }
}

/**
 * A refresh token that can never work again, so the controller also clears the cookie. Never throw
 * this for something temporary, because the web app then shows the person as signed out.
 */
export class RefreshSessionError extends UnauthorizedError {}

/** How often a renewal starts again when another request changed the session in between. */
const MAX_RENEWAL_TRIES = 3;

const OTP_UNAVAILABLE_MESSAGES: Record<OtpUnavailableReason, string> = {
  NOT_FOUND: "Invalid or expired verification code",
  CONSUMED: "Verification code has already been used or is invalid.",
  EXHAUSTED:
    "Too many failed attempts. Please wait a few minutes, then request a new verification code.",
  EXPIRED: "Verification code has expired. Please request a new one.",
};

/** 404 for a registration token with no live sign-up behind it (unknown, expired, or finished). */
export const SIGN_UP_EXPIRED_MESSAGE =
  "This sign-up has expired or was already completed. Try to sign in. If that does not work, please register again.";

/**
 * The same for every reason, including an email without an account. Otherwise the answer would tell
 * a stranger who has an account here.
 */
export const RESET_CODE_REFUSED_MESSAGE =
  "This code is not correct or does not work any more. Use the code from our newest email, or ask for a new one.";

export const ACCOUNT_EXISTS_MESSAGE = "An account with this email already exists";

/** 403 on login for an account created before sign-ups required a verified email. */
export const UNVERIFIED_LOGIN_MESSAGE =
  "Please finish signing up: register again with this email to get a new verification code.";

/** Whole seconds until `at` (never negative), for client countdowns. */
function secondsUntil(at: Date): number {
  return Math.max(0, Math.ceil((at.getTime() - Date.now()) / 1000));
}

/** The secret that a browser keeps while its owner waits for an email with a code. */
function generateBrowserToken(): string {
  return randomBytes(32).toString("base64url");
}

const isWithinGrace = (date: Date) => Date.now() - date.getTime() <= RENEWAL_GRACE_MS;

export class AuthService {
  /**
   * Registration: starts a PENDING sign-up. No account exists until the emailed code is
   * verified, so an abandoned or refreshed sign-up never blocks the email address.
   * - A verified account already uses the email: 409.
   * - A code went to this email a moment ago (any sign-up for it): 429 + Retry-After.
   * - Otherwise stores the sign-up under the hash of a new random registration token, emails
   *   the code, and returns the token (201). The token, not the email, identifies the sign-up
   *   in /verify and /resend-verification, so nobody else can finish or hijack it.
   */
  async register(input: RegisterInput): Promise<RegisterResponseDTO> {
    // Cheap early exit before the bcrypt work; the repository re-checks under the email lock.
    const existingUser = await authRepository.findUserByEmail(input.email);
    if (existingUser?.isEmailVerified) {
      throw new ConflictError(ACCOUNT_EXISTS_MESSAGE);
    }

    const passwordHash = await hashPassword(input.password);
    const registrationToken = generateBrowserToken();
    const otp = generateOTP();

    const result = await authRepository.createPendingRegistration({
      email: input.email,
      passwordHash,
      name: input.name,
      role: input.role,
      tokenHash: hashToken(registrationToken),
      otpHash: hashOTP(otp, "email-verification"),
    });

    if (result.status === "ACCOUNT_EXISTS") {
      throw new ConflictError(ACCOUNT_EXISTS_MESSAGE);
    }
    if (result.status === "COOLDOWN") {
      throw new TooManyRequestsError(
        result.retryAfterMs / 1000,
        `We already sent a code to this email. Please try again in ${waitTime(result.retryAfterMs)}.`,
      );
    }

    const { registration, resendAfterMs } = result;

    // Send strictly AFTER the commit (Rule #15); best effort, not awaited. If it is not
    // delivered, the user asks for a new code with the token.
    sendEmailInBackground("VERIFICATION_OTP", { registrationId: registration.id }, () =>
      emailService.sendVerificationOTP(registration.email, otp),
    );

    return toRegisterResponseDTO({
      registrationToken,
      email: registration.email,
      codeExpiresInSeconds: REGISTRATION_CODE_TTL_MS / 1000,
      resendAvailableInSeconds: resendAfterMs / 1000,
    });
  }

  /**
   * Resend code: emails a new code for the sign-up behind the registration token.
   * - No live sign-up (unknown, expired, finished): 404, the client goes back to register.
   * - Attempts used up on the still-active code: 429 until it expires.
   * - A code went to this email a moment ago: 429 + Retry-After.
   * Resending keeps the attempt count while the old code is still active (no fresh guesses).
   */
  async resendVerification(input: ResendVerificationInput): Promise<ResendVerificationResponseDTO> {
    const otp = generateOTP();
    const result = await authRepository.rotatePendingRegistrationCode(
      hashToken(input.registrationToken),
      hashOTP(otp, "email-verification"),
    );

    switch (result.status) {
      case "NOT_FOUND":
        throw new NotFoundError(SIGN_UP_EXPIRED_MESSAGE);
      case "LOCKED":
        throw new TooManyRequestsError(
          result.retryAfterMs / 1000,
          "Too many failed attempts. You can request a new code when the current one expires.",
        );
      case "COOLDOWN":
        throw new TooManyRequestsError(
          result.retryAfterMs / 1000,
          `We already sent a code to this email. Please try again in ${waitTime(result.retryAfterMs)}.`,
        );
    }

    const { registration, codeExpiresAt, resendAfterMs } = result;

    // Post-commit, best effort (Rule #15)
    sendEmailInBackground("VERIFICATION_OTP", { registrationId: registration.id }, () =>
      emailService.sendVerificationOTP(registration.email, otp),
    );

    return toResendVerificationResponseDTO({
      codeExpiresInSeconds: secondsUntil(codeExpiresAt),
      resendAvailableInSeconds: resendAfterMs / 1000,
    });
  }

  /**
   * Verify code: checks the code for the sign-up behind the registration token, creates the
   * verified account, and signs the user in (same result as login).
   * - No live sign-up: 404.
   * - Code expired, attempts used up, or wrong: 400 (each attempt counts, 5 per code).
   * - A verified account for the email appeared meanwhile (another sign-up won): 409.
   */
  async verifyEmail(input: VerifyEmailInput, meta?: SessionMeta): Promise<LoginResult> {
    const registration = await authRepository.findPendingRegistrationByTokenHash(
      hashToken(input.registrationToken),
    );
    if (!registration || registration.expiresAt <= new Date()) {
      throw new NotFoundError(SIGN_UP_EXPIRED_MESSAGE);
    }

    // Atomically reserve one attempt BEFORE checking the code, so concurrent submissions
    // can never exceed maxAttempts in total.
    const claim = await authRepository.claimPendingRegistrationAttempt(registration.id);
    if (claim.status === "NOT_FOUND") {
      throw new NotFoundError(SIGN_UP_EXPIRED_MESSAGE);
    }
    if (claim.status !== "CLAIMED") {
      throw new BadRequestError(OTP_UNAVAILABLE_MESSAGES[claim.status]);
    }

    // The reserved attempt stays counted when the code does not match.
    // SEC-10: keyed HMAC, constant-time comparison.
    if (!otpMatches(input.otp, registration.otpHash, "email-verification")) {
      throw new BadRequestError("Invalid verification code");
    }

    // Consumes the sign-up only if it still holds the code just matched (a concurrent resend
    // or completion makes this fail) and creates the account, in one transaction.
    const completed = await authRepository.completePendingRegistration(
      registration.id,
      registration.otpHash,
    );

    if (completed.status === "CODE_UNAVAILABLE") {
      throw new BadRequestError(OTP_UNAVAILABLE_MESSAGES.CONSUMED);
    }
    if (completed.status === "ACCOUNT_EXISTS") {
      throw new ConflictError(`${ACCOUNT_EXISTS_MESSAGE}. Please log in.`);
    }

    return this.startSession({ ...completed.user, passwordHash: registration.passwordHash }, meta);
  }

  /**
   * User Login Workflow
   */
  async login(input: LoginInput, meta?: SessionMeta): Promise<LoginResult> {
    const user = await authRepository.findUserByEmail(input.email);
    if (!user) {
      // SEC-06: do the same bcrypt work as a wrong password so timing does not reveal
      // whether the account exists; the response is the same generic 401.
      await comparePasswordForMissingUser(input.password);
      throw new UnauthorizedError("Invalid email or password");
    }

    const isPasswordValid = await comparePassword(input.password, user.passwordHash);
    if (!isPasswordValid) {
      throw new UnauthorizedError("Invalid email or password");
    }

    if (!user.isEmailVerified) {
      // Only accounts created before sign-ups required verification can be here; registering
      // again with this email and verifying upgrades this same account.
      throw new ForbiddenError(UNVERIFIED_LOGIN_MESSAGE);
    }

    return this.startSession(user, meta);
  }

  /**
   * Creates a session for a verified user: access token, refresh token, and the persisted
   * Session row (login and verify).
   */
  private async startSession(
    user: {
      id: string;
      email: string;
      name: string | null;
      tokenVersion: number;
      /** The one that was just checked. */
      passwordHash: string;
    },
    meta?: SessionMeta,
  ): Promise<LoginResult> {
    const accessToken = signAccessToken({ userId: user.id, tv: user.tokenVersion });
    const refreshToken = signRefreshToken({ userId: user.id });
    const tokenHash = hashToken(refreshToken);

    // Session lifetime is the refresh JWT's own exp (configured JWT_REFRESH_EXPIRES_IN)
    const expiresAt = getTokenExpiresAt(refreshToken);

    const session = await authRepository.createSession(
      {
        userId: user.id,
        tokenHash,
        userAgent: meta?.userAgent,
        ipAddress: meta?.ipAddress,
        expiresAt,
      },
      user.passwordHash,
    );
    if (!session) {
      throw new UnauthorizedError("Your password was just changed. Please sign in again.");
    }

    return toLoginResult(accessToken, refreshToken, user, expiresAt);
  }

  /**
   * Renews a sign-in: a new access token, and a new refresh token in place of the old one.
   *
   * All the refresh tokens of a device form one chain, because the next token is calculated from
   * the one before it. That makes it safe to ask twice:
   * - Several tabs ask at the same moment, or someone reloads the page before the answer is there:
   *   all of them get the same new token.
   * - The answer got lost, and the device comes back much later with its old token: nobody has used
   *   the new one, so the device gets the one after that.
   * - Someone used the new token, and the old one shows up as well: two people have this sign-in,
   *   so one of them stole it. Every device is signed out.
   */
  async refreshSession(refreshToken: string, meta?: SessionMeta): Promise<RefreshSessionResult> {
    try {
      verifyRefreshToken(refreshToken);
    } catch {
      throw new RefreshSessionError("Invalid or expired refresh token");
    }

    for (let attempt = 1; attempt <= MAX_RENEWAL_TRIES; attempt += 1) {
      const result = await this.tryToRenew(refreshToken, meta);
      if (result) return result;
    }
    throw new ServiceUnavailableError();
  }

  /** Returns null if another request changed the session in between, so it has to start again. */
  private async tryToRenew(
    refreshToken: string,
    meta: SessionMeta | undefined,
  ): Promise<RefreshSessionResult | null> {
    const session = await authRepository.findSessionByTokenHash(hashToken(refreshToken));
    // Signed out, on this device or from another one
    if (!session) throw new RefreshSessionError("Invalid refresh token");

    const { user } = session;
    if (!user?.isEmailVerified) throw new RefreshSessionError("User not found or unverified");

    const newest = await this.findNewest(refreshToken, session);
    if (new Date() >= newest.session.expiresAt) {
      throw new RefreshSessionError("Session has expired. Please log in again.");
    }

    const isOlderToken = newest.session.id !== session.id;
    const accessToken = signAccessToken({ userId: user.id, tv: user.tokenVersion });
    if (isOlderToken && isWithinGrace(newest.session.createdAt)) {
      return toRefreshSessionResult(accessToken, newest.token, newest.session.expiresAt, user.id);
    }

    const createdAt = new Date();
    const expiresAt = refreshTokenExpiry(createdAt);
    const nextToken = signNextRefreshToken(newest.token, { userId: user.id, createdAt, expiresAt });
    const renewed = await authRepository.rotateSession(
      newest.session.id,
      {
        userId: user.id,
        tokenHash: hashToken(nextToken),
        userAgent: meta?.userAgent,
        ipAddress: meta?.ipAddress,
        createdAt,
        expiresAt,
      },
      { wasLost: isOlderToken },
    );
    return renewed && toRefreshSessionResult(accessToken, nextToken, expiresAt, user.id);
  }

  /** Follows the chain from the token that was sent to the one that is valid right now. */
  private async findNewest(token: string, session: Session) {
    // The answer with this token got lost, so the device cannot have it
    if (session.lostAt !== null) return this.stopThief(session.userId);

    const mayBeLate = session.revokedAt !== null && isWithinGrace(session.revokedAt);
    let newest = { token, session };
    while (newest.session.revokedAt !== null) {
      const next = await authRepository.findNextSession(newest.session.id);
      if (!next) throw new RefreshSessionError("Invalid refresh token");

      const wasUsed = next.revokedAt !== null && next.lostAt === null;
      if (wasUsed && !mayBeLate) return this.stopThief(session.userId);

      newest = { token: signNextRefreshToken(newest.token, next), session: next };
    }
    return newest;
  }

  private async stopThief(userId: string): Promise<never> {
    await authRepository.revokeAllUserSessions(userId);
    throw new RefreshSessionError(
      "Security alert: Refresh token reuse detected. All sessions have been terminated. Please log in again.",
    );
  }

  /** Signs out this device. Doing it again, or without a token, is fine. */
  async logout(refreshToken?: string): Promise<AuthMessageDTO> {
    if (refreshToken) await authRepository.endDeviceSessions(hashToken(refreshToken));
    return toAuthMessageDTO("Logged out successfully");
  }

  /**
   * Emails a reset code and returns a token for the browser that asked. The code only works
   * together with a token from here, so a stranger's wrong guesses do not count against the owner.
   * An email without an account gets the same answer, with a token that leads nowhere.
   */
  async forgotPassword(input: ForgotPasswordInput): Promise<ForgotPasswordResponseDTO> {
    const resetToken = generateBrowserToken();
    const response = toForgotPasswordResponseDTO(resetToken);

    const user = await authRepository.findUserByEmail(input.email);
    if (!user) return response;

    const otp = generateOTP();
    const { isNewCode } = await authRepository.createPasswordReset(user.id, {
      tokenHash: hashToken(resetToken),
      otpHash: hashOTP(otp, "password-reset"),
    });

    // After the commit (Rule #15) and not awaited, so it takes the same time for every email
    if (isNewCode) {
      sendEmailInBackground("PASSWORD_RESET_OTP", { userId: user.id }, () =>
        emailService.sendPasswordResetOTP(user.email, user.name || FALLBACK_NAME, otp),
      );
    }
    return response;
  }

  /** Sets a new password with the emailed code. Every device is signed out. */
  async resetPassword(input: ResetPasswordInput): Promise<AuthMessageDTO> {
    const reset = await authRepository.findPasswordResetByTokenHash(hashToken(input.resetToken));

    // The guess counts BEFORE the code is checked, so guesses at the same moment cannot slip through
    if (
      !reset ||
      !(await authRepository.claimPasswordResetAttempt(reset)) ||
      !otpMatches(input.otp, reset.otpHash, "password-reset")
    ) {
      throw new BadRequestError(RESET_CODE_REFUSED_MESSAGE);
    }

    const newPasswordHash = await hashPassword(input.newPassword);
    if (!(await authRepository.completePasswordReset(reset, newPasswordHash))) {
      throw new BadRequestError(RESET_CODE_REFUSED_MESSAGE);
    }
    return toAuthMessageDTO("Password reset successfully. Please log in again.");
  }

  /**
   * Change Password Workflow
   * 1. Fetches current password hash.
   * 2. Verifies current password with comparePassword().
   * 3. Ensures new password differs from current password.
   * 4. Hashes new password with hashPassword().
   * 5. Atomically updates passwordHash and revokes all active sessions.
   * 6. Returns success message.
   */
  async changePassword(userId: string, input: ChangePasswordInput): Promise<AuthMessageDTO> {
    // 1. Retrieve user's current passwordHash
    const user = await authRepository.findUserPasswordHashById(userId);
    if (!user) {
      throw new NotFoundError("User not found");
    }

    // 2. Verify current password
    const isCurrentValid = await comparePassword(input.currentPassword, user.passwordHash);
    if (!isCurrentValid) {
      throw new BadRequestError("Current password is incorrect");
    }

    // 3. Ensure new password differs from current
    if (input.currentPassword === input.newPassword) {
      throw new BadRequestError("New password must be different from current password");
    }

    // 4. Hash new password
    const newPasswordHash = await hashPassword(input.newPassword);

    // 5. Atomically update password, revoke all sessions, invalidate access tokens
    await authRepository.updatePasswordAndRevokeSessions(userId, newPasswordHash);

    return toAuthMessageDTO(
      "Password changed successfully. Please log in again with your new password.",
    );
  }
}

export const authService = new AuthService();
