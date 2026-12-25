import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { assertTestDatabaseSafety } from "../../test/assert-test-database.js";
import { createAccount, deleteAccounts } from "../../test/booking-fixtures.js";

const TEST_PREFIX = "integ-user-";

type Account = Awaited<ReturnType<typeof createAccount>>;

function updateProfile(account: Account, body: object) {
  return request(app).patch("/api/users/me").set("Authorization", account.authorization).send(body);
}

function becomeOrganizer(account: Account) {
  return request(app).post("/api/users/me/organizer").set("Authorization", account.authorization);
}

function openOrganizerArea(account: Account) {
  return request(app).get("/api/organizer/events").set("Authorization", account.authorization);
}

beforeAll(async () => {
  assertTestDatabaseSafety();
  await deleteAccounts(TEST_PREFIX);
});

afterAll(async () => {
  await deleteAccounts(TEST_PREFIX);
});

describe("PATCH /api/users/me", () => {
  it("changes the name, and can remove it again", async () => {
    const buyer = await createAccount(TEST_PREFIX, "BUYER");

    const changed = await updateProfile(buyer, { name: "  Asha Rao " });
    expect(changed.status).toBe(200);
    expect(changed.body.data).toMatchObject({ id: buyer.id, name: "Asha Rao", role: "BUYER" });
    expect(changed.body.data).not.toHaveProperty("passwordHash");

    const removed = await updateProfile(buyer, { name: null });
    expect(removed.body.data.name).toBeNull();
  });

  it("refuses names that are too short or too long", async () => {
    const buyer = await createAccount(TEST_PREFIX, "BUYER");

    expect((await updateProfile(buyer, { name: "A" })).status).toBe(400);
    expect((await updateProfile(buyer, { name: "A".repeat(51) })).status).toBe(400);
  });

  it("changes nothing but the name", async () => {
    const buyer = await createAccount(TEST_PREFIX, "BUYER");
    const before = await prisma.user.findUniqueOrThrow({ where: { id: buyer.id } });

    const res = await updateProfile(buyer, {
      name: "Asha Rao",
      role: "ORGANIZER",
      email: "someone@else.local",
      tokenVersion: 9,
    });

    expect(res.status).toBe(200);
    const after = await prisma.user.findUniqueOrThrow({ where: { id: buyer.id } });
    expect(after).toEqual({ ...before, name: "Asha Rao", updatedAt: after.updatedAt });
  });

  it("asks for a sign in", async () => {
    expect((await request(app).patch("/api/users/me").send({ name: "Asha" })).status).toBe(401);
  });
});

describe("POST /api/users/me/organizer", () => {
  it("opens the organizer area at once, without signing in again", async () => {
    const buyer = await createAccount(TEST_PREFIX, "BUYER");
    expect((await openOrganizerArea(buyer)).status).toBe(403);

    const res = await becomeOrganizer(buyer);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: buyer.id, role: "ORGANIZER" });
    expect((await openOrganizerArea(buyer)).status).toBe(200);
  });

  it("gives the same answer when it is done twice", async () => {
    const buyer = await createAccount(TEST_PREFIX, "BUYER");

    const first = await becomeOrganizer(buyer);
    const second = await becomeOrganizer(buyer);

    expect(second.status).toBe(200);
    expect(second.body.data).toEqual(first.body.data);
  });

  it("only changes the account that asks", async () => {
    const buyer = await createAccount(TEST_PREFIX, "BUYER");
    const other = await createAccount(TEST_PREFIX, "BUYER");

    await becomeOrganizer(buyer);

    expect((await openOrganizerArea(other)).status).toBe(403);
    expect((await request(app).post("/api/users/me/organizer")).status).toBe(401);
  });
});
