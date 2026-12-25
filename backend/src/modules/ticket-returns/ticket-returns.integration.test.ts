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
  SEAT_PRICE,
} from "../../test/booking-fixtures.js";

const TEST_PREFIX = "integ-ticket-returns-";
const HOUR = 60 * 60 * 1000;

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

const send =
  (method: "get" | "post" | "delete", action: "return" | "share") =>
  (ticketId: string, { authorization }: Account) =>
    request(app)[method](`/api/tickets/${ticketId}/${action}`).set("Authorization", authorization);

const getReturn = send("get", "return");
const list = send("post", "return");
const withdraw = send("delete", "return");
const share = send("post", "share");
const stopSharing = send("delete", "share");

const getTicket = (ticketId: string, { authorization }: Account) =>
  request(app).get(`/api/tickets/${ticketId}`).set("Authorization", authorization);

/** The owner creates a link, and the friend claims the ticket with it. */
async function giveTo(ticketId: string, owner: Account, friend: Account): Promise<void> {
  const link = await share(ticketId, owner);
  const res = await request(app)
    .post("/api/ticket-claims")
    .set("Authorization", friend.authorization)
    .send({ token: new URL(link.body.data.url).hash.slice(1) });
  expect(res.status).toBe(200);
}

/** Moves the start of the event, as if time had passed. */
const startIn = (eventId: string, milliseconds: number) =>
  prisma.event.update({
    where: { id: eventId },
    data: { startsAt: new Date(Date.now() + milliseconds) },
  });

const statusesOf = async (ticketId: string) =>
  (await prisma.ticketReturn.findMany({ where: { ticketId }, orderBy: { createdAt: "asc" } })).map(
    (ticketReturn) => ticketReturn.status,
  );

beforeAll(async () => {
  assertTestDatabaseSafety();
  await deleteAccounts(TEST_PREFIX);
  organizerId = (await createAccount(TEST_PREFIX, "ORGANIZER")).id;
}, 30_000);

afterAll(() => deleteAccounts(TEST_PREFIX), 30_000);

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("offering a ticket for return", { timeout: 60_000 }, () => {
  it("leaves the ticket with its owner, with the same QR code", async () => {
    const owner = await newBuyer();
    const { id } = await buyTicket(owner);
    const before = (await getTicket(id, owner)).body.data;
    expect(before.isListed).toBe(false);
    expect((await getReturn(id, owner)).body.data.status).toBe("NOT_LISTED");

    const res = await list(id, owner);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: "LISTED",
      peopleWaiting: 0,
      refundAmount: SEAT_PRICE,
      currency: "INR",
    });
    expect((await getTicket(id, owner)).body.data).toEqual({ ...before, isListed: true });
  });

  it("can be repeated and taken back, and then done again", async () => {
    const owner = await newBuyer();
    const { id } = await buyTicket(owner);

    const answers = await Promise.all([1, 2, 3].map(() => list(id, owner)));
    expect(answers.map((res) => res.status)).toEqual([200, 200, 200]);
    expect(await statusesOf(id)).toEqual(["LISTED"]);

    expect((await withdraw(id, owner)).body.data.status).toBe("NOT_LISTED");
    expect((await withdraw(id, owner)).status).toBe(200);
    expect((await getTicket(id, owner)).body.data.isListed).toBe(false);

    await list(id, owner);
    expect(await statusesOf(id)).toEqual(["CANCELLED", "LISTED"]);
  });

  it("counts the people waiting, but not the seller", async () => {
    const [owner, visitor] = [await newBuyer(), await newBuyer()];
    const { id, event } = await buyTicket(owner);
    await prisma.waitlistEntry.createMany({
      data: [owner, visitor].map((person) => ({ eventId: event.id, userId: person.id })),
    });

    expect((await getReturn(id, owner)).body.data.peopleWaiting).toBe(1);
  });

  it("is only possible until 24 hours before the event", async () => {
    const owner = await newBuyer();
    const { id, event } = await buyTicket(owner);
    await list(id, owner);
    await startIn(event.id, 23 * HOUR);

    expect((await getReturn(id, owner)).body.data.status).toBe("CLOSED");
    expect((await getTicket(id, owner)).body.data.isListed).toBe(false);
    const res = await list(id, owner);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("RETURNS_CLOSED");

    // Nobody can buy it any more, so the owner may give it to a friend
    expect((await share(id, owner)).status).toBe(201);
    expect(await statusesOf(id)).toEqual(["CANCELLED"]);
  });

  it("is refused for other people and without signing in", async () => {
    const [owner, stranger] = [await newBuyer(), await newBuyer()];
    const { id } = await buyTicket(owner);

    for (const action of [getReturn, list, withdraw]) {
      expect((await action(id, stranger)).status).toBe(404);
    }
    expect((await request(app).post(`/api/tickets/${id}/return`)).status).toBe(401);
    expect(await statusesOf(id)).toEqual([]);
  });
});

describe("returning and sharing the same ticket", { timeout: 60_000 }, () => {
  it("leaves the return to the person who paid", async () => {
    const [owner, friend] = [await newBuyer(), await newBuyer()];
    const { id } = await buyTicket(owner);
    await giveTo(id, owner, friend);

    expect((await getReturn(id, friend)).body.data.status).toBe("NOT_THE_BUYER");
    const res = await list(id, friend);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("NOT_THE_BUYER");

    await giveTo(id, friend, owner);
    expect((await list(id, owner)).body.data.status).toBe("LISTED");
  });

  it("is never possible at the same time", async () => {
    const owner = await newBuyer();
    const { id } = await buyTicket(owner);

    await share(id, owner);
    expect((await list(id, owner)).body.error.code).toBe("TICKET_SHARED");

    await stopSharing(id, owner);
    expect((await list(id, owner)).status).toBe(200);
    expect((await share(id, owner)).body.error.code).toBe("TICKET_LISTED");

    await withdraw(id, owner);
    expect((await share(id, owner)).status).toBe(201);
  });

  it("lets exactly one win if both happen at once", async () => {
    const owner = await newBuyer();
    const { id } = await buyTicket(owner);

    const [shared, listed] = await Promise.all([share(id, owner), list(id, owner)]);

    expect([shared.status, listed.status].filter((status) => status < 300)).toHaveLength(1);
    expect([shared.status, listed.status].filter((status) => status === 409)).toHaveLength(1);
  });
});
