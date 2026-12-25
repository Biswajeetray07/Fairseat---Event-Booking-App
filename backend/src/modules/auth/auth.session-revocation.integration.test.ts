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
import { hashToken } from "../../lib/jwt.js";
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

/** Asks for a password reset and returns the emailed code. */
async function requestResetCode(email: string): Promise<string> {
  await postAuth("forgot-password", { email });
  const call = mockEmail.sendPasswordResetOTP.mock.calls.at(-1);
  if (!call) throw new Error("Expected a password reset email to have been sent");
  return call[2];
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

    const otp = await requestResetCode(user.email);
    const res = await postAuth("reset-password", {
      email: user.email,
      otp,
      newPassword: NEW_PASSWORD,
    });
    expect(res.status).toBe(200);

    expect(await meStatus(deviceA.accessToken)).toBe(401);
    expect(await meStatus(deviceB.accessToken)).toBe(401);
    expect(await tokenVersionOf(user.id)).toBe(1);

    const fresh = await login(user.email, NEW_PASSWORD);
    expect(await meStatus(fresh.accessToken)).toBe(200);
  });

  it("refresh-token reuse: revokes all sessions and rejects old access tokens", async () => {
    const user = await createUser("reused");
    const device = await login(user.email);

    const rotated = await postRefresh(device.refreshToken);
    expect(rotated.status).toBe(200);
    const refreshedAccessToken = (await rotated.json()).data.accessToken as string;

    // Age the rotated-out session past the 15s grace window, then replay its token
    await prisma.session.update({
      where: { tokenHash: hashToken(device.refreshToken) },
      data: { revokedAt: new Date(Date.now() - 20_000) },
    });
    const replay = await postRefresh(device.refreshToken);
    const body = await replay.json();

    expect(replay.status).toBe(401);
    expect(body.error.message).toContain("Refresh token reuse detected");
    expect(await meStatus(device.accessToken)).toBe(401);
    expect(await meStatus(refreshedAccessToken)).toBe(401);
    expect(await tokenVersionOf(user.id)).toBe(1);
    expect(await activeSessionCount(user.id)).toBe(0);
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
    const otp = await requestResetCode(user.email);

    const responses = await Promise.all(
      [1, 2].map(() =>
        postAuth("reset-password", { email: user.email, otp, newPassword: NEW_PASSWORD }),
      ),
    );

    expect(responses.map((r) => r.status).sort()).toEqual([200, 400]);
    expect(await tokenVersionOf(user.id)).toBe(1);
  });
});
