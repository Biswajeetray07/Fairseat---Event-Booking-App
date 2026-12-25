import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { assertTestDatabaseSafety } from "../../test/assert-test-database.js";
import {
  createAccount,
  createEventOnSale,
  deleteAccounts,
  holdSeats,
  payForBooking,
} from "../../test/booking-fixtures.js";
import { LINK_LIFETIME_MS } from "./ticket-sharing.constants.js";

const TEST_PREFIX = "integ-ticket-sharing-";
const MINUTE = 60 * 1000;

type Account = Awaited<ReturnType<typeof createAccount>>;

let organizerId: string;

// ─── Helpers ─────────────────────────────────────────────────────────────────

const newBuyer = () => createAccount(TEST_PREFIX, "BUYER");

async function buyTicket(buyer: Account, startsInDays?: number) {
  const event = await createEventOnSale(organizerId, startsInDays);
  await payForBooking(await holdSeats(buyer.authorization, event.id, [event.seatIds[0]]));
  const { id } = await prisma.ticket.findFirstOrThrow({ where: { ownerId: buyer.id } });
  return { id, event };
}

const getTicket = (ticketId: string, { authorization }: Account) =>
  request(app).get(`/api/tickets/${ticketId}`).set("Authorization", authorization);

const share = (ticketId: string, { authorization }: Account) =>
  request(app).post(`/api/tickets/${ticketId}/share`).set("Authorization", authorization);

const stopSharing = (ticketId: string, { authorization }: Account) =>
  request(app).delete(`/api/tickets/${ticketId}/share`).set("Authorization", authorization);

const preview = (token: string) => request(app).post("/api/ticket-claims/preview").send({ token });

const claim = (token: string, { authorization }: Account) =>
  request(app).post("/api/ticket-claims").set("Authorization", authorization).send({ token });

async function createLink(ticketId: string, owner: Account): Promise<string> {
  const res = await share(ticketId, owner);
  expect(res.status).toBe(201);
  return new URL(res.body.data.url).hash.slice(1);
}

const historyOf = (ticketId: string) =>
  prisma.ticketHistoryEntry.findMany({
    where: { ticketId },
    orderBy: { id: "asc" },
    select: { change: true, userId: true, qrVersion: true },
  });

beforeAll(async () => {
  assertTestDatabaseSafety();
  await deleteAccounts(TEST_PREFIX);
  organizerId = (await createAccount(TEST_PREFIX, "ORGANIZER")).id;
}, 30_000);

afterAll(() => deleteAccounts(TEST_PREFIX), 30_000);

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("claiming a shared ticket", { timeout: 60_000 }, () => {
  it("moves it to the friend and replaces the QR code", async () => {
    const [owner, friend] = [await newBuyer(), await newBuyer()];
    const { id } = await buyTicket(owner);
    const oldCode = (await getTicket(id, owner)).body.data.qrCode;

    const res = await claim(await createLink(id, owner), friend);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ ticketId: id });
    expect((await getTicket(id, owner)).status).toBe(404);
    const { qrCode, share: openLink } = (await getTicket(id, friend)).body.data;
    expect(qrCode.startsWith(`${id}.2.`)).toBe(true);
    expect(qrCode).not.toBe(oldCode);
    expect(openLink).toBeNull();
    expect(await historyOf(id)).toEqual([
      { change: "ISSUED", userId: owner.id, qrVersion: 1 },
      { change: "CLAIMED", userId: friend.id, qrVersion: 2 },
    ]);
  });

  it("works for exactly one of 5 friends who claim at once", async () => {
    const owner = await newBuyer();
    const friends = await Promise.all(Array.from({ length: 5 }, newBuyer));
    const { id } = await buyTicket(owner);
    const token = await createLink(id, owner);

    const answers = await Promise.all(friends.map((friend) => claim(token, friend)));

    expect(answers.filter((res) => res.status === 200)).toHaveLength(1);
    expect(answers.filter((res) => res.body.error?.code === "LINK_USED")).toHaveLength(4);
    const winner = friends[answers.findIndex((res) => res.status === 200)];
    expect(await prisma.ticket.findUniqueOrThrow({ where: { id } })).toMatchObject({
      ownerId: winner.id,
      qrVersion: 2,
    });
  });

  it("can be repeated by the same friend without another change", async () => {
    const [owner, friend] = [await newBuyer(), await newBuyer()];
    const { id } = await buyTicket(owner);
    const token = await createLink(id, owner);

    const answers = await Promise.all([1, 2, 3].map(() => claim(token, friend)));

    expect(answers.map((res) => res.status)).toEqual([200, 200, 200]);
    expect(await historyOf(id)).toHaveLength(2);
  });

  it("lets the friend give it back, and the first link stays used", async () => {
    const [owner, friend] = [await newBuyer(), await newBuyer()];
    const { id } = await buyTicket(owner);
    const firstToken = await createLink(id, owner);
    await claim(firstToken, friend);

    expect((await claim(await createLink(id, friend), owner)).status).toBe(200);

    expect((await getTicket(id, owner)).body.data.qrCode.startsWith(`${id}.3.`)).toBe(true);
    expect((await claim(firstToken, friend)).body.error.code).toBe("LINK_USED");
  });

  it("does not let the first buyer buy more than the event allows", async () => {
    const [owner, friend] = [await newBuyer(), await newBuyer()];
    const { id, event } = await buyTicket(owner);
    await prisma.event.update({ where: { id: event.id }, data: { ticketLimit: 1 } });
    await claim(await createLink(id, owner), friend);

    const res = await request(app)
      .post(`/api/events/${event.id}/holds`)
      .set("Authorization", owner.authorization)
      .send({ seatIds: [event.seatIds[1]] });

    expect(res.body.error.code).toBe("TICKET_LIMIT");
  });

  it("is refused for the owner, for a wrong link and without signing in", async () => {
    const owner = await newBuyer();
    const { id } = await buyTicket(owner);
    const token = await createLink(id, owner);

    expect((await claim(token, owner)).body.error.code).toBe("OWN_TICKET");
    expect((await claim(`${token}x`, await newBuyer())).status).toBe(404);
    expect((await request(app).post("/api/ticket-claims").send({ token })).status).toBe(401);
  });
});

describe("a ticket link", { timeout: 60_000 }, () => {
  it("shows the seat to anyone who has it, but no ID and no QR code", async () => {
    const owner = await newBuyer();
    const { id, event } = await buyTicket(owner);

    const res = await preview(await createLink(id, owner));

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      event: { id: event.id, title: "Mumbai Nights" },
      section: "Main",
      rowLabel: "A",
      number: 1,
      tier: "Standard",
    });
    expect(JSON.stringify(res.body)).not.toContain(id);
    expect((await preview("wrong")).status).toBe(404);
  });

  it("can only be created by the owner", async () => {
    const { id } = await buyTicket(await newBuyer());

    expect((await share(id, await newBuyer())).status).toBe(404);
    expect((await request(app).post(`/api/tickets/${id}/share`)).status).toBe(401);
  });

  it("stops working when the owner creates a new one or turns it off", async () => {
    const [owner, friend] = [await newBuyer(), await newBuyer()];
    const { id } = await buyTicket(owner);
    const first = await createLink(id, owner);
    const second = await createLink(id, owner);

    expect((await claim(first, friend)).body.error.code).toBe("LINK_TURNED_OFF");
    expect((await preview(second)).status).toBe(200);

    expect((await getTicket(id, owner)).body.data.share).not.toBeNull();
    expect((await stopSharing(id, owner)).status).toBe(200);
    expect((await stopSharing(id, owner)).status).toBe(200);
    expect((await getTicket(id, owner)).body.data.share).toBeNull();
    expect((await claim(second, friend)).body.error.code).toBe("LINK_TURNED_OFF");
    expect(await historyOf(id)).toHaveLength(1);
  });

  it("leaves one working link when several are created at once", async () => {
    const owner = await newBuyer();
    const { id } = await buyTicket(owner);

    const tokens = await Promise.all(Array.from({ length: 5 }, () => createLink(id, owner)));

    const answers = await Promise.all(tokens.map(preview));
    expect(answers.filter((res) => res.status === 200)).toHaveLength(1);
  });

  it("runs out after 48 hours", async () => {
    const [owner, friend] = [await newBuyer(), await newBuyer()];
    const { id } = await buyTicket(owner);
    const res = await share(id, owner);
    const lifetime = Date.parse(res.body.data.expiresAt) - Date.now();
    expect(Math.abs(lifetime - LINK_LIFETIME_MS)).toBeLessThan(MINUTE);

    await prisma.ticketTransfer.updateMany({
      where: { ticketId: id },
      data: { expiresAt: new Date(Date.now() - MINUTE) },
    });

    const token = new URL(res.body.data.url).hash.slice(1);
    expect((await preview(token)).body.error.code).toBe("LINK_EXPIRED");
    expect((await claim(token, friend)).body.error.code).toBe("LINK_EXPIRED");
    expect((await getTicket(id, owner)).body.data.share).toBeNull();
  });

  it("never outlives the start of the event", async () => {
    const [owner, friend] = [await newBuyer(), await newBuyer()];
    const { id, event } = await buyTicket(owner, 1);
    const { startsAt } = await prisma.event.findUniqueOrThrow({ where: { id: event.id } });
    const res = await share(id, owner);
    expect(res.body.data.expiresAt).toBe(startsAt.toISOString());

    // Even if the organizer moves the event forward later
    await prisma.event.update({
      where: { id: event.id },
      data: { startsAt: new Date(Date.now() - MINUTE) },
    });

    const token = new URL(res.body.data.url).hash.slice(1);
    expect((await claim(token, friend)).body.error.code).toBe("LINK_EXPIRED");
    expect((await share(id, owner)).body.error.code).toBe("EVENT_STARTED");
  });

  it("is not stored, only a hash of it", async () => {
    const owner = await newBuyer();
    const { id } = await buyTicket(owner);
    const token = await createLink(id, owner);

    const transfer = await prisma.ticketTransfer.findFirstOrThrow({ where: { ticketId: id } });

    expect(JSON.stringify(transfer)).not.toContain(token);
  });
});

describe("the history of a ticket", { timeout: 60_000 }, () => {
  it("cannot be changed, not even by our own code", async () => {
    const { id } = await buyTicket(await newBuyer());

    await expect(
      prisma.ticketHistoryEntry.updateMany({ where: { ticketId: id }, data: { qrVersion: 9 } }),
    ).rejects.toThrow();
    expect(await historyOf(id)).toMatchObject([{ change: "ISSUED", qrVersion: 1 }]);
  });
});
