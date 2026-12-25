import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../../app.js";
import { hashToken } from "../../lib/jwt.js";
import { hashPassword } from "../../lib/password.js";
import { prisma } from "../../lib/prisma.js";
import { assertTestDatabaseSafety } from "../../test/assert-test-database.js";
import { deleteAccounts } from "../../test/booking-fixtures.js";
import type { DeviceDTO } from "./devices.dto.js";

const TEST_PREFIX = "integ-devices-";
const PASSWORD = "a-good-password-1";
const LAPTOP =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const PHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";

let passwordHash: string;

/** What a browser keeps after signing in. */
interface Browser {
  userAgent: string;
  accessToken: string;
  refreshToken: string;
}

function readRefreshToken(res: request.Response): string {
  const cookies = res.get("Set-Cookie") ?? [];
  const cookie = cookies.find((value) => value.startsWith("refreshToken="));
  if (!cookie) throw new Error("The answer has no refresh cookie");
  return cookie.slice("refreshToken=".length, cookie.indexOf(";"));
}

async function createUser(): Promise<{ id: string; email: string }> {
  const email = `${TEST_PREFIX}${randomUUID()}@test.local`;
  const { id } = await prisma.user.create({ data: { email, passwordHash, isEmailVerified: true } });
  return { id, email };
}

async function signIn(email: string, userAgent = LAPTOP): Promise<Browser> {
  const res = await request(app)
    .post("/api/auth/login")
    .set("User-Agent", userAgent)
    .send({ email, password: PASSWORD });
  expect(res.status).toBe(200);
  return { userAgent, accessToken: res.body.data.accessToken, refreshToken: readRefreshToken(res) };
}

function requestRefresh(browser: Browser) {
  return request(app)
    .post("/api/auth/refresh")
    .set("User-Agent", browser.userAgent)
    .set("Cookie", `refreshToken=${browser.refreshToken}`);
}

/** What the web app does when its access token has stopped working. */
async function renew(browser: Browser): Promise<void> {
  const res = await requestRefresh(browser);
  expect(res.status).toBe(200);
  browser.accessToken = res.body.data.accessToken;
  browser.refreshToken = readRefreshToken(res);
}

function callDevices(browser: Browser, method: "get" | "delete" = "get", id = "") {
  const path = `/api/auth/devices${id && `/${id}`}`;
  const call = method === "get" ? request(app).get(path) : request(app).delete(path);
  return call
    .set("Authorization", `Bearer ${browser.accessToken}`)
    .set("Cookie", `refreshToken=${browser.refreshToken}`);
}

async function listDevices(browser: Browser): Promise<DeviceDTO[]> {
  const res = await callDevices(browser);
  expect(res.status).toBe(200);
  return res.body.data;
}

async function currentDeviceId(browser: Browser): Promise<string> {
  const device = (await listDevices(browser)).find(({ isCurrent }) => isCurrent);
  if (!device) throw new Error("The browser does not find itself in the list");
  return device.id;
}

async function statusOfMe(browser: Browser): Promise<number> {
  const res = await request(app)
    .get("/api/users/me")
    .set("Authorization", `Bearer ${browser.accessToken}`);
  return res.status;
}

beforeAll(async () => {
  assertTestDatabaseSafety();
  await deleteAccounts(TEST_PREFIX);
  passwordHash = await hashPassword(PASSWORD);
});

afterAll(async () => {
  await deleteAccounts(TEST_PREFIX);
});

describe("signed in devices", { timeout: 60_000 }, () => {
  it("lists every device and marks the one that is asking", async () => {
    const { email } = await createUser();
    const laptop = await signIn(email);
    const phone = await signIn(email, PHONE);

    const res = await callDevices(laptop);

    expect(res.body.data).toEqual([
      expect.objectContaining({ name: "Safari on iPhone", type: "MOBILE", isCurrent: false }),
      expect.objectContaining({ name: "Chrome on Windows", type: "COMPUTER", isCurrent: true }),
    ]);
    // Nothing in the answer could be used to sign in
    expect(res.text).not.toContain(hashToken(laptop.refreshToken));
    expect(res.text).not.toContain(hashToken(phone.refreshToken));
  });

  it("keeps a device at one entry with the same ID when it renews its sign in", async () => {
    const { email } = await createUser();
    const laptop = await signIn(email);
    const before = await listDevices(laptop);

    await renew(laptop);
    await renew(laptop);

    const after = await listDevices(laptop);
    expect(after).toHaveLength(1);
    expect(after[0]?.id).toBe(before[0]?.id);
    expect(after[0]?.isCurrent).toBe(true);
  });

  it("signs out one device at once, and the others stay signed in", async () => {
    const { email } = await createUser();
    const laptop = await signIn(email);
    const phone = await signIn(email, PHONE);
    const tablet = await signIn(email, PHONE);

    const res = await callDevices(laptop, "delete", await currentDeviceId(phone));

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(2);
    expect(await statusOfMe(phone)).toBe(401);
    expect((await requestRefresh(phone)).status).toBe(401);

    // They get a new access token without signing in again
    await renew(laptop);
    await renew(tablet);
    expect(await statusOfMe(laptop)).toBe(200);
    expect(await statusOfMe(tablet)).toBe(200);
  });

  it("does not take a signed out device that comes back for a thief", async () => {
    const { email } = await createUser();
    const laptop = await signIn(email);
    const phone = await signIn(email, PHONE);
    const oldToken = phone.refreshToken;
    await renew(phone);
    await callDevices(laptop, "delete", await currentDeviceId(phone));

    // Both its last token and one from before that are simply unknown now
    expect((await requestRefresh(phone)).status).toBe(401);
    expect((await requestRefresh({ ...phone, refreshToken: oldToken })).status).toBe(401);

    await renew(laptop);
    expect(await statusOfMe(laptop)).toBe(200);
  });

  it("signs out every other device", async () => {
    const { email } = await createUser();
    const laptop = await signIn(email);
    const others = [await signIn(email, PHONE), await signIn(email, PHONE)];

    const res = await callDevices(laptop, "delete");

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([expect.objectContaining({ isCurrent: true })]);
    for (const other of others) {
      expect(await statusOfMe(other)).toBe(401);
      expect((await requestRefresh(other)).status).toBe(401);
    }
    await renew(laptop);
    expect(await statusOfMe(laptop)).toBe(200);
  });

  it("does not sign out everything when it cannot tell which device is asking", async () => {
    const { email } = await createUser();
    const laptop = await signIn(email);
    const phone = await signIn(email, PHONE);

    const res = await callDevices({ ...laptop, refreshToken: "not-a-token" }, "delete");

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("DEVICE_UNKNOWN");
    expect(await listDevices(phone)).toHaveLength(2);
  });

  it("leaves the devices of other people alone", async () => {
    const mine = await signIn((await createUser()).email);
    const theirs = await signIn((await createUser()).email);

    const res = await callDevices(mine, "delete", await currentDeviceId(theirs));

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(await statusOfMe(theirs)).toBe(200);
    expect(await listDevices(theirs)).toHaveLength(1);
  });

  it("signs out a device that renews its sign in at the same moment", async () => {
    const { id, email } = await createUser();
    const laptop = await signIn(email);

    for (let round = 0; round < 10; round += 1) {
      const phone = await signIn(email, PHONE);
      const phoneId = await currentDeviceId(phone);

      const [, signedOut] = await Promise.all([
        requestRefresh(phone),
        callDevices(laptop, "delete", phoneId),
      ]);

      expect(signedOut.status).toBe(200);
      expect(await prisma.session.count({ where: { userId: id, deviceId: phoneId } })).toBe(0);
      await renew(laptop);
    }
  });

  it("asks for a sign in", async () => {
    expect((await request(app).get("/api/auth/devices")).status).toBe(401);
    expect((await request(app).delete("/api/auth/devices")).status).toBe(401);
  });
});
