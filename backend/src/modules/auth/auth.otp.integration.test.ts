import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { prisma } from "../../lib/prisma.js";
import { assertTestDatabaseSafety } from "../../test/assert-test-database.js";
import { AuthService, RESET_CODE_REFUSED_MESSAGE } from "./auth.service.js";
import {
  FAST_CODE_EMAILS_PER_HOUR,
  OTP_RESEND_COOLDOWN_MS,
  PASSWORD_RESET_GUESSES_PER_DAY,
} from "./auth.constants.js";
import { emailService } from "../../service/email/email.service.js";
import { hashOTP } from "../../lib/otp.js";
import { hashToken } from "../../lib/jwt.js";
import { comparePassword } from "../../lib/password.js";

// ---------------------------------------------------------------------------
// Integration tests — Real PostgreSQL via the app's Prisma client.
// Prove OTP attempt limits, issuance and sign-up completion hold under real
// concurrency. Only email delivery is mocked (no real mail is sent).
// ---------------------------------------------------------------------------

vi.mock("../../service/email/email.service.js", () => ({
  emailService: {
    sendVerificationOTP: vi.fn(),
    sendPasswordResetOTP: vi.fn(),
  },
}));

const mockEmail = vi.mocked(emailService);

const TEST_PREFIX = "integ-auth-otp-";
const PASSWORD_HASH = "$2b$10$placeholder_hash_for_integration_tests";
const NEW_PASSWORD = "integration-new-password";
const MAX_ATTEMPTS = 5;

const INVALID = "Invalid verification code";
const EXHAUSTED = "Too many failed attempts";
const CONSUMED = "already been used";
const CODE_EXPIRED = "Verification code has expired";

const SIGNUP_PASSWORD = "integration-signup-password";
const SIGNUP_NAME = "OTP Integration User";

// ─── Helpers ─────────────────────────────────────────────────────────────────

const service = new AuthService();

function newEmail(): string {
  return `${TEST_PREFIX}${randomUUID()}@test.local`;
}

async function deleteTestData(): Promise<void> {
  await prisma.pendingRegistration.deleteMany({ where: { email: { startsWith: TEST_PREFIX } } });
  // Cascades password_resets and sessions
  await prisma.user.deleteMany({ where: { email: { startsWith: TEST_PREFIX } } });
}

async function createUser(isEmailVerified: boolean, email = newEmail()) {
  return prisma.user.create({
    data: {
      email,
      name: "OTP Integration User",
      passwordHash: PASSWORD_HASH,
      isEmailVerified,
    },
  });
}

/** In both kinds of emails, the code comes last. */
function lastSentOtp({ mock }: { mock: { calls: string[][] } }): string {
  const otp = mock.calls.at(-1)?.at(-1);
  if (!otp) throw new Error("Expected an OTP email to have been sent");
  return otp;
}

function wrongCodeFor(otp: string): string {
  return otp === "100000" ? "100001" : "100000";
}

/** Starts a sign-up and returns its token, email and the emailed code. */
async function startSignUp(email = newEmail()) {
  const { registrationToken } = await service.register({
    email,
    password: SIGNUP_PASSWORD,
    name: SIGNUP_NAME,
  });
  return { token: registrationToken, email, otp: lastSentOtp(mockEmail.sendVerificationOTP) };
}

function verify(token: string, otp: string) {
  return service.verifyEmail({ registrationToken: token, otp });
}

function resend(token: string) {
  return service.resendVerification({ registrationToken: token });
}

async function pendingFor(token: string) {
  return prisma.pendingRegistration.findUnique({ where: { tokenHash: hashToken(token) } });
}

async function pendingForOrThrow(token: string) {
  return prisma.pendingRegistration.findUniqueOrThrow({ where: { tokenHash: hashToken(token) } });
}

/** SEC-01: backdates every code sent to `email` past the resend cooldown. */
async function stepSignUpPastCooldown(email: string): Promise<void> {
  await prisma.pendingRegistration.updateMany({
    where: { email },
    data: { sentAt: new Date(Date.now() - OTP_RESEND_COOLDOWN_MS - 1000) },
  });
}

/** Moves a sign-up's current code (not the sign-up itself) into the past. */
async function expireCode(token: string): Promise<void> {
  await prisma.pendingRegistration.update({
    where: { tokenHash: hashToken(token) },
    data: { codeExpiresAt: new Date(Date.now() - 1000) },
  });
}

/**
 * Settles concurrent verify requests and buckets every outcome. A submission that starts
 * after the sign-up was completed sees "already used" (row consumed mid-flight) or 404
 * (row already gone).
 */
async function settleVerify(requests: Promise<unknown>[]) {
  const results = await Promise.allSettled(requests);
  const failures = results.flatMap((r) =>
    r.status === "rejected" ? [r.reason as Error & { statusCode?: number }] : [],
  );
  const outcome = {
    messages: failures.map((e) => `${e.statusCode ?? "?"} ${e.message}`),
    successes: results.length - failures.length,
    invalid: failures.filter((e) => e.statusCode === 400 && e.message === INVALID).length,
    exhausted: failures.filter((e) => e.statusCode === 400 && e.message.includes(EXHAUSTED)).length,
    consumed: failures.filter((e) => e.statusCode === 400 && e.message.includes(CONSUMED)).length,
    notFound: failures.filter((e) => e.statusCode === 404).length,
    conflict: failures.filter((e) => e.statusCode === 409).length,
  };
  // Every outcome must be one of the expected kinds (no 500s or unknown errors).
  const accounted =
    outcome.successes +
    outcome.invalid +
    outcome.exhausted +
    outcome.consumed +
    outcome.notFound +
    outcome.conflict;
  expect(accounted, `unexpected outcomes: ${JSON.stringify(outcome.messages)}`).toBe(
    results.length,
  );
  return outcome;
}

/** A browser asks for a reset code. Returns the token that it keeps. */
async function askForResetCode(email: string): Promise<string> {
  return (await service.forgotPassword({ email })).resetToken;
}

function resetPassword(resetToken: string, otp: string, newPassword = NEW_PASSWORD) {
  return service.resetPassword({ resetToken, otp, newPassword });
}

/** Waits for resets at the same moment. Each one has to work or be refused in the normal way. */
async function settleResets(requests: Promise<unknown>[]) {
  const results = await Promise.allSettled(requests);
  const refusals = results.filter((result) => result.status === "rejected");
  for (const { reason } of refusals) {
    expect(reason).toMatchObject({ statusCode: 400, message: RESET_CODE_REFUSED_MESSAGE });
  }
  return { successes: results.length - refusals.length, refused: refusals.length };
}

async function unconsumedResets(userId: string) {
  return prisma.passwordReset.findMany({ where: { userId, consumedAt: null } });
}

/** As if this many minutes had passed since every code of this account was sent. */
async function letResetMinutesPass(userId: string, minutes: number): Promise<void> {
  await prisma.$executeRaw`
    UPDATE password_resets
    SET "sentAt" = "sentAt" - ${minutes}::int * interval '1 minute',
        "expiresAt" = "expiresAt" - ${minutes}::int * interval '1 minute'
    WHERE "userId" = ${userId}`;
}

// ─── Lifecycle ───────────────────────────────────────────────────────────────

beforeAll(async () => {
  assertTestDatabaseSafety();
  await deleteTestData();
}, 30_000);

afterAll(async () => {
  await deleteTestData();
}, 30_000);

beforeEach(() => {
  vi.clearAllMocks();
});

// ─── Sign-up: pending registration ───────────────────────────────────────────

describe("Sign-up — pending registration (real PostgreSQL)", { timeout: 30_000 }, () => {
  it("creates no account until the code is verified; only hashes are stored", async () => {
    const { token, email, otp } = await startSignUp();

    expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
    const row = await pendingForOrThrow(token);
    expect(row.email).toBe(email);
    expect(row.name).toBe(SIGNUP_NAME);
    expect(row.tokenHash).toBe(hashToken(token));
    expect(row.otpHash).toBe(hashOTP(otp, "email-verification"));
    expect(await comparePassword(SIGNUP_PASSWORD, row.passwordHash)).toBe(true);
    expect(row.attempts).toBe(0);
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBeGreaterThan(23 * 60 * 60 * 1000);
    expect(row.codeExpiresAt.getTime()).toBeLessThan(row.expiresAt.getTime());
  });

  it("verifying creates the verified account, signs in, and ends the sign-up", async () => {
    const { token, email, otp } = await startSignUp();

    const result = await verify(token, otp);

    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user.isEmailVerified).toBe(true);
    expect(user.verifiedAt).not.toBeNull();
    expect(user.name).toBe(SIGNUP_NAME);
    expect(await comparePassword(SIGNUP_PASSWORD, user.passwordHash)).toBe(true);
    expect(result.user).toEqual({ id: user.id, email, name: SIGNUP_NAME });

    const sessions = await prisma.session.findMany({ where: { userId: user.id } });
    expect(sessions).toHaveLength(1);
    expect(sessions[0].tokenHash).toBe(hashToken(result.refreshToken));
    expect(await pendingFor(token)).toBeNull();

    // The session works like a login session: it can be refreshed
    await expect(service.refreshSession(result.refreshToken)).resolves.toMatchObject({
      accessToken: expect.any(String),
    });

    // The token is spent: a second verify finds no sign-up
    await expect(verify(token, otp)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("gives the new account the role chosen at sign-up, and BUYER when none was chosen", async () => {
    const email = newEmail();
    const { registrationToken } = await service.register({
      email,
      password: SIGNUP_PASSWORD,
      role: "ORGANIZER",
    });
    await verify(registrationToken, lastSentOtp(mockEmail.sendVerificationOTP));

    const buyer = await startSignUp();
    await verify(buyer.token, buyer.otp);

    expect((await prisma.user.findUniqueOrThrow({ where: { email } })).role).toBe("ORGANIZER");
    expect((await prisma.user.findUniqueOrThrow({ where: { email: buyer.email } })).role).toBe(
      "BUYER",
    );
  });

  it("refuses another sign-up's code, counting the attempt on the token used", async () => {
    const a = await startSignUp();
    const b = await startSignUp();
    if (a.otp === b.otp) return; // 1-in-a-million collision: nothing to prove

    await expect(verify(b.token, a.otp)).rejects.toThrow(INVALID);

    expect((await pendingForOrThrow(b.token)).attempts).toBe(1);
    expect((await pendingForOrThrow(a.token)).attempts).toBe(0);
    expect(await prisma.user.findUnique({ where: { email: b.email } })).toBeNull();
  });

  it("refuses a second sign-up for the same email within the resend cooldown (429)", async () => {
    const { token, email } = await startSignUp();

    await expect(
      service.register({ email, password: "another-password-1", name: "Someone Else" }),
    ).rejects.toMatchObject({ statusCode: 429 });

    expect(mockEmail.sendVerificationOTP).toHaveBeenCalledTimes(1);
    const rows = await prisma.pendingRegistration.findMany({ where: { email } });
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).toBe(hashToken(token));
  });

  it("serializes racing sign-ups for one email: exactly one is started", async () => {
    const email = newEmail();

    const results = await Promise.allSettled(
      Array.from({ length: 4 }, () =>
        service.register({ email, password: SIGNUP_PASSWORD, name: SIGNUP_NAME }),
      ),
    );

    const started = results.filter((r) => r.status === "fulfilled");
    const refused = results.flatMap((r) =>
      r.status === "rejected" ? [(r.reason as { statusCode?: number }).statusCode] : [],
    );
    expect(started).toHaveLength(1);
    expect(refused).toEqual(Array(3).fill(429));
    expect(await prisma.pendingRegistration.count({ where: { email } })).toBe(1);
    expect(mockEmail.sendVerificationOTP).toHaveBeenCalledTimes(1);
  });

  it("lets a new browser start over after the cooldown; each sign-up has its own code", async () => {
    const first = await startSignUp();
    await stepSignUpPastCooldown(first.email);
    const second = await startSignUp(first.email);

    expect(second.token).not.toBe(first.token);
    expect(await prisma.pendingRegistration.count({ where: { email: first.email } })).toBe(2);
    if (first.otp !== second.otp) {
      await expect(verify(second.token, first.otp)).rejects.toThrow(INVALID);
    }

    // Finishing one ends both
    await verify(second.token, second.otp);
    expect(await prisma.pendingRegistration.count({ where: { email: first.email } })).toBe(0);
    await expect(verify(first.token, first.otp)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("refuses to start a sign-up for an email with a verified account (409)", async () => {
    const user = await createUser(true);

    await expect(
      service.register({ email: user.email, password: SIGNUP_PASSWORD }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(await prisma.pendingRegistration.count({ where: { email: user.email } })).toBe(0);
  });

  it("upgrades a legacy unverified account in place, invalidating its old tokens and reset codes", async () => {
    const legacy = await createUser(false);
    await prisma.passwordReset.create({
      data: {
        userId: legacy.id,
        tokenHash: `${TEST_PREFIX}${randomUUID()}`,
        otpHash: hashOTP("123456", "password-reset"),
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      },
    });

    const { token, otp } = await startSignUp(legacy.email);
    const result = await verify(token, otp);

    const after = await prisma.user.findUniqueOrThrow({ where: { email: legacy.email } });
    expect(after.id).toBe(legacy.id);
    expect(result.user.id).toBe(legacy.id);
    expect(after.isEmailVerified).toBe(true);
    expect(after.verifiedAt).not.toBeNull();
    expect(after.name).toBe(SIGNUP_NAME);
    expect(after.tokenVersion).toBe(legacy.tokenVersion + 1);
    expect(await comparePassword(SIGNUP_PASSWORD, after.passwordHash)).toBe(true);
    expect(await unconsumedResets(legacy.id)).toHaveLength(0);

    // The new password now signs in
    await expect(
      service.login({ email: legacy.email, password: SIGNUP_PASSWORD }),
    ).resolves.toMatchObject({ user: { id: legacy.id } });
  });

  it("gives one account and one success when two sign-ups for an email complete concurrently", async () => {
    const first = await startSignUp();
    await stepSignUpPastCooldown(first.email);
    const second = await startSignUp(first.email);

    const outcome = await settleVerify([
      verify(first.token, first.otp),
      verify(second.token, second.otp),
    ]);

    expect(outcome.successes).toBe(1);
    expect(outcome.consumed + outcome.notFound + outcome.conflict).toBe(1);
    expect(await prisma.user.count({ where: { email: first.email } })).toBe(1);
    expect(await prisma.pendingRegistration.count({ where: { email: first.email } })).toBe(0);
  });
});

// ─── Sign-up codes: brute-force protection ───────────────────────────────────

describe(
  "OTP brute-force protection — sign-up codes (real PostgreSQL)",
  { timeout: 30_000 },
  () => {
    it("never lets concurrent incorrect submissions exceed the attempt limit", async () => {
      const { token, email, otp } = await startSignUp();
      const wrong = wrongCodeFor(otp);

      const outcome = await settleVerify(Array.from({ length: 12 }, () => verify(token, wrong)));

      expect(outcome.invalid).toBe(MAX_ATTEMPTS);
      expect(outcome.exhausted).toBe(12 - MAX_ATTEMPTS);
      expect((await pendingForOrThrow(token)).attempts).toBe(MAX_ATTEMPTS);

      // The correct code is unusable once exhausted
      await expect(verify(token, otp)).rejects.toThrow(EXHAUSTED);
      expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
    });

    it("accepts the correct code on the last allowed attempt", async () => {
      const { token, email, otp } = await startSignUp();

      for (let i = 0; i < MAX_ATTEMPTS - 1; i++) {
        await expect(verify(token, wrongCodeFor(otp))).rejects.toThrow(INVALID);
      }

      await expect(verify(token, otp)).resolves.toMatchObject({ user: { email } });
      expect(await pendingFor(token)).toBeNull();
    });

    it("lets a correct code succeed when submitted concurrently with incorrect ones and attempts remain", async () => {
      const { token, email, otp } = await startSignUp();
      const wrong = wrongCodeFor(otp);

      // 4 submissions fit within the 5-attempt budget, so every one must be evaluated.
      const outcome = await settleVerify([
        verify(token, wrong),
        verify(token, otp),
        verify(token, wrong),
        verify(token, wrong),
      ]);

      expect(outcome.successes).toBe(1);
      // A wrong guess either claimed an attempt (invalid) or arrived after completion.
      expect(outcome.invalid + outcome.consumed + outcome.notFound).toBe(3);
      const user = await prisma.user.findUniqueOrThrow({ where: { email } });
      expect(user.isEmailVerified).toBe(true);
    });

    it("keeps the total within the limit when correct and incorrect submissions race for the last attempts", async () => {
      const { token, email, otp } = await startSignUp();
      const wrong = wrongCodeFor(otp);

      for (let i = 0; i < 3; i++) {
        await expect(verify(token, wrong)).rejects.toThrow(INVALID);
      }

      // Only 2 attempts remain for 6 concurrent submissions.
      const outcome = await settleVerify([
        verify(token, otp),
        ...Array.from({ length: 5 }, () => verify(token, wrong)),
      ]);

      // At most the 2 remaining attempts were evaluated against the code.
      expect(outcome.successes).toBeLessThanOrEqual(1);
      expect(outcome.successes + outcome.invalid).toBeLessThanOrEqual(2);

      const row = await pendingFor(token);
      if (row) expect(row.attempts).toBeLessThanOrEqual(MAX_ATTEMPTS);
      const user = await prisma.user.findUnique({ where: { email } });
      expect(user !== null).toBe(outcome.successes === 1);
    });

    it("resend rotates the code without resetting the attempts already used", async () => {
      const { token, otp: firstOtp } = await startSignUp();
      const original = await pendingForOrThrow(token);

      for (let i = 0; i < 3; i++) {
        await expect(verify(token, wrongCodeFor(firstOtp))).rejects.toThrow(INVALID);
      }

      await stepSignUpPastCooldown(original.email);
      await expect(resend(token)).resolves.toEqual({
        codeExpiresInSeconds: expect.any(Number),
        resendAvailableInSeconds: 60,
      });
      const secondOtp = lastSentOtp(mockEmail.sendVerificationOTP);
      expect(mockEmail.sendVerificationOTP).toHaveBeenCalledTimes(2);

      const rotated = await pendingForOrThrow(token);
      expect(rotated.id).toBe(original.id);
      expect(rotated.attempts).toBe(3);
      expect(rotated.otpHash).toBe(hashOTP(secondOtp, "email-verification"));

      // The replaced code no longer works (4th attempt); the new one does (5th attempt).
      if (firstOtp !== secondOtp) {
        await expect(verify(token, firstOtp)).rejects.toThrow(INVALID);
      }
      await expect(verify(token, secondOtp)).resolves.toBeDefined();
    });

    it("refuses to resend while the active code is exhausted (429 until it expires)", async () => {
      const { token, otp } = await startSignUp();
      for (let i = 0; i < MAX_ATTEMPTS; i++) {
        await expect(verify(token, wrongCodeFor(otp))).rejects.toThrow(INVALID);
      }
      const before = await pendingForOrThrow(token);
      await stepSignUpPastCooldown(before.email);

      mockEmail.sendVerificationOTP.mockClear();
      await expect(resend(token)).rejects.toMatchObject({
        statusCode: 429,
        message: expect.stringContaining(EXHAUSTED),
      });

      expect(mockEmail.sendVerificationOTP).not.toHaveBeenCalled();
      const after = await pendingForOrThrow(token);
      expect(after.attempts).toBe(MAX_ATTEMPTS);
      expect(after.otpHash).toBe(before.otpHash);
    });

    it("grants a fresh budget once the exhausted code expires", async () => {
      const { token, email, otp } = await startSignUp();
      for (let i = 0; i < MAX_ATTEMPTS; i++) {
        await expect(verify(token, wrongCodeFor(otp))).rejects.toThrow(INVALID);
      }
      await expireCode(token);
      await stepSignUpPastCooldown(email);

      await resend(token);
      const freshOtp = lastSentOtp(mockEmail.sendVerificationOTP);

      const row = await pendingForOrThrow(token);
      expect(row.attempts).toBe(0);
      expect(row.otpHash).toBe(hashOTP(freshOtp, "email-verification"));
      await expect(verify(token, freshOtp)).resolves.toBeDefined();
    });

    it("an expired code is refused without counting an attempt; resend replaces it", async () => {
      const { token, email, otp } = await startSignUp();
      await expireCode(token);

      await expect(verify(token, otp)).rejects.toMatchObject({
        statusCode: 400,
        message: expect.stringContaining(CODE_EXPIRED),
      });
      expect((await pendingForOrThrow(token)).attempts).toBe(0);

      // No cooldown step needed in real use (codes expire after 10 minutes); here the code was
      // expired artificially right after sending.
      await stepSignUpPastCooldown(email);
      await resend(token);
      const freshOtp = lastSentOtp(mockEmail.sendVerificationOTP);
      await expect(verify(token, freshOtp)).resolves.toMatchObject({ user: { email } });
    });

    it("neither rotates nor emails a code resent within the cooldown (SEC-01)", async () => {
      const { token, otp } = await startSignUp();
      const before = await pendingForOrThrow(token);

      await expect(resend(token)).rejects.toMatchObject({ statusCode: 429 });

      expect(mockEmail.sendVerificationOTP).toHaveBeenCalledTimes(1);
      const after = await pendingForOrThrow(token);
      expect(after.otpHash).toBe(before.otpHash);
      expect(after.sentAt).toEqual(before.sentAt);
      expect(after.codeExpiresAt).toEqual(before.codeExpiresAt);

      // The code already sent keeps working
      await expect(verify(token, otp)).resolves.toBeDefined();
    });

    it("produces a single current code when resend requests race", async () => {
      const { token, email } = await startSignUp();
      await stepSignUpPastCooldown(email);
      mockEmail.sendVerificationOTP.mockClear();

      const results = await Promise.allSettled(Array.from({ length: 6 }, () => resend(token)));

      // The row lock serializes them: one rotation, the rest inside the new cooldown
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(mockEmail.sendVerificationOTP).toHaveBeenCalledTimes(1);
      const row = await pendingForOrThrow(token);
      expect(row.otpHash).toBe(
        hashOTP(lastSentOtp(mockEmail.sendVerificationOTP), "email-verification"),
      );
    });

    it("slows down after 5 emails to one address within an hour, over all its sign-ups", async () => {
      const { token, email } = await startSignUp();
      let resendAvailableInSeconds = 0;
      for (let sent = 1; sent < FAST_CODE_EMAILS_PER_HOUR; sent += 1) {
        await stepSignUpPastCooldown(email);
        ({ resendAvailableInSeconds } = await resend(token));
      }
      expect(resendAvailableInSeconds).toBe(8 * 60);

      await stepSignUpPastCooldown(email);
      mockEmail.sendVerificationOTP.mockClear();

      await expect(resend(token)).rejects.toMatchObject({ statusCode: 429 });
      await expect(startSignUp(email)).rejects.toMatchObject({
        statusCode: 429,
        message: "We already sent a code to this email. Please try again in 7 minutes.",
      });
      expect(mockEmail.sendVerificationOTP).not.toHaveBeenCalled();
    });

    it("an expired sign-up (24-hour window over) answers 404 to verify and resend", async () => {
      const { token, otp } = await startSignUp();
      await prisma.pendingRegistration.update({
        where: { tokenHash: hashToken(token) },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });

      await expect(verify(token, otp)).rejects.toMatchObject({ statusCode: 404 });
      await expect(resend(token)).rejects.toMatchObject({ statusCode: 404 });
      expect((await pendingForOrThrow(token)).attempts).toBe(0);
    });
  },
);

// ─── Password reset ──────────────────────────────────────────────────────────

describe("Password reset (real PostgreSQL)", { timeout: 30_000 }, () => {
  it("never lets concurrent incorrect submissions exceed the attempt limit", async () => {
    const user = await createUser(true);
    const token = await askForResetCode(user.email);
    const otp = lastSentOtp(mockEmail.sendPasswordResetOTP);

    const outcome = await settleResets(
      Array.from({ length: 12 }, () => resetPassword(token, wrongCodeFor(otp))),
    );

    expect(outcome.refused).toBe(12);
    const [record] = await unconsumedResets(user.id);
    expect(record.attempts).toBe(MAX_ATTEMPTS);

    // The correct code is unusable in this browser now
    await expect(resetPassword(token, otp)).rejects.toThrow(RESET_CODE_REFUSED_MESSAGE);
    const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.passwordHash).toBe(PASSWORD_HASH);
  });

  it("accepts the correct code on the last allowed attempt, signs out every device and tells the owner", async () => {
    const user = await createUser(true);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await prisma.session.createMany({
      data: Array.from({ length: 2 }, () => ({
        userId: user.id,
        tokenHash: `${TEST_PREFIX}${randomUUID()}`,
        expiresAt,
      })),
    });
    const token = await askForResetCode(user.email);
    const otp = lastSentOtp(mockEmail.sendPasswordResetOTP);
    for (let i = 0; i < MAX_ATTEMPTS - 1; i++) {
      await expect(resetPassword(token, wrongCodeFor(otp))).rejects.toThrow();
    }

    await expect(resetPassword(token, otp)).resolves.toEqual({
      message: "Password reset successfully. Please log in again.",
    });

    const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(await comparePassword(NEW_PASSWORD, after.passwordHash)).toBe(true);
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(0);
    expect(
      await prisma.outboxEmail.count({
        where: { kind: "PASSWORD_CHANGED", subjectId: `${user.id}:${after.tokenVersion}` },
      }),
    ).toBe(1);

    // The code works once
    await expect(resetPassword(token, otp, "another-password")).rejects.toThrow(
      RESET_CODE_REFUSED_MESSAGE,
    );
  });

  it("lets a correct code succeed when submitted concurrently with incorrect ones", async () => {
    const user = await createUser(true);
    const token = await askForResetCode(user.email);
    const otp = lastSentOtp(mockEmail.sendPasswordResetOTP);
    const wrong = wrongCodeFor(otp);

    const outcome = await settleResets(
      [wrong, otp, wrong, wrong].map((code) => resetPassword(token, code)),
    );

    expect(outcome.successes).toBe(1);
    const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(await comparePassword(NEW_PASSWORD, after.passwordHash)).toBe(true);
  });

  it("does not let a stranger who guesses wrong lock out the owner", async () => {
    const { email } = await createUser(true);
    const stranger = await askForResetCode(email);
    const owner = await askForResetCode(email);
    // Only the stranger's request sent an email, and its code also works for the owner
    expect(mockEmail.sendPasswordResetOTP).toHaveBeenCalledTimes(1);
    const otp = lastSentOtp(mockEmail.sendPasswordResetOTP);

    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      await expect(resetPassword(stranger, wrongCodeFor(otp))).rejects.toThrow();
    }

    await expect(resetPassword(stranger, otp)).rejects.toThrow(RESET_CODE_REFUSED_MESSAGE);
    await expect(resetPassword(owner, otp)).resolves.toBeDefined();
  });

  it("sends one email when 6 browsers ask at once, and only one of them can use it", async () => {
    const user = await createUser(true);

    const tokens = await Promise.all(Array.from({ length: 6 }, () => askForResetCode(user.email)));

    expect(mockEmail.sendPasswordResetOTP).toHaveBeenCalledTimes(1);
    const otp = lastSentOtp(mockEmail.sendPasswordResetOTP);
    const outcome = await settleResets(tokens.map((token) => resetPassword(token, otp)));
    expect(outcome.successes).toBe(1);
    const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.tokenVersion).toBe(user.tokenVersion + 1);
  });

  it("slows down after 5 emails within an hour, and the last code keeps working", async () => {
    const { id, email } = await createUser(true);
    for (let sent = 0; sent < FAST_CODE_EMAILS_PER_HOUR; sent += 1) {
      await askForResetCode(email);
      await letResetMinutesPass(id, 2);
    }
    expect(mockEmail.sendPasswordResetOTP).toHaveBeenCalledTimes(FAST_CODE_EMAILS_PER_HOUR);

    const token = await askForResetCode(email);
    expect(mockEmail.sendPasswordResetOTP).toHaveBeenCalledTimes(FAST_CODE_EMAILS_PER_HOUR);
    const [shared] = await prisma.passwordReset.findMany({
      where: { tokenHash: hashToken(token) },
    });
    const lastOtp = lastSentOtp(mockEmail.sendPasswordResetOTP);
    expect(shared.otpHash).toBe(hashOTP(lastOtp, "password-reset"));

    // Shortly before that code runs out, there is a new one
    await letResetMinutesPass(id, 7);
    await askForResetCode(email);
    expect(mockEmail.sendPasswordResetOTP).toHaveBeenCalledTimes(FAST_CODE_EMAILS_PER_HOUR + 1);

    await expect(resetPassword(token, lastOtp)).resolves.toBeDefined();
  });

  it("stops after 100 guesses for one account within a day, over all browsers", async () => {
    const user = await createUser(true);
    const token = await askForResetCode(user.email);
    const otp = lastSentOtp(mockEmail.sendPasswordResetOTP);
    await prisma.passwordReset.create({
      data: {
        userId: user.id,
        tokenHash: `${TEST_PREFIX}${randomUUID()}`,
        otpHash: "guessed-before",
        attempts: PASSWORD_RESET_GUESSES_PER_DAY,
        expiresAt: new Date(Date.now() - 60 * 60 * 1000),
      },
    });

    await expect(resetPassword(token, otp)).rejects.toThrow(RESET_CODE_REFUSED_MESSAGE);
  });

  it("rejects an expired code without counting an attempt", async () => {
    const user = await createUser(true);
    const token = await askForResetCode(user.email);
    const otp = lastSentOtp(mockEmail.sendPasswordResetOTP);
    await letResetMinutesPass(user.id, 11);

    await expect(resetPassword(token, otp)).rejects.toThrow(RESET_CODE_REFUSED_MESSAGE);

    const [record] = await unconsumedResets(user.id);
    expect(record.attempts).toBe(0);
  });
});
