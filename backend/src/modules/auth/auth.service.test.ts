import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { AuthService, RefreshSessionError, RESET_CODE_REFUSED_MESSAGE } from "./auth.service.js";
import { authRepository } from "./auth.repository.js";
import { emailService } from "../../service/email/email.service.js";
import { logger } from "../../lib/logger.js";
import { env } from "../../config/env.js";
import { ConflictError, NotFoundError, TooManyRequestsError } from "../../errors/app.error.js";
import {
  signAccessToken,
  signRefreshToken,
  signNextRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  hashToken,
} from "../../lib/jwt.js";
import jwt from "jsonwebtoken";
import { createHash } from "node:crypto";
import { hashOTP } from "../../lib/otp.js";
import { comparePassword, hashPassword, PasswordHashInputError } from "../../lib/password.js";
import bcrypt from "bcryptjs";
import {
  BadRequestError,
  ServiceUnavailableError,
  UnauthorizedError,
} from "../../errors/app.error.js";
import type {
  User,
  Session,
  PendingRegistration,
  PasswordReset,
} from "../../generated/prisma/client.js";

// Only persistence and email delivery are mocked. JWT signing/verification,
// token hashing, OTP hashing and bcrypt run for real so assertions are meaningful.
vi.mock("./auth.repository.js", () => ({
  authRepository: {
    findSessionByTokenHash: vi.fn(),
    findNextSession: vi.fn(),
    revokeAllUserSessions: vi.fn(),
    rotateSession: vi.fn(),
    createSession: vi.fn(),
    findUserByEmail: vi.fn(),
    createPendingRegistration: vi.fn(),
    findPendingRegistrationByTokenHash: vi.fn(),
    claimPendingRegistrationAttempt: vi.fn(),
    rotatePendingRegistrationCode: vi.fn(),
    completePendingRegistration: vi.fn(),
    createPasswordReset: vi.fn(),
    findPasswordResetByTokenHash: vi.fn(),
    claimPasswordResetAttempt: vi.fn(),
    completePasswordReset: vi.fn(),
    updatePasswordAndRevokeSessions: vi.fn(),
    findUserPasswordHashById: vi.fn(),
    endDeviceSessions: vi.fn(),
  },
}));

vi.mock("../../service/email/email.service.js", () => ({
  emailService: {
    sendVerificationOTP: vi.fn(),
    sendPasswordResetOTP: vi.fn(),
  },
}));

const mockRepo = vi.mocked(authRepository);
const mockEmail = vi.mocked(emailService);

// ─── Fixtures ────────────────────────────────────────────────────────────────

const NOW = new Date("2026-11-06T12:00:00.000Z");
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;

const USER_ID = "00000000-0000-4000-8000-000000000001";
const SESSION_ID = "00000000-0000-4000-8000-000000000002";
const REGISTRATION_ID = "00000000-0000-4000-8000-000000000003";
const RESET_ID = "00000000-0000-4000-8000-000000000004";
/** A well-formed registration token (43 base64url characters). */
const REGISTRATION_TOKEN = "r".repeat(43);
/** The same, for a password reset. */
const RESET_TOKEN = "s".repeat(43);
const EMAIL = "user@example.com";
const VALID_OTP = "123456";
const WRONG_OTP = "654321";
const NEW_PASSWORD = "brand-new-password";

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: USER_ID,
    email: EMAIL,
    passwordHash: "$2b$10$existinghashplaceholderexistinghashplaceholde",
    name: "Test User",
    role: "BUYER",
    isEmailVerified: true,
    tokenVersion: 0,
    verifiedAt: new Date(NOW.getTime() - 30 * DAY),
    createdAt: new Date(NOW.getTime() - 30 * DAY),
    updatedAt: new Date(NOW.getTime() - 30 * DAY),
    ...overrides,
  };
}

function makeSession(
  tokenHash: string,
  overrides: Partial<Session> = {},
  user: User | null = makeUser(),
): Session & { user: User } {
  return {
    id: SESSION_ID,
    userId: USER_ID,
    deviceId: "00000000-0000-4000-8000-000000000003",
    tokenHash,
    userAgent: "old-agent",
    ipAddress: "10.0.0.1",
    expiresAt: new Date(NOW.getTime() + 6 * DAY),
    revokedAt: null,
    replacesId: null,
    lostAt: null,
    createdAt: new Date(NOW.getTime() - DAY),
    updatedAt: new Date(NOW.getTime() - DAY),
    ...overrides,
    user: user as User,
  };
}

function makePendingRegistration(
  overrides: Partial<PendingRegistration> = {},
): PendingRegistration {
  return {
    id: REGISTRATION_ID,
    email: EMAIL,
    passwordHash: "$2b$10$pendinghashplaceholderpendinghashplaceholder",
    name: "Test User",
    role: "BUYER",
    tokenHash: hashToken(REGISTRATION_TOKEN),
    otpHash: hashOTP(VALID_OTP, "email-verification"),
    codeExpiresAt: new Date(NOW.getTime() + 5 * MINUTE),
    attempts: 0,
    maxAttempts: 5,
    sentAt: new Date(NOW.getTime() - 5 * MINUTE),
    emailsSent: 1,
    expiresAt: new Date(NOW.getTime() + 20 * 60 * MINUTE),
    createdAt: new Date(NOW.getTime() - 5 * MINUTE),
    updatedAt: new Date(NOW.getTime() - 5 * MINUTE),
    ...overrides,
  };
}

/** The repository's CREATED result for a new sign-up. */
function arrangeCreatedRegistration(name: string | null = "Test User") {
  mockRepo.findUserByEmail.mockResolvedValue(null);
  mockRepo.createPendingRegistration.mockResolvedValue({
    status: "CREATED",
    registration: { id: REGISTRATION_ID, email: EMAIL, name },
    resendAfterMs: MINUTE,
  });
}

/** The repository's ROTATED result for "resend code". */
function arrangeRotatedCode(codeExpiresAt = new Date(NOW.getTime() + 10 * MINUTE)) {
  mockRepo.rotatePendingRegistrationCode.mockResolvedValue({
    status: "ROTATED",
    registration: { id: REGISTRATION_ID, email: EMAIL, name: "Test User" },
    codeExpiresAt,
    resendAfterMs: MINUTE,
  });
}

/** A live sign-up whose code the claim accepts, completing into a new verified user. */
function arrangeVerifiableRegistration(overrides: Partial<PendingRegistration> = {}) {
  mockRepo.findPendingRegistrationByTokenHash.mockResolvedValue(makePendingRegistration(overrides));
  mockRepo.claimPendingRegistrationAttempt.mockResolvedValue({ status: "CLAIMED" });
  mockRepo.completePendingRegistration.mockResolvedValue({
    status: "COMPLETED",
    user: { id: USER_ID, email: EMAIL, name: "Test User", tokenVersion: 0 },
  });
  mockRepo.createSession.mockResolvedValue(makeSession("created"));
}

function makeReset(overrides: Partial<PasswordReset> = {}): PasswordReset {
  return {
    id: RESET_ID,
    userId: USER_ID,
    tokenHash: hashToken(RESET_TOKEN),
    otpHash: hashOTP(VALID_OTP, "password-reset"),
    expiresAt: new Date(NOW.getTime() + 5 * MINUTE),
    attempts: 0,
    maxAttempts: 5,
    consumedAt: null,
    sentAt: new Date(NOW.getTime() - 5 * MINUTE),
    createdAt: new Date(NOW.getTime() - 5 * MINUTE),
    updatedAt: new Date(NOW.getTime() - 5 * MINUTE),
    ...overrides,
  };
}

/** Signs a refresh token as if it had been issued `ageMs` before NOW. */
function issueRefreshToken(ageMs: number): string {
  vi.setSystemTime(new Date(NOW.getTime() - ageMs));
  const token = signRefreshToken({ userId: USER_ID });
  vi.setSystemTime(NOW);
  return token;
}

// ─── Setup ───────────────────────────────────────────────────────────────────

let service: AuthService;

beforeEach(() => {
  vi.clearAllMocks();
  // Fake only Date: bcryptjs schedules its async work on real timers.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  service = new AuthService();
});

afterEach(() => {
  vi.useRealTimers();
});

// ─── refreshSession ──────────────────────────────────────────────────────────

describe("AuthService.refreshSession", () => {
  const META = { userAgent: "new-agent", ipAddress: "10.0.0.2" };

  describe("token validation", () => {
    it("rejects a malformed refresh token without touching the database", async () => {
      await expect(service.refreshSession("not-a-jwt")).rejects.toMatchObject({
        statusCode: 401,
        message: "Invalid or expired refresh token",
      });
      expect(mockRepo.findSessionByTokenHash).not.toHaveBeenCalled();
    });

    it("rejects an access token presented as a refresh token", async () => {
      const accessToken = signAccessToken({ userId: USER_ID });

      await expect(service.refreshSession(accessToken)).rejects.toMatchObject({
        statusCode: 401,
        message: "Invalid or expired refresh token",
      });
      expect(mockRepo.findSessionByTokenHash).not.toHaveBeenCalled();
    });

    it("rejects a refresh token whose JWT has expired", async () => {
      const expiredToken = issueRefreshToken(8 * DAY);

      await expect(service.refreshSession(expiredToken)).rejects.toMatchObject({
        statusCode: 401,
        message: "Invalid or expired refresh token",
      });
      expect(mockRepo.findSessionByTokenHash).not.toHaveBeenCalled();
    });
  });

  describe("session state", () => {
    it("looks the session up by the SHA-256 hash of the token and rejects an unknown session", async () => {
      const token = issueRefreshToken(MINUTE);
      mockRepo.findSessionByTokenHash.mockResolvedValue(null);

      await expect(service.refreshSession(token)).rejects.toMatchObject({
        statusCode: 401,
        message: "Invalid refresh token",
      });
      expect(mockRepo.findSessionByTokenHash).toHaveBeenCalledWith(hashToken(token));
      expect(mockRepo.rotateSession).not.toHaveBeenCalled();
    });

    it("rejects a session past its expiry without rotating", async () => {
      const token = issueRefreshToken(MINUTE);
      mockRepo.findSessionByTokenHash.mockResolvedValue(
        makeSession(hashToken(token), { expiresAt: new Date(NOW.getTime() - SECOND) }),
      );

      await expect(service.refreshSession(token)).rejects.toMatchObject({
        statusCode: 401,
        message: "Session has expired. Please log in again.",
      });
      expect(mockRepo.rotateSession).not.toHaveBeenCalled();
    });

    it("treats a session expiring exactly now as expired", async () => {
      const token = issueRefreshToken(MINUTE);
      mockRepo.findSessionByTokenHash.mockResolvedValue(
        makeSession(hashToken(token), { expiresAt: new Date(NOW) }),
      );

      await expect(service.refreshSession(token)).rejects.toMatchObject({
        statusCode: 401,
        message: "Session has expired. Please log in again.",
      });
      expect(mockRepo.rotateSession).not.toHaveBeenCalled();
    });

    it("rejects a session whose user is not email-verified", async () => {
      const token = issueRefreshToken(MINUTE);
      mockRepo.findSessionByTokenHash.mockResolvedValue(
        makeSession(hashToken(token), {}, makeUser({ isEmailVerified: false })),
      );

      await expect(service.refreshSession(token)).rejects.toMatchObject({
        statusCode: 401,
        message: "User not found or unverified",
      });
      expect(mockRepo.rotateSession).not.toHaveBeenCalled();
    });

    it("rejects a session with no associated user", async () => {
      const token = issueRefreshToken(MINUTE);
      mockRepo.findSessionByTokenHash.mockResolvedValue(makeSession(hashToken(token), {}, null));

      await expect(service.refreshSession(token)).rejects.toMatchObject({
        statusCode: 401,
        message: "User not found or unverified",
      });
      expect(mockRepo.rotateSession).not.toHaveBeenCalled();
    });
  });

  describe("a token that was already replaced", () => {
    const [FIRST_ID, SECOND_ID, THIRD_ID] = ["first-session", "second-session", "third-session"];
    const ago = (ms: number) => new Date(NOW.getTime() - ms);

    /** A session that took the place of another one, and its token. */
    function follow(
      { token, id }: { token: string; id: string },
      session: Partial<Session> & { id: string; createdAt: Date },
    ) {
      const expiresAt = new Date(session.createdAt.getTime() + 7 * DAY);
      const nextToken = signNextRefreshToken(token, { ...session, userId: USER_ID, expiresAt });
      const row = makeSession(hashToken(nextToken), { ...session, expiresAt, replacesId: id });
      return { token: nextToken, id: session.id, row };
    }

    /** The device sends the token of `first`. */
    function arrangeChain(first: Session & { user: User }, ...later: Session[]) {
      mockRepo.findSessionByTokenHash.mockResolvedValue(first);
      mockRepo.findNextSession.mockImplementation((id) =>
        Promise.resolve(later.find(({ replacesId }) => replacesId === id) ?? null),
      );
    }

    it.each([5, 60])(
      "gives every tab the same new token when they ask within a minute (%i seconds)",
      async (seconds) => {
        const token = issueRefreshToken(DAY);
        const second = follow(
          { token, id: FIRST_ID },
          { id: SECOND_ID, createdAt: ago(seconds * SECOND) },
        );
        const revokedAt = second.row.createdAt;
        arrangeChain(makeSession(hashToken(token), { id: FIRST_ID, revokedAt }), second.row);

        const result = await service.refreshSession(token, META);

        expect(result.refreshToken).toBe(second.token);
        expect(result.refreshTokenExpiresAt).toEqual(second.row.expiresAt);
        expect(verifyAccessToken(result.accessToken).userId).toBe(USER_ID);
        expect(mockRepo.rotateSession).not.toHaveBeenCalled();
        expect(mockRepo.revokeAllUserSessions).not.toHaveBeenCalled();
      },
    );

    it("keeps a device signed in that never got the answer, no matter how long ago", async () => {
      const token = issueRefreshToken(2 * DAY);
      const second = follow({ token, id: FIRST_ID }, { id: SECOND_ID, createdAt: ago(DAY) });
      arrangeChain(
        makeSession(hashToken(token), { id: FIRST_ID, revokedAt: ago(DAY) }),
        second.row,
      );
      mockRepo.rotateSession.mockResolvedValue(makeSession("third"));

      const result = await service.refreshSession(token, META);

      // The token that got lost is marked, so whoever uses it later is caught
      expect(mockRepo.rotateSession).toHaveBeenCalledWith(
        SECOND_ID,
        expect.objectContaining({ tokenHash: hashToken(result.refreshToken) }),
        { wasLost: true },
      );
      expect(result.refreshToken).not.toBe(second.token);
      expect(mockRepo.revokeAllUserSessions).not.toHaveBeenCalled();
    });

    it("gives the same answer to several tabs that come back after a lost answer", async () => {
      const token = issueRefreshToken(2 * DAY);
      const second = follow(
        { token, id: FIRST_ID },
        { id: SECOND_ID, createdAt: ago(DAY), revokedAt: ago(SECOND), lostAt: ago(SECOND) },
      );
      const third = follow(second, { id: THIRD_ID, createdAt: ago(SECOND) });
      arrangeChain(
        makeSession(hashToken(token), { id: FIRST_ID, revokedAt: ago(DAY) }),
        second.row,
        third.row,
      );

      const result = await service.refreshSession(token, META);

      expect(result.refreshToken).toBe(third.token);
      expect(mockRepo.rotateSession).not.toHaveBeenCalled();
    });

    it("signs out every device if someone else has used the new token already", async () => {
      const token = issueRefreshToken(2 * DAY);
      const second = follow(
        { token, id: FIRST_ID },
        { id: SECOND_ID, createdAt: ago(DAY), revokedAt: ago(5 * MINUTE) },
      );
      const third = follow(second, { id: THIRD_ID, createdAt: ago(5 * MINUTE) });
      arrangeChain(
        makeSession(hashToken(token), { id: FIRST_ID, revokedAt: ago(DAY) }),
        second.row,
        third.row,
      );

      const result = service.refreshSession(token);

      await expect(result).rejects.toBeInstanceOf(RefreshSessionError);
      await expect(result).rejects.toThrow("Refresh token reuse detected");
      expect(mockRepo.revokeAllUserSessions).toHaveBeenCalledExactlyOnceWith(USER_ID);
      expect(mockRepo.rotateSession).not.toHaveBeenCalled();
    });

    it("signs out every device if a token turns up that its device never received", async () => {
      const token = issueRefreshToken(DAY);
      arrangeChain(makeSession(hashToken(token), { revokedAt: ago(SECOND), lostAt: ago(SECOND) }));

      await expect(service.refreshSession(token)).rejects.toThrow("Refresh token reuse detected");
      expect(mockRepo.revokeAllUserSessions).toHaveBeenCalledExactlyOnceWith(USER_ID);
    });

    it("refuses a replaced token that leads nowhere, without an alarm", async () => {
      const token = issueRefreshToken(DAY);
      arrangeChain(makeSession(hashToken(token), { revokedAt: ago(DAY) }));

      await expect(service.refreshSession(token)).rejects.toThrow("Invalid refresh token");
      expect(mockRepo.revokeAllUserSessions).not.toHaveBeenCalled();
    });
  });

  describe("successful rotation", () => {
    it("rotates the session and returns a fresh, verifiable access/refresh token pair", async () => {
      const oldToken = issueRefreshToken(MINUTE);
      mockRepo.findSessionByTokenHash.mockResolvedValue(makeSession(hashToken(oldToken)));
      mockRepo.rotateSession.mockResolvedValue(makeSession("new-hash"));

      const result = await service.refreshSession(oldToken, META);

      expect(verifyAccessToken(result.accessToken).userId).toBe(USER_ID);
      expect(verifyRefreshToken(result.refreshToken).userId).toBe(USER_ID);
      expect(result.refreshToken).not.toBe(oldToken);

      expect(mockRepo.rotateSession).toHaveBeenCalledTimes(1);
      expect(mockRepo.rotateSession).toHaveBeenCalledWith(
        SESSION_ID,
        {
          userId: USER_ID,
          tokenHash: hashToken(result.refreshToken),
          userAgent: META.userAgent,
          ipAddress: META.ipAddress,
          createdAt: NOW,
          expiresAt: new Date(NOW.getTime() + 7 * DAY),
        },
        { wasLost: false },
      );
      expect(mockRepo.revokeAllUserSessions).not.toHaveBeenCalled();
    });

    it("persists only the hash of the new refresh token, never the raw token", async () => {
      const oldToken = issueRefreshToken(MINUTE);
      mockRepo.findSessionByTokenHash.mockResolvedValue(makeSession(hashToken(oldToken)));
      mockRepo.rotateSession.mockResolvedValue(makeSession("new-hash"));

      const result = await service.refreshSession(oldToken, META);

      const [, persisted] = mockRepo.rotateSession.mock.calls[0];
      expect(persisted.tokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(persisted.tokenHash).not.toBe(result.refreshToken);
      expect(JSON.stringify(mockRepo.rotateSession.mock.calls)).not.toContain(result.refreshToken);
    });

    it("issues a distinct token with a new jti even when rotating in the same second it was issued", async () => {
      const oldToken = issueRefreshToken(0);
      mockRepo.findSessionByTokenHash.mockResolvedValue(makeSession(hashToken(oldToken)));
      mockRepo.rotateSession.mockResolvedValue(makeSession("new-hash"));

      const result = await service.refreshSession(oldToken, META);

      const oldClaims = jwt.decode(oldToken) as jwt.JwtPayload;
      const newClaims = jwt.decode(result.refreshToken) as jwt.JwtPayload;
      expect(newClaims.iat).toBe(oldClaims.iat);
      expect(newClaims.jti).toEqual(expect.any(String));
      expect(newClaims.jti).not.toBe(oldClaims.jti);
      expect(result.refreshToken).not.toBe(oldToken);

      const [, persisted] = mockRepo.rotateSession.mock.calls[0];
      expect(persisted.tokenHash).toBe(hashToken(result.refreshToken));
      expect(persisted.tokenHash).not.toBe(hashToken(oldToken));
    });

    it("gives the answer of the other request if that one was a moment faster", async () => {
      const oldToken = issueRefreshToken(MINUTE);
      const expiresAt = new Date(NOW.getTime() + 7 * DAY);
      const winner = { userId: USER_ID, createdAt: NOW, expiresAt };
      const winnersToken = signNextRefreshToken(oldToken, winner);
      mockRepo.findSessionByTokenHash
        .mockResolvedValueOnce(makeSession(hashToken(oldToken)))
        .mockResolvedValueOnce(makeSession(hashToken(oldToken), { revokedAt: NOW }));
      mockRepo.rotateSession.mockResolvedValueOnce(null);
      mockRepo.findNextSession.mockResolvedValue(
        makeSession(hashToken(winnersToken), { ...winner, id: "winner", replacesId: SESSION_ID }),
      );

      const result = await service.refreshSession(oldToken, META);

      expect(result.refreshToken).toBe(winnersToken);
      expect(mockRepo.revokeAllUserSessions).not.toHaveBeenCalled();
    });

    it("asks to try again if the session keeps changing, and does not sign out", async () => {
      const oldToken = issueRefreshToken(MINUTE);
      mockRepo.findSessionByTokenHash.mockResolvedValue(makeSession(hashToken(oldToken)));
      mockRepo.rotateSession.mockResolvedValue(null);

      await expect(service.refreshSession(oldToken, META)).rejects.toBeInstanceOf(
        ServiceUnavailableError,
      );
      expect(mockRepo.rotateSession).toHaveBeenCalledTimes(3);
    });
  });
});

// ─── login ───────────────────────────────────────────────────────────────────

describe("AuthService.login — refresh token issuance", () => {
  const PASSWORD = "correct-password";
  const META = { userAgent: "agent", ipAddress: "10.0.0.3" };
  let realHash: string;

  beforeEach(async () => {
    realHash ??= await hashPassword(PASSWORD);
    mockRepo.findUserByEmail.mockResolvedValue(makeUser({ passwordHash: realHash }));
    mockRepo.createSession.mockResolvedValue(makeSession("created"));
  });

  it("issues distinct refresh tokens with distinct jtis for two logins in the same second", async () => {
    const first = await service.login({ email: EMAIL, password: PASSWORD }, META);
    const second = await service.login({ email: EMAIL, password: PASSWORD }, META);

    const a = jwt.decode(first.refreshToken) as jwt.JwtPayload;
    const b = jwt.decode(second.refreshToken) as jwt.JwtPayload;
    expect(a.iat).toBe(b.iat);
    expect(a.jti).toEqual(expect.any(String));
    expect(b.jti).toEqual(expect.any(String));
    expect(a.jti).not.toBe(b.jti);
    expect(first.refreshToken).not.toBe(second.refreshToken);

    expect(verifyRefreshToken(first.refreshToken)).toEqual({ userId: USER_ID });
    expect(verifyRefreshToken(second.refreshToken)).toEqual({ userId: USER_ID });

    const [firstSession] = mockRepo.createSession.mock.calls[0];
    const [secondSession] = mockRepo.createSession.mock.calls[1];
    expect(firstSession.tokenHash).not.toBe(secondSession.tokenHash);
  });

  it("persists only the SHA-256 hash of the login refresh token, never the raw token", async () => {
    const result = await service.login({ email: EMAIL, password: PASSWORD }, META);

    expect(mockRepo.createSession).toHaveBeenCalledTimes(1);
    const [persisted] = mockRepo.createSession.mock.calls[0];
    expect(persisted).toEqual({
      userId: USER_ID,
      tokenHash: hashToken(result.refreshToken),
      userAgent: META.userAgent,
      ipAddress: META.ipAddress,
      expiresAt: new Date(NOW.getTime() + 7 * DAY),
    });
    expect(persisted.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(mockRepo.createSession.mock.calls)).not.toContain(result.refreshToken);
  });

  it("keeps the access token unchanged: userId claim, no jti", async () => {
    const result = await service.login({ email: EMAIL, password: PASSWORD }, META);

    const claims = jwt.decode(result.accessToken) as jwt.JwtPayload;
    expect(verifyAccessToken(result.accessToken).userId).toBe(USER_ID);
    expect(claims.jti).toBeUndefined();
  });

  it("does not sign in if the password was changed right after it was checked", async () => {
    mockRepo.createSession.mockResolvedValue(null);

    await expect(service.login({ email: EMAIL, password: PASSWORD }, META)).rejects.toMatchObject({
      statusCode: 401,
      message: "Your password was just changed. Please sign in again.",
    });
    expect(mockRepo.createSession.mock.calls[0][1]).toBe(realHash);
  });
});

// ─── register (pending sign-up) ──────────────────────────────────────────────

describe("AuthService.register — pending sign-up", () => {
  const PASSWORD = "a-strong-password";

  it("stores a pending sign-up and returns the token with server-side countdowns", async () => {
    arrangeCreatedRegistration();

    const result = await service.register({ email: EMAIL, password: PASSWORD, name: "Test User" });

    expect(result).toEqual({
      registrationToken: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      email: EMAIL,
      codeExpiresInSeconds: 600,
      resendAvailableInSeconds: 60,
    });

    expect(mockRepo.createPendingRegistration).toHaveBeenCalledTimes(1);
    const [persisted] = mockRepo.createPendingRegistration.mock.calls[0];
    expect(persisted.email).toBe(EMAIL);
    expect(persisted.name).toBe("Test User");
    // Only hashes are stored: the token's SHA-256 and a bcrypt hash of the password
    expect(persisted.tokenHash).toBe(hashToken(result.registrationToken));
    expect(JSON.stringify(persisted)).not.toContain(result.registrationToken);
    await expect(comparePassword(PASSWORD, persisted.passwordHash)).resolves.toBe(true);
  });

  it("emails the exact code whose hash was stored, after the write", async () => {
    arrangeCreatedRegistration();

    await service.register({ email: EMAIL, password: PASSWORD });

    expect(mockEmail.sendVerificationOTP).toHaveBeenCalledTimes(1);
    const [to, sentOtp] = mockEmail.sendVerificationOTP.mock.calls[0];
    expect(to).toBe(EMAIL);
    expect(sentOtp).toMatch(/^\d{6}$/);
    expect(mockRepo.createPendingRegistration.mock.calls[0][0].otpHash).toBe(
      hashOTP(sentOtp, "email-verification"),
    );
    expect(mockRepo.createPendingRegistration.mock.invocationCallOrder[0]).toBeLessThan(
      mockEmail.sendVerificationOTP.mock.invocationCallOrder[0],
    );
  });

  it("issues a different token for every sign-up", async () => {
    arrangeCreatedRegistration();

    const first = await service.register({ email: EMAIL, password: PASSWORD });
    const second = await service.register({ email: EMAIL, password: PASSWORD });

    expect(first.registrationToken).not.toBe(second.registrationToken);
  });

  it("rejects a verified account with 409 before any hashing or write", async () => {
    mockRepo.findUserByEmail.mockResolvedValue(makeUser({ isEmailVerified: true }));

    const result = service.register({ email: EMAIL, password: PASSWORD });

    await expect(result).rejects.toBeInstanceOf(ConflictError);
    await expect(result).rejects.toMatchObject({
      statusCode: 409,
      message: "An account with this email already exists",
    });
    expect(mockRepo.createPendingRegistration).not.toHaveBeenCalled();
    expect(mockEmail.sendVerificationOTP).not.toHaveBeenCalled();
  });

  it("rejects with 409 when the repository finds a verified account under the lock", async () => {
    mockRepo.findUserByEmail.mockResolvedValue(null);
    mockRepo.createPendingRegistration.mockResolvedValue({ status: "ACCOUNT_EXISTS" });

    await expect(service.register({ email: EMAIL, password: PASSWORD })).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect(mockEmail.sendVerificationOTP).not.toHaveBeenCalled();
  });

  it("does not block on an old unverified account: a new sign-up is started", async () => {
    mockRepo.findUserByEmail.mockResolvedValue(
      makeUser({ isEmailVerified: false, verifiedAt: null }),
    );
    mockRepo.createPendingRegistration.mockResolvedValue({
      status: "CREATED",
      registration: { id: REGISTRATION_ID, email: EMAIL, name: null },
      resendAfterMs: MINUTE,
    });

    await expect(service.register({ email: EMAIL, password: PASSWORD })).resolves.toMatchObject({
      email: EMAIL,
    });
    expect(mockEmail.sendVerificationOTP).toHaveBeenCalledTimes(1);
  });

  it("answers 429 with Retry-After while a code for this email was just sent, and sends nothing", async () => {
    mockRepo.findUserByEmail.mockResolvedValue(null);
    mockRepo.createPendingRegistration.mockResolvedValue({
      status: "COOLDOWN",
      retryAfterMs: 41_500,
    });

    const result = service.register({ email: EMAIL, password: PASSWORD });

    await expect(result).rejects.toBeInstanceOf(TooManyRequestsError);
    await expect(result).rejects.toMatchObject({ statusCode: 429, retryAfterSeconds: 42 });
    expect(mockEmail.sendVerificationOTP).not.toHaveBeenCalled();
  });
});

// ─── resendVerification (new code for a pending sign-up) ─────────────────────

describe("AuthService.resendVerification", () => {
  const input = { registrationToken: REGISTRATION_TOKEN };

  it("rotates the code of the sign-up behind the token's hash and emails that exact code", async () => {
    arrangeRotatedCode();

    const result = await service.resendVerification(input);

    expect(result).toEqual({ codeExpiresInSeconds: 600, resendAvailableInSeconds: 60 });
    expect(mockRepo.rotatePendingRegistrationCode).toHaveBeenCalledTimes(1);
    const [tokenHash, otpHash] = mockRepo.rotatePendingRegistrationCode.mock.calls[0];
    expect(tokenHash).toBe(hashToken(REGISTRATION_TOKEN));

    expect(mockEmail.sendVerificationOTP).toHaveBeenCalledTimes(1);
    const [to, sentOtp] = mockEmail.sendVerificationOTP.mock.calls[0];
    expect(to).toBe(EMAIL);
    expect(otpHash).toBe(hashOTP(sentOtp, "email-verification"));
  });

  it("reports the real remaining time when the new code is capped by the sign-up's own expiry", async () => {
    arrangeRotatedCode(new Date(NOW.getTime() + 3 * MINUTE + 200));

    const result = await service.resendVerification(input);

    expect(result.codeExpiresInSeconds).toBe(181);
  });

  it("answers 404 when there is no live sign-up behind the token, and sends nothing", async () => {
    mockRepo.rotatePendingRegistrationCode.mockResolvedValue({ status: "NOT_FOUND" });

    const result = service.resendVerification(input);

    await expect(result).rejects.toBeInstanceOf(NotFoundError);
    await expect(result).rejects.toMatchObject({
      statusCode: 404,
      message: expect.stringContaining("register again"),
    });
    expect(mockEmail.sendVerificationOTP).not.toHaveBeenCalled();
  });

  it("answers 429 until the locked code expires, and sends nothing", async () => {
    mockRepo.rotatePendingRegistrationCode.mockResolvedValue({
      status: "LOCKED",
      retryAfterMs: 4 * MINUTE,
    });

    const result = service.resendVerification(input);

    await expect(result).rejects.toMatchObject({ statusCode: 429, retryAfterSeconds: 240 });
    await expect(result).rejects.toMatchObject({
      message: expect.stringContaining("Too many failed attempts"),
    });
    expect(mockEmail.sendVerificationOTP).not.toHaveBeenCalled();
  });

  it("answers 429 with Retry-After within the resend cooldown (SEC-01), and sends nothing", async () => {
    mockRepo.rotatePendingRegistrationCode.mockResolvedValue({
      status: "COOLDOWN",
      retryAfterMs: 30 * SECOND,
    });

    await expect(service.resendVerification(input)).rejects.toMatchObject({
      statusCode: 429,
      retryAfterSeconds: 30,
    });
    expect(mockEmail.sendVerificationOTP).not.toHaveBeenCalled();
  });
});

describe("AuthService.forgotPassword", () => {
  it("emails the exact code whose hash was saved, together with the hash of the token", async () => {
    mockRepo.findUserByEmail.mockResolvedValue(makeUser());
    mockRepo.createPasswordReset.mockResolvedValue({ isNewCode: true });

    const { resetToken } = await service.forgotPassword({ email: EMAIL });

    expect(mockEmail.sendPasswordResetOTP).toHaveBeenCalledTimes(1);
    const sentOtp = mockEmail.sendPasswordResetOTP.mock.calls[0][2];
    expect(mockRepo.createPasswordReset).toHaveBeenCalledExactlyOnceWith(USER_ID, {
      tokenHash: hashToken(resetToken),
      otpHash: hashOTP(sentOtp, "password-reset"),
    });
  });

  it("sends no email while the last code is still fresh", async () => {
    mockRepo.findUserByEmail.mockResolvedValue(makeUser());
    mockRepo.createPasswordReset.mockResolvedValue({ isNewCode: false });

    await service.forgotPassword({ email: EMAIL });

    expect(mockEmail.sendPasswordResetOTP).not.toHaveBeenCalled();
  });

  it("gives an unknown email the same kind of answer, and saves and sends nothing", async () => {
    mockRepo.findUserByEmail.mockResolvedValue(null);

    await expect(service.forgotPassword({ email: EMAIL })).resolves.toEqual({
      message: "If an account exists with this email, we have sent password reset instructions.",
      resetToken: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
    });
    expect(mockRepo.createPasswordReset).not.toHaveBeenCalled();
    expect(mockEmail.sendPasswordResetOTP).not.toHaveBeenCalled();
  });
});

// ─── verifyEmail ─────────────────────────────────────────────────────────────

describe("AuthService.verifyEmail — completes the sign-up and signs in", () => {
  const input = { registrationToken: REGISTRATION_TOKEN, otp: VALID_OTP };
  const META = { userAgent: "agent", ipAddress: "10.0.0.4" };

  it("answers 404 for a token with no sign-up behind it, without claiming anything", async () => {
    mockRepo.findPendingRegistrationByTokenHash.mockResolvedValue(null);

    const result = service.verifyEmail(input);

    await expect(result).rejects.toBeInstanceOf(NotFoundError);
    await expect(result).rejects.toMatchObject({ statusCode: 404 });
    expect(mockRepo.findPendingRegistrationByTokenHash).toHaveBeenCalledWith(
      hashToken(REGISTRATION_TOKEN),
    );
    expect(mockRepo.claimPendingRegistrationAttempt).not.toHaveBeenCalled();
    expect(mockRepo.completePendingRegistration).not.toHaveBeenCalled();
  });

  it("answers 404 for an expired sign-up (24-hour window over), without claiming anything", async () => {
    mockRepo.findPendingRegistrationByTokenHash.mockResolvedValue(
      makePendingRegistration({ expiresAt: NOW }),
    );

    await expect(service.verifyEmail(input)).rejects.toMatchObject({ statusCode: 404 });
    expect(mockRepo.claimPendingRegistrationAttempt).not.toHaveBeenCalled();
  });

  it("claims an attempt before rejecting an incorrect code", async () => {
    arrangeVerifiableRegistration({ attempts: 2 });

    await expect(
      service.verifyEmail({ registrationToken: REGISTRATION_TOKEN, otp: WRONG_OTP }),
    ).rejects.toMatchObject({ statusCode: 400, message: "Invalid verification code" });
    expect(mockRepo.claimPendingRegistrationAttempt).toHaveBeenCalledTimes(1);
    expect(mockRepo.claimPendingRegistrationAttempt).toHaveBeenCalledWith(REGISTRATION_ID);
    expect(mockRepo.completePendingRegistration).not.toHaveBeenCalled();
    expect(mockRepo.createSession).not.toHaveBeenCalled();
  });

  it.each([
    ["EXHAUSTED", "Too many failed attempts"],
    ["EXPIRED", "expired. Please request a new one"],
  ] as const)(
    "rejects even a correct code with 400 when the attempt claim reports %s",
    async (status, expectedMessage) => {
      arrangeVerifiableRegistration();
      mockRepo.claimPendingRegistrationAttempt.mockResolvedValue({ status });

      await expect(service.verifyEmail(input)).rejects.toMatchObject({
        statusCode: 400,
        message: expect.stringContaining(expectedMessage),
      });
      expect(mockRepo.completePendingRegistration).not.toHaveBeenCalled();
    },
  );

  it("answers 404 when the sign-up expired or vanished between lookup and claim", async () => {
    arrangeVerifiableRegistration();
    mockRepo.claimPendingRegistrationAttempt.mockResolvedValue({ status: "NOT_FOUND" });

    await expect(service.verifyEmail(input)).rejects.toMatchObject({ statusCode: 404 });
    expect(mockRepo.completePendingRegistration).not.toHaveBeenCalled();
  });

  it("treats the atomic claim as authoritative over a stale in-memory attempt count", async () => {
    // Snapshot says 0 attempts used, but concurrent requests exhausted the budget.
    arrangeVerifiableRegistration({ attempts: 0 });
    mockRepo.claimPendingRegistrationAttempt.mockResolvedValue({ status: "EXHAUSTED" });

    await expect(service.verifyEmail(input)).rejects.toMatchObject({
      message: expect.stringContaining("Too many failed attempts"),
    });
    expect(mockRepo.completePendingRegistration).not.toHaveBeenCalled();
  });

  it("claims first, completes with the stored code hash, then signs the new user in", async () => {
    arrangeVerifiableRegistration({ attempts: 4, maxAttempts: 5 });

    const result = await service.verifyEmail(input, META);

    expect(mockRepo.completePendingRegistration).toHaveBeenCalledTimes(1);
    expect(mockRepo.completePendingRegistration).toHaveBeenCalledWith(
      REGISTRATION_ID,
      hashOTP(VALID_OTP, "email-verification"),
    );
    expect(mockRepo.claimPendingRegistrationAttempt.mock.invocationCallOrder[0]).toBeLessThan(
      mockRepo.completePendingRegistration.mock.invocationCallOrder[0],
    );

    // Same result as login: tokens for the new user, and one persisted session
    expect(result.user).toEqual({ id: USER_ID, email: EMAIL, name: "Test User" });
    expect(verifyAccessToken(result.accessToken).userId).toBe(USER_ID);
    expect(verifyRefreshToken(result.refreshToken)).toEqual({ userId: USER_ID });
    expect(result.refreshTokenExpiresAt).toEqual(new Date(NOW.getTime() + 7 * DAY));

    expect(mockRepo.createSession).toHaveBeenCalledTimes(1);
    expect(mockRepo.createSession.mock.calls[0][0]).toEqual({
      userId: USER_ID,
      tokenHash: hashToken(result.refreshToken),
      userAgent: META.userAgent,
      ipAddress: META.ipAddress,
      expiresAt: result.refreshTokenExpiresAt,
    });
    expect(mockEmail.sendVerificationOTP).not.toHaveBeenCalled();
  });

  it("signs the access token with the completed user's tokenVersion (upgraded legacy account)", async () => {
    arrangeVerifiableRegistration();
    mockRepo.completePendingRegistration.mockResolvedValue({
      status: "COMPLETED",
      user: { id: USER_ID, email: EMAIL, name: "Test User", tokenVersion: 3 },
    });

    const result = await service.verifyEmail(input);

    expect(verifyAccessToken(result.accessToken).tv).toBe(3);
  });

  it("rejects with 400 when the code was rotated or the sign-up completed concurrently", async () => {
    arrangeVerifiableRegistration();
    mockRepo.completePendingRegistration.mockResolvedValue({ status: "CODE_UNAVAILABLE" });

    const result = service.verifyEmail(input);
    await expect(result).rejects.toBeInstanceOf(BadRequestError);
    await expect(result).rejects.toMatchObject({
      message: expect.stringContaining("already been used"),
    });
    expect(mockRepo.createSession).not.toHaveBeenCalled();
  });

  it("rejects with 409 when another sign-up for the email created the account first", async () => {
    arrangeVerifiableRegistration();
    mockRepo.completePendingRegistration.mockResolvedValue({ status: "ACCOUNT_EXISTS" });

    const result = service.verifyEmail(input);
    await expect(result).rejects.toBeInstanceOf(ConflictError);
    await expect(result).rejects.toMatchObject({ statusCode: 409 });
    expect(mockRepo.createSession).not.toHaveBeenCalled();
  });
});

// ─── resetPassword ───────────────────────────────────────────────────────────

describe("AuthService.resetPassword", () => {
  const input = { resetToken: RESET_TOKEN, otp: VALID_OTP, newPassword: NEW_PASSWORD };
  const REFUSED = { statusCode: 400, message: RESET_CODE_REFUSED_MESSAGE };

  beforeEach(() => {
    mockRepo.findPasswordResetByTokenHash.mockResolvedValue(makeReset());
    mockRepo.claimPasswordResetAttempt.mockResolvedValue(true);
    mockRepo.completePasswordReset.mockResolvedValue(true);
  });

  it("sets the new password, and stores only its hash", async () => {
    await expect(service.resetPassword(input)).resolves.toEqual({
      message: "Password reset successfully. Please log in again.",
    });

    expect(mockRepo.findPasswordResetByTokenHash).toHaveBeenCalledWith(hashToken(RESET_TOKEN));
    const [reset, storedHash] = mockRepo.completePasswordReset.mock.calls[0];
    expect(reset).toMatchObject({ id: RESET_ID, userId: USER_ID });
    expect(await comparePassword(NEW_PASSWORD, storedHash)).toBe(true);
  });

  // The same answer every time, so nobody can find out whether an email has an account
  it("refuses a token that belongs to no request", async () => {
    mockRepo.findPasswordResetByTokenHash.mockResolvedValue(null);

    await expect(service.resetPassword(input)).rejects.toMatchObject(REFUSED);
    expect(mockRepo.claimPasswordResetAttempt).not.toHaveBeenCalled();
  });

  it("refuses the correct code when there are no guesses left", async () => {
    mockRepo.claimPasswordResetAttempt.mockResolvedValue(false);

    await expect(service.resetPassword(input)).rejects.toMatchObject(REFUSED);
    expect(mockRepo.completePasswordReset).not.toHaveBeenCalled();
  });

  it("counts a wrong code as a guess, and leaves the password alone", async () => {
    await expect(service.resetPassword({ ...input, otp: WRONG_OTP })).rejects.toMatchObject(
      REFUSED,
    );
    expect(mockRepo.claimPasswordResetAttempt).toHaveBeenCalledTimes(1);
    expect(mockRepo.completePasswordReset).not.toHaveBeenCalled();
  });

  it("refuses a code that was used in another browser at the same moment", async () => {
    mockRepo.completePasswordReset.mockResolvedValue(false);

    await expect(service.resetPassword(input)).rejects.toMatchObject(REFUSED);
  });
});

// ─── SEC-04: access-token version ────────────────────────────────────────────

describe("AuthService — access-token revocation (SEC-04)", () => {
  const CURRENT_PASSWORD = "current-password";

  it("login signs the access token with the user's current tokenVersion", async () => {
    mockRepo.findUserByEmail.mockResolvedValue(
      makeUser({ passwordHash: await hashPassword(CURRENT_PASSWORD), tokenVersion: 3 }),
    );
    mockRepo.createSession.mockResolvedValue(makeSession("created"));

    const result = await service.login({ email: EMAIL, password: CURRENT_PASSWORD });

    expect(verifyAccessToken(result.accessToken).tv).toBe(3);
  });

  it("refresh signs the new access token with the session user's current tokenVersion", async () => {
    const oldToken = issueRefreshToken(MINUTE);
    mockRepo.findSessionByTokenHash.mockResolvedValue(
      makeSession(hashToken(oldToken), {}, makeUser({ tokenVersion: 5 })),
    );
    mockRepo.rotateSession.mockResolvedValue(makeSession("rotated"));

    const result = await service.refreshSession(oldToken);

    expect(verifyAccessToken(result.accessToken).tv).toBe(5);
  });

  describe("changePassword", () => {
    beforeEach(async () => {
      mockRepo.findUserPasswordHashById.mockResolvedValue({
        id: USER_ID,
        passwordHash: await hashPassword(CURRENT_PASSWORD),
      });
      mockRepo.updatePasswordAndRevokeSessions.mockResolvedValue(undefined);
    });

    it("updates the password and revokes sessions in one repository call", async () => {
      await expect(
        service.changePassword(USER_ID, {
          currentPassword: CURRENT_PASSWORD,
          newPassword: NEW_PASSWORD,
        }),
      ).resolves.toEqual({
        message: "Password changed successfully. Please log in again with your new password.",
      });

      expect(mockRepo.updatePasswordAndRevokeSessions).toHaveBeenCalledTimes(1);
    });

    it("revokes nothing when the current password is wrong", async () => {
      await expect(
        service.changePassword(USER_ID, { currentPassword: "wrong", newPassword: NEW_PASSWORD }),
      ).rejects.toBeInstanceOf(BadRequestError);

      expect(mockRepo.updatePasswordAndRevokeSessions).not.toHaveBeenCalled();
    });

    it("reports a failure when the revoking transaction fails", async () => {
      mockRepo.updatePasswordAndRevokeSessions.mockRejectedValueOnce(new Error("tx rolled back"));

      await expect(
        service.changePassword(USER_ID, {
          currentPassword: CURRENT_PASSWORD,
          newPassword: NEW_PASSWORD,
        }),
      ).rejects.toThrow("tx rolled back");
    });
  });

  it("ordinary logout signs out only that device", async () => {
    const token = issueRefreshToken(MINUTE);

    await service.logout(token);

    expect(mockRepo.endDeviceSessions).toHaveBeenCalledWith(hashToken(token));
    expect(mockRepo.revokeAllUserSessions).not.toHaveBeenCalled();
    expect(mockRepo.updatePasswordAndRevokeSessions).not.toHaveBeenCalled();
  });
});

// ─── REL-01: best-effort email delivery after commit ─────────────────────────

describe("AuthService — best-effort email delivery (REL-01)", () => {
  const PASSWORD = "a-strong-password";
  const FORGOT_ANSWER = {
    message: "If an account exists with this email, we have sent password reset instructions.",
    resetToken: expect.any(String),
  };

  /** An SMTP-style failure whose message/response contain data that must never be logged. */
  function smtpError(otpHint: string) {
    return Object.assign(new Error(`550 rejected for ${EMAIL} (code ${otpHint})`), {
      code: "EENVELOPE",
      responseCode: 550,
      command: "RCPT TO",
      response: `550 5.1.1 <${EMAIL}> unknown; body <html>${otpHint}</html>`,
    });
  }

  let errorLog: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    errorLog = vi.spyOn(logger, "error").mockImplementation(() => undefined as never);
  });

  afterEach(() => {
    errorLog.mockRestore();
  });

  describe("register", () => {
    it("returns the registration token even when the verification email is rejected", async () => {
      arrangeCreatedRegistration();
      mockEmail.sendVerificationOTP.mockRejectedValueOnce(smtpError("000000"));

      await expect(service.register({ email: EMAIL, password: PASSWORD })).resolves.toMatchObject({
        registrationToken: expect.any(String),
        email: EMAIL,
      });
      expect(mockRepo.createPendingRegistration).toHaveBeenCalledTimes(1);
      await vi.waitFor(() => expect(errorLog).toHaveBeenCalledTimes(1));
    });

    it("does not wait for a send that never settles", async () => {
      arrangeCreatedRegistration();
      mockEmail.sendVerificationOTP.mockReturnValueOnce(new Promise<void>(() => {}));

      await expect(service.register({ email: EMAIL, password: PASSWORD })).resolves.toMatchObject({
        email: EMAIL,
      });
      expect(mockEmail.sendVerificationOTP).toHaveBeenCalledTimes(1);
    });

    it("propagates a database failure and sends no email", async () => {
      mockRepo.findUserByEmail.mockResolvedValue(null);
      mockRepo.createPendingRegistration.mockRejectedValue(new Error("db down"));

      await expect(service.register({ email: EMAIL, password: PASSWORD })).rejects.toThrow(
        "db down",
      );
      expect(mockEmail.sendVerificationOTP).not.toHaveBeenCalled();
    });

    it("logs a failed send against the sign-up id: there is no user yet", async () => {
      arrangeCreatedRegistration();
      mockEmail.sendVerificationOTP.mockRejectedValueOnce(smtpError("555555"));

      await service.register({ email: EMAIL, password: PASSWORD });
      await vi.waitFor(() => expect(errorLog).toHaveBeenCalledTimes(1));

      const [fields] = errorLog.mock.calls[0] as [Record<string, unknown>, string];
      expect(fields).toEqual({
        operation: "VERIFICATION_OTP",
        registrationId: REGISTRATION_ID,
        error: { name: "Error", code: "EENVELOPE", responseCode: 550, command: "RCPT TO" },
      });
      expect(JSON.stringify(errorLog.mock.calls)).not.toContain(EMAIL);
    });
  });

  describe("resendVerification", () => {
    const input = { registrationToken: REGISTRATION_TOKEN };

    it("returns the new countdowns when delivery is rejected", async () => {
      arrangeRotatedCode();
      mockEmail.sendVerificationOTP.mockRejectedValueOnce(smtpError("111111"));

      await expect(service.resendVerification(input)).resolves.toEqual({
        codeExpiresInSeconds: 600,
        resendAvailableInSeconds: 60,
      });
      await vi.waitFor(() => expect(errorLog).toHaveBeenCalledTimes(1));
    });

    it("does not wait for a send that never settles", async () => {
      arrangeRotatedCode();
      mockEmail.sendVerificationOTP.mockReturnValueOnce(new Promise<void>(() => {}));

      await expect(service.resendVerification(input)).resolves.toBeDefined();
    });

    it("propagates a rotation database failure and sends no email", async () => {
      mockRepo.rotatePendingRegistrationCode.mockRejectedValue(new Error("lock timeout"));

      await expect(service.resendVerification(input)).rejects.toThrow("lock timeout");
      expect(mockEmail.sendVerificationOTP).not.toHaveBeenCalled();
    });
  });

  describe("forgotPassword", () => {
    beforeEach(() => {
      mockRepo.findUserByEmail.mockResolvedValue(makeUser());
      mockRepo.createPasswordReset.mockResolvedValue({ isNewCode: true });
    });

    it("gives the normal answer when delivery is rejected", async () => {
      mockEmail.sendPasswordResetOTP.mockRejectedValueOnce(smtpError("222222"));

      await expect(service.forgotPassword({ email: EMAIL })).resolves.toEqual(FORGOT_ANSWER);
      await vi.waitFor(() => expect(errorLog).toHaveBeenCalledTimes(1));
    });

    it("does not wait for a send that never settles", async () => {
      mockEmail.sendPasswordResetOTP.mockReturnValueOnce(new Promise<void>(() => {}));

      await expect(service.forgotPassword({ email: EMAIL })).resolves.toEqual(FORGOT_ANSWER);
    });

    it("propagates a database failure and sends no email", async () => {
      mockRepo.createPasswordReset.mockRejectedValue(new Error("lock timeout"));

      await expect(service.forgotPassword({ email: EMAIL })).rejects.toThrow("lock timeout");
      expect(mockEmail.sendPasswordResetOTP).not.toHaveBeenCalled();
    });
  });

  describe("failure logging", () => {
    it("logs only operation, userId and safe error fields — never the OTP, recipient, body or credentials", async () => {
      mockRepo.findUserByEmail.mockResolvedValue(makeUser());
      mockRepo.createPasswordReset.mockResolvedValue({ isNewCode: true });
      mockEmail.sendPasswordResetOTP.mockImplementationOnce(async (_to, _name, otp) => {
        throw smtpError(otp);
      });

      await service.forgotPassword({ email: EMAIL });
      await vi.waitFor(() => expect(errorLog).toHaveBeenCalledTimes(1));

      const sentOtp = mockEmail.sendPasswordResetOTP.mock.calls[0][2];
      const [fields, message] = errorLog.mock.calls[0] as [Record<string, unknown>, string];
      expect(fields).toEqual({
        operation: "PASSWORD_RESET_OTP",
        userId: USER_ID,
        error: { name: "Error", code: "EENVELOPE", responseCode: 550, command: "RCPT TO" },
      });
      expect(message).toBe("Email delivery failed after a committed operation");

      const logged = JSON.stringify(errorLog.mock.calls);
      expect(logged).not.toContain(sentOtp);
      expect(logged).not.toContain(EMAIL);
      expect(logged).not.toContain("<html>");
      expect(logged).not.toContain(env.MAIL_PASS);
    });

    it("also contains a send function that throws synchronously", async () => {
      arrangeRotatedCode();
      mockEmail.sendVerificationOTP.mockImplementationOnce(() => {
        throw smtpError("444444");
      });

      await expect(
        service.resendVerification({ registrationToken: REGISTRATION_TOKEN }),
      ).resolves.toBeDefined();
      expect(errorLog).toHaveBeenCalledTimes(1);
    });
  });
});

// ─── SEC-05: 72-byte bcrypt limit, legacy long passwords ─────────────────────

describe("AuthService — bcrypt 72-byte limit (SEC-05)", () => {
  /** 91 UTF-8 bytes: longer than bcrypt's limit, as some pre-SEC-05 accounts may be. */
  const LEGACY_LONG_PASSWORD = "k".repeat(72) + "-legacy-long-suffix";
  const TOO_LONG_NEW_PASSWORD = "n".repeat(73);
  let legacyHash: string;

  beforeEach(async () => {
    // Created the way accounts were hashed before SEC-05 (no length check)
    legacyHash ??= await bcrypt.hash(LEGACY_LONG_PASSWORD, 10);
  });

  it("an existing account with a legacy long password can still log in", async () => {
    mockRepo.findUserByEmail.mockResolvedValue(makeUser({ passwordHash: legacyHash }));
    mockRepo.createSession.mockResolvedValue(makeSession("created"));

    const result = await service.login({ email: EMAIL, password: LEGACY_LONG_PASSWORD });

    expect(verifyAccessToken(result.accessToken).userId).toBe(USER_ID);
    expect(mockRepo.createSession).toHaveBeenCalledTimes(1);
  });

  it("an existing account with a long current password can change to a password of at most 72 bytes", async () => {
    mockRepo.findUserPasswordHashById.mockResolvedValue({ id: USER_ID, passwordHash: legacyHash });
    mockRepo.updatePasswordAndRevokeSessions.mockResolvedValue(undefined);
    const newPassword = "s".repeat(72);

    await expect(
      service.changePassword(USER_ID, { currentPassword: LEGACY_LONG_PASSWORD, newPassword }),
    ).resolves.toEqual({
      message: "Password changed successfully. Please log in again with your new password.",
    });

    const [, storedHash] = mockRepo.updatePasswordAndRevokeSessions.mock.calls[0]!;
    await expect(comparePassword(newPassword, storedHash)).resolves.toBe(true);
  });

  it("changePassword never stores a truncated hash for a new password over 72 bytes (backstop)", async () => {
    mockRepo.findUserPasswordHashById.mockResolvedValue({ id: USER_ID, passwordHash: legacyHash });

    await expect(
      service.changePassword(USER_ID, {
        currentPassword: LEGACY_LONG_PASSWORD,
        newPassword: TOO_LONG_NEW_PASSWORD,
      }),
    ).rejects.toBeInstanceOf(PasswordHashInputError);
    expect(mockRepo.updatePasswordAndRevokeSessions).not.toHaveBeenCalled();
  });

  it("resetPassword never stores a truncated hash for a new password over 72 bytes (backstop)", async () => {
    mockRepo.findPasswordResetByTokenHash.mockResolvedValue(makeReset());
    mockRepo.claimPasswordResetAttempt.mockResolvedValue(true);

    await expect(
      service.resetPassword({
        resetToken: RESET_TOKEN,
        otp: VALID_OTP,
        newPassword: TOO_LONG_NEW_PASSWORD,
      }),
    ).rejects.toBeInstanceOf(PasswordHashInputError);
    expect(mockRepo.completePasswordReset).not.toHaveBeenCalled();
  });

  it("register never stores a truncated hash for a password over 72 bytes (backstop)", async () => {
    mockRepo.findUserByEmail.mockResolvedValue(null);

    await expect(
      service.register({ email: EMAIL, password: TOO_LONG_NEW_PASSWORD }),
    ).rejects.toBeInstanceOf(PasswordHashInputError);
    expect(mockRepo.createPendingRegistration).not.toHaveBeenCalled();
  });
});

// ─── SEC-06: login timing must not reveal whether an account exists ──────────

describe("AuthService.login — equal bcrypt work for unknown emails (SEC-06)", () => {
  const PASSWORD = "correct-password";
  const WRONG_PASSWORD = "wrong-password";
  let storedHash: string;

  beforeEach(async () => {
    storedHash ??= await hashPassword(PASSWORD);
    mockRepo.createSession.mockResolvedValue(makeSession("created"));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Captures the rejection so two failure paths can be compared field by field. */
  async function loginFailure(email: string, password: string) {
    const error = await service.login({ email, password }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(UnauthorizedError);
    const { statusCode, message } = error as UnauthorizedError;
    return { name: (error as Error).constructor.name, statusCode, message };
  }

  it("a nonexistent account performs exactly one bcrypt comparison, against a cost-10 dummy hash", async () => {
    mockRepo.findUserByEmail.mockResolvedValue(null);
    const compareSpy = vi.spyOn(bcrypt, "compare");

    await expect(
      service.login({ email: "nobody@example.com", password: WRONG_PASSWORD }),
    ).rejects.toMatchObject({ statusCode: 401, message: "Invalid email or password" });

    expect(compareSpy).toHaveBeenCalledTimes(1);
    const [candidate, hashUsed] = compareSpy.mock.calls[0] as unknown as [string, string];
    expect(candidate).toBe(WRONG_PASSWORD);
    expect(hashUsed).toHaveLength(60);
    expect(bcrypt.getRounds(hashUsed)).toBe(10);
    expect(bcrypt.getRounds(hashUsed)).toBe(bcrypt.getRounds(storedHash));
    expect(hashUsed).not.toBe(storedHash);
    expect(mockRepo.createSession).not.toHaveBeenCalled();
  });

  it("an existing account with a wrong password still compares against its stored hash", async () => {
    mockRepo.findUserByEmail.mockResolvedValue(makeUser({ passwordHash: storedHash }));
    const compareSpy = vi.spyOn(bcrypt, "compare");

    await expect(service.login({ email: EMAIL, password: WRONG_PASSWORD })).rejects.toBeInstanceOf(
      UnauthorizedError,
    );

    expect(compareSpy).toHaveBeenCalledTimes(1);
    expect(compareSpy).toHaveBeenCalledWith(WRONG_PASSWORD, storedHash);
    expect(mockRepo.createSession).not.toHaveBeenCalled();
  });

  it("both failure paths return the same error class, status code and message", async () => {
    mockRepo.findUserByEmail.mockResolvedValueOnce(null);
    const unknownEmail = await loginFailure("nobody@example.com", WRONG_PASSWORD);

    mockRepo.findUserByEmail.mockResolvedValueOnce(makeUser({ passwordHash: storedHash }));
    const wrongPassword = await loginFailure(EMAIL, WRONG_PASSWORD);

    expect(unknownEmail).toEqual(wrongPassword);
    expect(unknownEmail).toEqual({
      name: "UnauthorizedError",
      statusCode: 401,
      message: "Invalid email or password",
    });
  });

  it("correct-password login still succeeds and creates a session", async () => {
    mockRepo.findUserByEmail.mockResolvedValue(makeUser({ passwordHash: storedHash }));

    const result = await service.login({ email: EMAIL, password: PASSWORD });

    expect(verifyAccessToken(result.accessToken).userId).toBe(USER_ID);
    expect(mockRepo.createSession).toHaveBeenCalledTimes(1);
  });

  it("an unverified account with a wrong password gets the same generic 401", async () => {
    mockRepo.findUserByEmail.mockResolvedValue(
      makeUser({ passwordHash: storedHash, isEmailVerified: false, verifiedAt: null }),
    );

    expect(await loginFailure(EMAIL, WRONG_PASSWORD)).toEqual({
      name: "UnauthorizedError",
      statusCode: 401,
      message: "Invalid email or password",
    });
  });

  it("a legacy unverified account with the correct password gets a 403 telling it to register again", async () => {
    mockRepo.findUserByEmail.mockResolvedValue(
      makeUser({ passwordHash: storedHash, isEmailVerified: false, verifiedAt: null }),
    );

    await expect(service.login({ email: EMAIL, password: PASSWORD })).rejects.toMatchObject({
      statusCode: 403,
      message:
        "Please finish signing up: register again with this email to get a new verification code.",
    });
    expect(mockRepo.createSession).not.toHaveBeenCalled();
  });
});

// ─── SEC-10: keyed HMAC OTP hashes ───────────────────────────────────────────

describe("AuthService — HMAC-SHA-256 OTP hashes (SEC-10)", () => {
  /** The pre-SEC-10 storage format: unkeyed SHA-256 of the code. */
  const legacyHash = (otp: string) => createHash("sha256").update(otp).digest("hex");

  describe("issuance persists HMAC hashes, never the legacy format", () => {
    it("register", async () => {
      arrangeCreatedRegistration();

      await service.register({ email: EMAIL, password: "a-strong-password" });

      const persisted = mockRepo.createPendingRegistration.mock.calls[0]![0];
      const sentOtp = mockEmail.sendVerificationOTP.mock.calls[0]![1];
      expect(persisted.otpHash).toBe(hashOTP(sentOtp, "email-verification"));
      expect(persisted.otpHash).not.toBe(legacyHash(sentOtp));
    });

    it("resend verification", async () => {
      arrangeRotatedCode();

      await service.resendVerification({ registrationToken: REGISTRATION_TOKEN });

      const [, otpHash] = mockRepo.rotatePendingRegistrationCode.mock.calls[0]!;
      const sentOtp = mockEmail.sendVerificationOTP.mock.calls[0]![1];
      expect(otpHash).toBe(hashOTP(sentOtp, "email-verification"));
      expect(otpHash).not.toBe(legacyHash(sentOtp));
    });

    it("forgot password", async () => {
      mockRepo.findUserByEmail.mockResolvedValue(makeUser());
      mockRepo.createPasswordReset.mockResolvedValue({ isNewCode: true });

      await service.forgotPassword({ email: EMAIL });

      const [, persisted] = mockRepo.createPasswordReset.mock.calls[0]!;
      const sentOtp = mockEmail.sendPasswordResetOTP.mock.calls[0]![2];
      expect(persisted.otpHash).toBe(hashOTP(sentOtp, "password-reset"));
      expect(persisted.otpHash).not.toBe(legacyHash(sentOtp));
    });
  });

  describe("verifyEmail", () => {
    const input = { registrationToken: REGISTRATION_TOKEN, otp: VALID_OTP };

    it("verifies an HMAC record and completes it with the stored hash", async () => {
      const stored = hashOTP(VALID_OTP, "email-verification");
      arrangeVerifiableRegistration({ otpHash: stored });

      await expect(service.verifyEmail(input)).resolves.toMatchObject({
        user: { id: USER_ID },
      });
      expect(mockRepo.completePendingRegistration).toHaveBeenCalledWith(REGISTRATION_ID, stored);
    });

    it("rejects a code hashed for the password-reset purpose, after claiming one attempt", async () => {
      arrangeVerifiableRegistration({ otpHash: hashOTP(VALID_OTP, "password-reset") });

      await expect(service.verifyEmail(input)).rejects.toMatchObject({
        message: "Invalid verification code",
      });
      expect(mockRepo.claimPendingRegistrationAttempt).toHaveBeenCalledTimes(1);
      expect(mockRepo.completePendingRegistration).not.toHaveBeenCalled();
    });

    it("rejects an unkeyed SHA-256 hash even for the correct code, after claiming one attempt", async () => {
      arrangeVerifiableRegistration({ otpHash: legacyHash(VALID_OTP) });

      await expect(service.verifyEmail(input)).rejects.toMatchObject({
        message: "Invalid verification code",
      });
      expect(mockRepo.claimPendingRegistrationAttempt).toHaveBeenCalledTimes(1);
      expect(mockRepo.completePendingRegistration).not.toHaveBeenCalled();
    });
  });

  describe("resetPassword", () => {
    it.each([
      ["a sign-up code", hashOTP(VALID_OTP, "email-verification")],
      ["an unkeyed SHA-256 hash", legacyHash(VALID_OTP)],
    ])(
      "rejects %s even if the digits are right, after counting one guess",
      async (_name, otpHash) => {
        mockRepo.findPasswordResetByTokenHash.mockResolvedValue(makeReset({ otpHash }));
        mockRepo.claimPasswordResetAttempt.mockResolvedValue(true);

        await expect(
          service.resetPassword({
            resetToken: RESET_TOKEN,
            otp: VALID_OTP,
            newPassword: NEW_PASSWORD,
          }),
        ).rejects.toMatchObject({ message: RESET_CODE_REFUSED_MESSAGE });
        expect(mockRepo.claimPasswordResetAttempt).toHaveBeenCalledTimes(1);
        expect(mockRepo.completePasswordReset).not.toHaveBeenCalled();
      },
    );
  });
});
