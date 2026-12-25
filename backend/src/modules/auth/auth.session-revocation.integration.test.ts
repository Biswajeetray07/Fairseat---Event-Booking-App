import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import app from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { env } from "../../config/env.js";
import { assertTestDatabaseSafety } from "../../test/assert-test-database.js";
import { hashPassword } from "../../lib/password.js";
import { authRepository } from "./auth.repository.js";
import { emailService } from "../../service/email/email.service.js";

// ---------------------------------------------------------------------------
// SEC-04 integration — real PostgreSQL and real HTTP stack.
// Only email delivery is mocked (to capture the reset code).
// ---------------------------------------------------------------------------

vi.mock("../../service/email/email.service.js", () => ({
  emailService: {
    sendVerificationOTP: vi.fn(),
    sendPasswordResetOTP: vi.fn(),
  },
}));

const mockEmail = vi.mocked(emailService);

const TEST_PREFIX = "integ-sec04-";
const PASSWORD = "original-password-1";
const NEW_PASSWORD = "replacement-password-2";

// ─── Server lifecycle ────────────────────────────────────────────────────────

let httpServer: http.Server;
let baseUrl: string;

async function deleteTestData(): Promise<void> {
  await prisma.user.deleteMany({ where: { email: { startsWith: TEST_PREFIX } } });
}

beforeAll(async () => {
  assertTestDatabaseSafety();
  await deleteTestData();

  httpServer = http.createServer(app);
  await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
}, 30_000);

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    httpServer.close((err) => (err ? reject(err) : resolve()));
  });
  await deleteTestData();
}, 30_000);

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function createUser(label: string) {
  return prisma.user.create({
    data: {
      email: `${TEST_PREFIX}${label}-${randomUUID()}@test.local`,
      name: label,
      passwordHash: await hashPassword(PASSWORD),
      isEmailVerified: true,
      verifiedAt: new Date(),
    },
  });
}

function refreshCookieFrom(res: Response): string {
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith("refreshToken="));
  if (!cookie) throw new Error("No refreshToken cookie in response");
  return cookie.slice("refreshToken=".length, cookie.indexOf(";"));
}

async function postAuth(path: string, body: unknown): Promise<Response> {
  return fetch(`${baseUrl}/api/auth/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** Logs in like a separate device; returns its access token and refresh cookie. */
async function login(email: string, password = PASSWORD) {
  const res = await postAuth("login", { email, password });
  expect(res.status).toBe(200);
  const body = await res.json();
  return { accessToken: body.data.accessToken as string, refreshToken: refreshCookieFrom(res) };
}

async function meStatus(accessToken: string): Promise<number> {
  const res = await fetch(`${baseUrl}/api/users/me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return res.status;
}

async function postRefresh(refreshToken: string) {
  return fetch(`${baseUrl}/api/auth/refresh`, {
    method: "POST",
    headers: { Cookie: `refreshToken=${refreshToken}` },
  });
}

/** Asks for a password reset. Returns the browser's token and the emailed code. */
async function requestReset(email: string): Promise<{ resetToken: string; otp: string }> {
  const res = await postAuth("forgot-password", { email });
  const call = mockEmail.sendPasswordResetOTP.mock.calls.at(-1);
  if (!call) throw new Error("Expected a password reset email to have been sent");
  return { resetToken: (await res.json()).data.resetToken, otp: call[2] };
}

/** As if this many minutes had passed since the sign-ins of this account were renewed. */
async function letSessionMinutesPass(userId: string, minutes: number): Promise<void> {
  await prisma.$executeRaw`
    UPDATE sessions
    SET "createdAt" = "createdAt" - ${minutes}::int * interval '1 minute',
        "revokedAt" = "revokedAt" - ${minutes}::int * interval '1 minute'
    WHERE "userId" = ${userId}`;
}

async function tokenVersionOf(userId: string): Promise<number> {
  return (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).tokenVersion;
}

async function activeSessionCount(userId: string): Promise<number> {
  return prisma.session.count({ where: { userId, revokedAt: null } });
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("SEC-04 — access-token revocation (real PostgreSQL)", { timeout: 30_000 }, () => {
  it("GET /users/me returns the signed-in user without private fields", async () => {
    const user = await createUser("me");
    const { accessToken } = await login(user.email);

    const res = await fetch(`${baseUrl}/api/users/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    expect(await res.json()).toEqual({
      success: true,
      data: {
        id: user.id,
        email: user.email,
        name: "me",
        role: "BUYER",
        createdAt: user.createdAt.toISOString(),
      },
    });
  });

  it("password change: rejects old access tokens on every device and leaves other users signed in", async () => {
    const user = await createUser("changer");
    const other = await createUser("bystander");
    const deviceA = await login(user.email);
    const deviceB = await login(user.email);
    const otherSession = await login(other.email);

    const res = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${deviceA.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD }),
    });
    expect(res.status).toBe(200);

    expect(await meStatus(deviceA.accessToken)).toBe(401);
    expect(await meStatus(deviceB.accessToken)).toBe(401);
    expect(await tokenVersionOf(user.id)).toBe(1);
    expect(await activeSessionCount(user.id)).toBe(0);

    expect(await meStatus(otherSession.accessToken)).toBe(200);
    expect(await tokenVersionOf(other.id)).toBe(0);

    const fresh = await login(user.email, NEW_PASSWORD);
    expect(await meStatus(fresh.accessToken)).toBe(200);
  });

  it("an old device that comes back after a password change does not end the new sign-in", async () => {
    const user = await createUser("returning");
    const oldDevice = await login(user.email);
    await authRepository.updatePasswordAndRevokeSessions(user.id, await hashPassword(NEW_PASSWORD));
    const fresh = await login(user.email, NEW_PASSWORD);

    const res = await postRefresh(oldDevice.refreshToken);

    // Not taken for a stolen token, which would sign out every device
    expect(res.status).toBe(401);
    expect((await res.json()).error.message).toBe("Invalid refresh token");
    expect(await meStatus(fresh.accessToken)).toBe(200);
    expect((await postRefresh(fresh.refreshToken)).status).toBe(200);
  });

  it("password reset: rejects old access tokens on every device", async () => {
    const user = await createUser("resetter");
    const deviceA = await login(user.email);
    const deviceB = await login(user.email);

    const res = await postAuth("reset-password", {
      ...(await requestReset(user.email)),
      newPassword: NEW_PASSWORD,
    });
    expect(res.status).toBe(200);

    expect(await meStatus(deviceA.accessToken)).toBe(401);
    expect(await meStatus(deviceB.accessToken)).toBe(401);
    expect(await tokenVersionOf(user.id)).toBe(1);

    const fresh = await login(user.email, NEW_PASSWORD);
    expect(await meStatus(fresh.accessToken)).toBe(200);
  });

  it("a sign-in with the old password that is almost done does not survive a password change", async () => {
    const user = await createUser("almost");
    await authRepository.updatePasswordAndRevokeSessions(user.id, await hashPassword(NEW_PASSWORD));

    // The old password was checked right before the change
    const session = await authRepository.createSession(
      {
        userId: user.id,
        tokenHash: `${TEST_PREFIX}${randomUUID()}`,
        expiresAt: new Date(Date.now() + 60_000),
      },
      user.passwordHash,
    );

    expect(session).toBeNull();
    expect(await activeSessionCount(user.id)).toBe(0);
  });

  it("refresh-token reuse: revokes all sessions and rejects old access tokens", async () => {
    const user = await createUser("reused");
    const device = await login(user.email);
    const second = await postRefresh(device.refreshToken);
    const third = await postRefresh(refreshCookieFrom(second));
    expect(third.status).toBe(200);
    const refreshedAccessToken = (await third.json()).data.accessToken as string;
    await letSessionMinutesPass(user.id, 10);

    const replay = await postRefresh(device.refreshToken);
    const body = await replay.json();

    expect(replay.status).toBe(401);
    expect(body.error.message).toContain("Refresh token reuse detected");
    expect(await meStatus(device.accessToken)).toBe(401);
    expect(await meStatus(refreshedAccessToken)).toBe(401);
    expect(await tokenVersionOf(user.id)).toBe(1);
    expect(await activeSessionCount(user.id)).toBe(0);
  });

  it("5 tabs that renew at the same moment all stay signed in with the same new token", async () => {
    const user = await createUser("tabs");
    let { refreshToken } = await login(user.email);

    for (let round = 0; round < 5; round += 1) {
      const answers = await Promise.all(Array.from({ length: 5 }, () => postRefresh(refreshToken)));

      expect(answers.map(({ status }) => status)).toEqual(Array(5).fill(200));
      const tokens = new Set(answers.map(refreshCookieFrom));
      expect(tokens.size).toBe(1);
      expect(await activeSessionCount(user.id)).toBe(1);
      [refreshToken] = tokens;
    }
    expect(await tokenVersionOf(user.id)).toBe(0);
  });

  it("a device whose answer got lost stays signed in, and the lost token is worth nothing", async () => {
    const user = await createUser("lost-answer");
    const device = await login(user.email);
    const lostToken = refreshCookieFrom(await postRefresh(device.refreshToken));
    await letSessionMinutesPass(user.id, 60);

    // It comes back with the only token it has. The answer gets lost once more.
    expect((await postRefresh(device.refreshToken)).status).toBe(200);
    await letSessionMinutesPass(user.id, 60);
    const answer = await postRefresh(device.refreshToken);
    expect(answer.status).toBe(200);
    expect((await postRefresh(refreshCookieFrom(answer))).status).toBe(200);
    expect(await tokenVersionOf(user.id)).toBe(0);
    expect(await activeSessionCount(user.id)).toBe(1);

    // Only a thief can have this one
    const thief = await postRefresh(lostToken);
    expect(thief.status).toBe(401);
    expect((await thief.json()).error.message).toContain("Refresh token reuse detected");
    expect(await activeSessionCount(user.id)).toBe(0);
  });

  it("a sign-out whose answer got lost does not end the other devices", async () => {
    const user = await createUser("lost-logout");
    const phone = await login(user.email);
    const laptop = await login(user.email);
    const phoneToken = refreshCookieFrom(await postRefresh(phone.refreshToken));
    await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: { Cookie: `refreshToken=${phoneToken}` },
    });

    // The browser still has its cookie, or even the one before that
    for (const token of [phoneToken, phone.refreshToken]) {
      const res = await postRefresh(token);
      expect(res.status).toBe(401);
      expect((await res.json()).error.message).toBe("Invalid refresh token");
    }
    expect((await postRefresh(laptop.refreshToken)).status).toBe(200);
    expect(await tokenVersionOf(user.id)).toBe(0);
  });

  it("ordinary logout stays single-device: no version bump, the other device keeps working", async () => {
    const user = await createUser("logout");
    const deviceA = await login(user.email);
    const deviceB = await login(user.email);

    const res = await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: { Cookie: `refreshToken=${deviceA.refreshToken}` },
    });
    expect(res.status).toBe(200);

    expect(await tokenVersionOf(user.id)).toBe(0);
    expect(await meStatus(deviceB.accessToken)).toBe(200);
    expect((await postRefresh(deviceB.refreshToken)).status).toBe(200);
    // Accepted limitation: device A's access token remains usable until its normal expiry
    expect(await meStatus(deviceA.accessToken)).toBe(200);
    // ...but device A's refresh session is gone
    expect((await postRefresh(deviceA.refreshToken)).status).toBe(401);
  });

  it("an access token without tv works at version 0 and is rejected after a bump", async () => {
    const user = await createUser("no-tv");
    const token = jwt.sign({ userId: user.id, typ: "access" }, env.JWT_ACCESS_SECRET, {
      expiresIn: "15m",
    });

    expect(await meStatus(token)).toBe(200);
    await authRepository.revokeAllUserSessions(user.id);
    expect(await meStatus(token)).toBe(401);
  });

  it("two concurrent resets with the same code increment the version exactly once", async () => {
    const user = await createUser("double-reset");
    const request = await requestReset(user.email);

    const responses = await Promise.all(
      [1, 2].map(() => postAuth("reset-password", { ...request, newPassword: NEW_PASSWORD })),
    );

    expect(responses.map((r) => r.status).sort()).toEqual([200, 400]);
    expect(await tokenVersionOf(user.id)).toBe(1);
  });
});
