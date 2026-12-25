import { prisma } from "../../lib/prisma.js";
import { Prisma, type Role, type Session } from "../../generated/prisma/client.js";
import { emailsRepository } from "../emails/emails.repository.js";
import {
  codeEmailCooldownMs,
  DAY_MS,
  HOUR_MS,
  PASSWORD_RESET_CODE_TTL_MS,
  PASSWORD_RESET_GUESSES_PER_DAY,
  REGISTRATION_CODE_TTL_MS,
  REGISTRATION_TTL_MS,
} from "./auth.constants.js";

export type OtpUnavailableReason = "NOT_FOUND" | "CONSUMED" | "EXHAUSTED" | "EXPIRED";

/**
 * Outcome of atomically reserving one OTP attempt.
 * CLAIMED means this submission holds one of the record's remaining attempts.
 */
export type OtpAttemptClaimResult = { status: "CLAIMED" } | { status: OtpUnavailableReason };

interface NewSession {
  userId: string;
  tokenHash: string;
  userAgent?: string | null;
  ipAddress?: string | null;
  expiresAt: Date;
}

/**
 * Deletes the sessions instead of marking them as revoked. A revoked session means that its token
 * was swapped for a newer one, so whoever still uses it may have stolen it. A device that comes
 * back after a password change is no thief, and must not set off that alarm: it would end the
 * sign-ins made since then. Change the user's row before calling this, see rotateSession.
 */
async function endAllSessions(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  await tx.session.deleteMany({ where: { userId } });
}

/** Also ends every sign-in, makes open reset codes useless, and tells the owner by email. */
async function setPassword(
  tx: Prisma.TransactionClient,
  userId: string,
  passwordHash: string,
): Promise<void> {
  const { tokenVersion } = await tx.user.update({
    where: { id: userId },
    data: { passwordHash, tokenVersion: { increment: 1 } },
    select: { tokenVersion: true },
  });
  await endAllSessions(tx, userId);
  await tx.passwordReset.updateMany({
    where: { userId, consumedAt: null },
    data: { consumedAt: new Date() },
  });
  await emailsRepository.enqueue(tx, "PASSWORD_CHANGED", `${userId}:${tokenVersion}`);
}

// ─── Pending registrations ───────────────────────────────────────────────────

/** The account owner and sign-up data the service needs after a pending-registration write. */
export interface PendingRegistrationContact {
  id: string;
  email: string;
  name: string | null;
}

export type CreatePendingRegistrationResult =
  | {
      status: "CREATED";
      registration: PendingRegistrationContact;
      /** When the next email with a code may be sent. */
      resendAfterMs: number;
    }
  /** A verified account already uses this email. */
  | { status: "ACCOUNT_EXISTS" }
  /** A code went to this email a moment ago (any sign-up for it). */
  | { status: "COOLDOWN"; retryAfterMs: number };

export type RotateRegistrationCodeResult =
  /** A new code is stored (attempts kept while the old code was still active). */
  | {
      status: "ROTATED";
      registration: PendingRegistrationContact;
      codeExpiresAt: Date;
      resendAfterMs: number;
    }
  /** No live sign-up for this token (never existed, expired, or already completed). */
  | { status: "NOT_FOUND" }
  /** The active code used up its attempts; a new one only after it expires. */
  | { status: "LOCKED"; retryAfterMs: number }
  /** A code went to this email a moment ago (any sign-up for it). */
  | { status: "COOLDOWN"; retryAfterMs: number };

export type CompleteRegistrationResult =
  | {
      status: "COMPLETED";
      user: { id: string; email: string; name: string | null; tokenVersion: number };
    }
  /** The sign-up row or its code changed since it was checked (completed, rotated, expired). */
  | { status: "CODE_UNAVAILABLE" }
  /** Another sign-up for this email finished first; this one was discarded. */
  | { status: "ACCOUNT_EXISTS" };

/**
 * Serializes every registration write for one email (create, complete) inside the current
 * transaction, so the cooldown check and account creation cannot race. A transaction-scoped
 * advisory lock: released on commit or rollback. $executeRaw, because the lock function
 * returns `void`, which $queryRaw cannot read.
 */
async function lockRegistrationEmail(tx: Prisma.TransactionClient, email: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`registration:${email}`}, 0))`;
}

/**
 * SEC-01: how long this address has to wait for the next email with a code, and the wait after
 * that one. Counts every live sign-up for the address, because anyone can start another one.
 * Callers hold the lock on the email.
 */
async function signUpEmailCooldown(tx: Prisma.TransactionClient, email: string, now: Date) {
  const recent = await tx.pendingRegistration.findMany({
    where: { email, expiresAt: { gt: now }, sentAt: { gt: new Date(now.getTime() - HOUR_MS) } },
    select: { sentAt: true, emailsSent: true },
  });
  const sent = recent.reduce((total, { emailsSent }) => total + emailsSent, 0);
  const lastSentAt = Math.max(0, ...recent.map(({ sentAt }) => sentAt.getTime()));
  return {
    waitMs: Math.max(0, lastSentAt + codeEmailCooldownMs(sent) - now.getTime()),
    waitAfterNextMs: codeEmailCooldownMs(sent + 1),
  };
}

export class AuthRepository {
  /**
   * Finds a user by their unique email address.
   */
  async findUserByEmail(email: string) {
    return prisma.user.findUnique({
      where: { email },
    });
  }

  // ─── Pending registrations ─────────────────────────────────────────────────

  /**
   * Starts a sign-up: stores the email, password hash, name and the first code under the
   * browser's token hash. Serialized per email.
   * - A verified account already uses the email: ACCOUNT_EXISTS, nothing stored.
   * - A code was emailed for this email (by any live sign-up) a moment ago: COOLDOWN, nothing
   *   stored (SEC-01: stops inbox flooding).
   * - Otherwise CREATED. An account created before verification existed (unverified user
   *   row) does not block a sign-up; completing it upgrades that row.
   */
  async createPendingRegistration(data: {
    email: string;
    passwordHash: string;
    name?: string;
    role?: Role;
    tokenHash: string;
    otpHash: string;
  }): Promise<CreatePendingRegistrationResult> {
    return prisma.$transaction(
      async (tx): Promise<CreatePendingRegistrationResult> => {
        await lockRegistrationEmail(tx, data.email);
        // Taken after the lock, so a sign-up that waited sees the one before it as "just sent"
        const now = new Date();

        const verified = await tx.user.findFirst({
          where: { email: data.email, isEmailVerified: true },
          select: { id: true },
        });
        if (verified) return { status: "ACCOUNT_EXISTS" };

        const { waitMs, waitAfterNextMs } = await signUpEmailCooldown(tx, data.email, now);
        if (waitMs > 0) return { status: "COOLDOWN", retryAfterMs: waitMs };

        const registration = await tx.pendingRegistration.create({
          data: {
            email: data.email,
            passwordHash: data.passwordHash,
            name: data.name ?? null,
            role: data.role,
            tokenHash: data.tokenHash,
            otpHash: data.otpHash,
            codeExpiresAt: new Date(now.getTime() + REGISTRATION_CODE_TTL_MS),
            sentAt: now,
            expiresAt: new Date(now.getTime() + REGISTRATION_TTL_MS),
          },
          select: { id: true, email: true, name: true },
        });

        return { status: "CREATED", registration, resendAfterMs: waitAfterNextMs };
      },
      { maxWait: 10000, timeout: 15000 },
    );
  }

  /** The sign-up a browser's token belongs to, live or expired; null when there is none. */
  async findPendingRegistrationByTokenHash(tokenHash: string) {
    return prisma.pendingRegistration.findUnique({
      where: { tokenHash },
    });
  }

  /**
   * Atomically reserves one attempt on a sign-up's current code before it is checked: a
   * single conditional UPDATE (sign-up and code unexpired, attempts left), so concurrent
   * submissions can never exceed maxAttempts in total.
   * Refusals, in order: NOT_FOUND (sign-up gone or expired), EXPIRED (code expired; a resend
   * gives a new one), EXHAUSTED (attempts used up on a still-active code).
   */
  async claimPendingRegistrationAttempt(id: string): Promise<OtpAttemptClaimResult> {
    const now = new Date();

    const claimed = await prisma.pendingRegistration.updateMany({
      where: {
        id,
        expiresAt: { gt: now },
        codeExpiresAt: { gt: now },
        attempts: { lt: prisma.pendingRegistration.fields.maxAttempts },
      },
      data: { attempts: { increment: 1 } },
    });
    if (claimed.count === 1) return { status: "CLAIMED" };

    const record = await prisma.pendingRegistration.findUnique({
      where: { id },
      select: { expiresAt: true, codeExpiresAt: true, attempts: true, maxAttempts: true },
    });
    if (!record || record.expiresAt <= now) return { status: "NOT_FOUND" };
    if (record.codeExpiresAt <= now) return { status: "EXPIRED" };
    if (record.attempts >= record.maxAttempts) return { status: "EXHAUSTED" };
    // Claimable again by now: its state changed underneath us. Refuse rather than grant an
    // unaccounted attempt.
    return { status: "NOT_FOUND" };
  }

  /**
   * "Resend code" for the sign-up behind `tokenHash`, with the same rules as other codes:
   * - still-active code with its attempts used up: LOCKED until it expires;
   * - a code was emailed to this address a moment ago, by any sign-up for it: COOLDOWN;
   * - otherwise the code is replaced (ROTATED). Its attempt count is kept while the old code
   *   was still active, so resending never resets the guessing budget; an expired code is
   *   replaced with a full budget.
   * The new code never outlives the sign-up itself. Serialized per email, like starting and
   * finishing a sign-up.
   */
  async rotatePendingRegistrationCode(
    tokenHash: string,
    otpHash: string,
  ): Promise<RotateRegistrationCodeResult> {
    return prisma.$transaction(
      async (tx): Promise<RotateRegistrationCodeResult> => {
        const signUp = await tx.pendingRegistration.findUnique({
          where: { tokenHash },
          select: { email: true },
        });
        if (!signUp) return { status: "NOT_FOUND" };
        await lockRegistrationEmail(tx, signUp.email);

        // Also locks the row, because checking a code does not take the lock on the email
        const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "pending_registrations" WHERE "tokenHash" = ${tokenHash} FOR UPDATE`;
        if (locked.length === 0) return { status: "NOT_FOUND" };
        // Taken after the locks, so a resend that waited sees the one before it as "just sent"
        const now = new Date();

        const current = await tx.pendingRegistration.findUnique({
          where: { id: locked[0].id },
          select: {
            id: true,
            email: true,
            name: true,
            codeExpiresAt: true,
            attempts: true,
            maxAttempts: true,
            expiresAt: true,
          },
        });
        if (!current || current.expiresAt <= now) return { status: "NOT_FOUND" };

        const codeActive = current.codeExpiresAt > now;
        if (codeActive && current.attempts >= current.maxAttempts) {
          return {
            status: "LOCKED",
            retryAfterMs: current.codeExpiresAt.getTime() - now.getTime(),
          };
        }

        const { waitMs, waitAfterNextMs } = await signUpEmailCooldown(tx, current.email, now);
        if (waitMs > 0) return { status: "COOLDOWN", retryAfterMs: waitMs };

        const codeExpiresAt = new Date(
          Math.min(now.getTime() + REGISTRATION_CODE_TTL_MS, current.expiresAt.getTime()),
        );

        await tx.pendingRegistration.update({
          where: { id: current.id },
          data: {
            otpHash,
            codeExpiresAt,
            sentAt: now,
            emailsSent: { increment: 1 },
            ...(codeActive ? {} : { attempts: 0 }),
          },
        });

        return {
          status: "ROTATED",
          registration: { id: current.id, email: current.email, name: current.name },
          codeExpiresAt,
          resendAfterMs: waitAfterNextMs,
        };
      },
      { maxWait: 10000, timeout: 15000 },
    );
  }

  /**
   * Finishes a sign-up whose code was just checked, in one transaction serialized per email:
   * 1. Consumes the sign-up, only if it still holds the checked code and neither it nor the
   *    code has expired (a concurrent rotation or completion makes this fail).
   * 2. Creates the verified user, or upgrades a pre-existing unverified user row in place
   *    (same id; its old password-reset codes are invalidated). A verified account that
   *    appeared meanwhile wins: ACCOUNT_EXISTS.
   * 3. Deletes every other sign-up for the email.
   */
  async completePendingRegistration(
    id: string,
    otpHash: string,
  ): Promise<CompleteRegistrationResult> {
    try {
      return await prisma.$transaction(
        async (tx): Promise<CompleteRegistrationResult> => {
          const registration = await tx.pendingRegistration.findUnique({
            where: { id },
            select: { email: true, passwordHash: true, name: true, role: true },
          });
          if (!registration) return { status: "CODE_UNAVAILABLE" };

          await lockRegistrationEmail(tx, registration.email);
          const now = new Date();

          const consumed = await tx.pendingRegistration.deleteMany({
            where: {
              id,
              otpHash,
              codeExpiresAt: { gt: now },
              expiresAt: { gt: now },
            },
          });
          if (consumed.count !== 1) return { status: "CODE_UNAVAILABLE" };

          // Every other sign-up for this email ends here, whichever way this one goes.
          await tx.pendingRegistration.deleteMany({ where: { email: registration.email } });

          const existing = await tx.user.findUnique({
            where: { email: registration.email },
            select: { id: true, isEmailVerified: true, name: true },
          });
          if (existing?.isEmailVerified) return { status: "ACCOUNT_EXISTS" };

          if (existing) {
            // Account created before sign-ups required verification: upgrade it in place.
            const upgraded = await tx.user.updateMany({
              where: { id: existing.id, isEmailVerified: false },
              data: {
                passwordHash: registration.passwordHash,
                name: registration.name ?? existing.name,
                role: registration.role,
                isEmailVerified: true,
                verifiedAt: now,
                tokenVersion: { increment: 1 },
              },
            });
            if (upgraded.count !== 1) return { status: "ACCOUNT_EXISTS" };

            await tx.passwordReset.updateMany({
              where: { userId: existing.id, consumedAt: null },
              data: { consumedAt: now },
            });

            const user = await tx.user.findUniqueOrThrow({
              where: { id: existing.id },
              select: { id: true, email: true, name: true, tokenVersion: true },
            });
            return { status: "COMPLETED", user };
          }

          const user = await tx.user.create({
            data: {
              email: registration.email,
              passwordHash: registration.passwordHash,
              name: registration.name,
              role: registration.role,
              isEmailVerified: true,
              verifiedAt: now,
            },
            select: { id: true, email: true, name: true, tokenVersion: true },
          });
          return { status: "COMPLETED", user };
        },
        { maxWait: 10000, timeout: 15000 },
      );
    } catch (error) {
      // Defensive: the email lock already serializes completions, but a unique-email race
      // with any other writer still resolves to "account exists", never a 500.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return { status: "ACCOUNT_EXISTS" };
      }
      throw error;
    }
  }

  // ─── Sessions ──────────────────────────────────────────────────────────────

  /**
   * Creates a session, but only if the password is still the one that was checked. Otherwise
   * someone who signs in with the old password during a password change would stay signed in.
   * Returns null in that case.
   */
  async createSession(data: NewSession, checkedPasswordHash: string): Promise<Session | null> {
    return prisma.$transaction(async (tx) => {
      // Waits for a password change that is running right now, see rotateSession
      const [user] = await tx.$queryRaw<{ passwordHash: string }[]>`
        SELECT "passwordHash" FROM "users" WHERE id = ${data.userId} FOR SHARE`;
      if (user?.passwordHash !== checkedPasswordHash) return null;

      return tx.session.create({ data });
    });
  }

  /**
   * Finds a session by its token hash, including the associated user.
   */
  async findSessionByTokenHash(tokenHash: string) {
    return prisma.session.findUnique({
      where: { tokenHash },
      include: { user: true },
    });
  }

  /** The session that took the place of this one. */
  async findNextSession(sessionId: string): Promise<Session | null> {
    return prisma.session.findUnique({ where: { replacesId: sessionId } });
  }

  /**
   * Replaces a session with a new one for the same device, so the account page shows one entry per
   * device. Returns null if it was already replaced or its sign-in was ended. If two requests try
   * this at the same moment, only one of them succeeds.
   * `wasLost` means that the device never received the token of the old session.
   */
  async rotateSession(
    oldSessionId: string,
    next: NewSession & { createdAt: Date },
    { wasLost }: { wasLost: boolean },
  ): Promise<Session | null> {
    return prisma.$transaction(async (tx) => {
      // Ending sign-ins changes the user's row first, so it cannot run at the same time as this.
      // Otherwise it could miss the session created below, and the device would stay signed in.
      await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${next.userId} FOR SHARE`;

      const [replaced] = await tx.session.updateManyAndReturn({
        where: { id: oldSessionId, revokedAt: null },
        data: { revokedAt: next.createdAt, lostAt: wasLost ? next.createdAt : null },
        select: { deviceId: true },
      });
      if (!replaced) return null;

      return tx.session.create({
        data: { ...next, deviceId: replaced.deviceId, replacesId: oldSessionId },
      });
    });
  }

  /**
   * Ends every sign-in of a user (triggered on reuse detection).
   */
  async revokeAllUserSessions(userId: string): Promise<void> {
    await prisma.$transaction(async (tx) => {
      // Invalidate every access token issued so far, atomically with the sessions
      await tx.user.update({
        where: { id: userId },
        data: { tokenVersion: { increment: 1 } },
      });
      await endAllSessions(tx, userId);
    });
  }

  /**
   * Signs out the device that has this token. Deletes all of its sessions, for the same reason as
   * endAllSessions: a device whose sign-out worked but whose answer got lost is no thief.
   */
  async endDeviceSessions(tokenHash: string): Promise<void> {
    await prisma.$transaction(async (tx) => {
      const session = await tx.session.findUnique({
        where: { tokenHash },
        select: { userId: true, deviceId: true },
      });
      if (!session) return;

      // Waits for another tab that is renewing the sign-in right now, see rotateSession
      await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${session.userId} FOR UPDATE`;
      await tx.session.deleteMany({
        where: { userId: session.userId, deviceId: session.deviceId },
      });
    });
  }

  // ─── Password reset ────────────────────────────────────────────────────────

  /**
   * Saves that a browser asked for a reset code. Every browser gets its own token and its own
   * guesses, so a stranger who guesses wrong does not use up the guesses of the owner.
   *
   * If the last code was emailed a moment ago, this browser shares it and no email is sent
   * (SEC-01). So the newest code in the inbox works in every browser that asked, no matter who
   * asked first.
   */
  async createPasswordReset(
    userId: string,
    data: { tokenHash: string; otpHash: string },
  ): Promise<{ isNewCode: boolean }> {
    return prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${userId} FOR UPDATE`;
        const now = new Date();

        // Browsers that share a code also share the time it was sent
        const recent = await tx.passwordReset.findMany({
          where: { userId, sentAt: { gt: new Date(now.getTime() - HOUR_MS) } },
          distinct: ["sentAt"],
          select: { sentAt: true },
        });
        const current = await tx.passwordReset.findFirst({
          where: {
            userId,
            consumedAt: null,
            expiresAt: { gt: now },
            sentAt: { gt: new Date(now.getTime() - codeEmailCooldownMs(recent.length)) },
          },
          orderBy: { sentAt: "desc" },
          select: { otpHash: true, sentAt: true, expiresAt: true },
        });

        const code = current ?? {
          otpHash: data.otpHash,
          sentAt: now,
          expiresAt: new Date(now.getTime() + PASSWORD_RESET_CODE_TTL_MS),
        };
        await tx.passwordReset.create({ data: { userId, tokenHash: data.tokenHash, ...code } });
        return { isNewCode: current === null };
      },
      { maxWait: 10000, timeout: 15000 },
    );
  }

  async findPasswordResetByTokenHash(tokenHash: string) {
    return prisma.passwordReset.findUnique({ where: { tokenHash } });
  }

  /**
   * Counts one guess BEFORE the code is checked. A single conditional UPDATE, so guesses sent at
   * the same moment can never exceed the limit of this browser. Returns false if there are none
   * left, for this browser or for the account today, or if the code is used or expired.
   */
  async claimPasswordResetAttempt({ id, userId }: { id: string; userId: string }) {
    const now = new Date();

    const { _sum } = await prisma.passwordReset.aggregate({
      where: { userId, createdAt: { gt: new Date(now.getTime() - DAY_MS) } },
      _sum: { attempts: true },
    });
    if ((_sum.attempts ?? 0) >= PASSWORD_RESET_GUESSES_PER_DAY) return false;

    const claimed = await prisma.passwordReset.updateMany({
      where: {
        id,
        consumedAt: null,
        expiresAt: { gt: now },
        attempts: { lt: prisma.passwordReset.fields.maxAttempts },
      },
      data: { attempts: { increment: 1 } },
    });
    return claimed.count === 1;
  }

  /** Uses up the code and sets the new password. Returns false if the code was already used. */
  async completePasswordReset(
    { id, userId }: { id: string; userId: string },
    newPasswordHash: string,
  ): Promise<boolean> {
    return prisma.$transaction(async (tx) => {
      // Locked first, so two browsers that finish at the same moment do not block each other
      await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${userId} FOR UPDATE`;

      const now = new Date();
      const used = await tx.passwordReset.updateMany({
        where: { id, consumedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now },
      });
      if (used.count !== 1) return false;

      await setPassword(tx, userId, newPasswordHash);
      return true;
    });
  }

  /**
   * Retrieves only the user's passwordHash by userId.
   */
  async findUserPasswordHashById(userId: string) {
    return prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        passwordHash: true,
      },
    });
  }

  /** See setPassword for everything this changes. */
  async updatePasswordAndRevokeSessions(userId: string, newPasswordHash: string): Promise<void> {
    await prisma.$transaction((tx) => setPassword(tx, userId, newPasswordHash));
  }

  // ─── Retention cleanup (DATA-07) ───────────────────────────────────────────
  // Each method is a single bulk DELETE with a strict `expiresAt < cutoff` boundary; nothing
  // is loaded into memory. Idempotent, so concurrent runs from several instances are safe.

  /**
   * Deletes sessions whose `expiresAt` is before `cutoff`, whether revoked or not.
   * Safe for theft detection: refreshSession verifies the refresh JWT's own expiry before
   * looking up the session, and Session.expiresAt equals that JWT's `exp`, so an expired row
   * can never be used again. Unexpired revoked rows are kept, because reuse detection needs them.
   */
  async deleteExpiredSessions(cutoff: Date): Promise<number> {
    const result = await prisma.session.deleteMany({
      where: { expiresAt: { lt: cutoff } },
    });
    return result.count;
  }

  /**
   * Deletes sign-ups whose 24-hour window (`expiresAt`) ended before `cutoff`. Expired
   * sign-ups are never accepted by verify, resend or the cooldown check.
   */
  async deleteExpiredPendingRegistrations(cutoff: Date): Promise<number> {
    const result = await prisma.pendingRegistration.deleteMany({
      where: { expiresAt: { lt: cutoff } },
    });
    return result.count;
  }

  /**
   * Deletes reset codes whose `expiresAt` is before `cutoff`, used or not. The cutoff is a day ago
   * and not now, because the guesses of the last day still count.
   */
  async deleteExpiredPasswordResets(cutoff: Date): Promise<number> {
    const result = await prisma.passwordReset.deleteMany({
      where: { expiresAt: { lt: cutoff } },
    });
    return result.count;
  }
}

export const authRepository = new AuthRepository();
