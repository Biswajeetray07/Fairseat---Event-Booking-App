import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import app from "../../app.js";
import type { Role } from "../../generated/prisma/client.js";
import { signAccessToken } from "../../lib/jwt.js";
import { prisma } from "../../lib/prisma.js";
import { assertTestDatabaseSafety } from "../../test/assert-test-database.js";
import { eventsService } from "../events/events.service.js";
import { BookingsService } from "./bookings.service.js";

// The real app and a real PostgreSQL database. Nothing is mocked, because the locks and the
// database rules are what these tests are about.

const TEST_PREFIX = "integ-bookings-";
const DAY = 24 * 60 * 60 * 1000;
const PRICE = 150_000;

let organizerId: string;
let buyer: string;
let otherBuyer: string;
let eventId: string;
let seatIds: number[];

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function createAccount(role: Role) {
  const { id } = await prisma.user.create({
    data: {
      email: `${TEST_PREFIX}${randomUUID()}@test.local`,
      passwordHash: "not-used",
      isEmailVerified: true,
      role,
    },
  });
  return { id, authorization: `Bearer ${signAccessToken({ userId: id })}` };
}

/** Publishes an event with 6 seats and a limit of 3 tickets per person. */
async function createEvent(salesOpenInDays = -1): Promise<string> {
  const { id } = await eventsService.create(organizerId, {
    title: "Mumbai Nights",
    category: "CONCERT",
    venue: "Harbour Arena",
    city: "Mumbai",
    startsAt: new Date(Date.now() + 30 * DAY),
    salesOpenAt: new Date(Date.now() + salesOpenInDays * DAY),
    ticketLimit: 3,
    layout: {
      priceTiers: [{ name: "Standard", price: PRICE }],
      sections: [{ name: "Main", tier: "Standard", rows: 1, seatsPerRow: 6 }],
    },
  });
  await eventsService.publish(id, organizerId);
  return id;
}

function hold(authorization: string, seats: number[], event = eventId) {
  return request(app)
    .post(`/api/events/${event}/holds`)
    .set("Authorization", authorization)
    .send({ seatIds: seats });
}

function getBooking(id: string, authorization: string) {
  return request(app).get(`/api/bookings/${id}`).set("Authorization", authorization);
}

function listBookings(authorization: string, query = "") {
  return request(app).get(`/api/bookings${query}`).set("Authorization", authorization);
}

function cancel(id: string, authorization: string) {
  return request(app).delete(`/api/bookings/${id}`).set("Authorization", authorization);
}

/** The status of each seat, in order, as anyone can see it. */
async function seatStatuses(): Promise<string[]> {
  const res = await request(app).get(`/api/events/${eventId}/seats`);
  expect(res.status).toBe(200);
  return res.body.data.map((seat: { status: string }) => seat.status);
}

/** Makes a hold run out now instead of in 10 minutes. */
async function expireHold(bookingId: string): Promise<void> {
  // A full minute, because the clocks of this computer and the database can differ
  const past = new Date(Date.now() - 60_000);
  await prisma.booking.update({ where: { id: bookingId }, data: { expiresAt: past } });
  await prisma.seat.updateMany({
    where: { currentBookingId: bookingId },
    data: { holdExpiresAt: past },
  });
}

/** What a successful payment will do. */
async function markAsPaid(bookingId: string): Promise<void> {
  await prisma.booking.update({ where: { id: bookingId }, data: { status: "CONFIRMED" } });
  await prisma.seat.updateMany({
    where: { currentBookingId: bookingId },
    data: { status: "SOLD", holdExpiresAt: null },
  });
}

/** Signs in this many new buyers and returns their Authorization headers. */
async function createBuyers(count: number): Promise<string[]> {
  const accounts = await Promise.all(Array.from({ length: count }, () => createAccount("BUYER")));
  return accounts.map((account) => account.authorization);
}

/** How many responses had each result, for example { "201": 1, SEAT_TAKEN: 19 }. */
function countResults(responses: request.Response[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const res of responses) {
    const result = res.body.error?.code ?? String(res.status);
    counts[result] = (counts[result] ?? 0) + 1;
  }
  return counts;
}

async function deleteTestData(): Promise<void> {
  const email = { startsWith: TEST_PREFIX };
  // Also deletes their seats and bookings
  await prisma.event.deleteMany({ where: { organizer: { email } } });
  await prisma.user.deleteMany({ where: { email } });
}

beforeAll(async () => {
  assertTestDatabaseSafety();
  await deleteTestData();
  organizerId = (await createAccount("ORGANIZER")).id;
  buyer = (await createAccount("BUYER")).authorization;
  otherBuyer = (await createAccount("BUYER")).authorization;
}, 30_000);

beforeEach(async () => {
  eventId = await createEvent();
  const seats = await prisma.seat.findMany({ where: { eventId }, orderBy: { id: "asc" } });
  seatIds = seats.map((seat) => seat.id);
}, 30_000);

afterAll(deleteTestData, 30_000);

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("holding seats", { timeout: 30_000 }, () => {
  it("reserves the seats for 10 minutes at the price in the database", async () => {
    const res = await hold(buyer, [seatIds[0], seatIds[1]]);

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      status: "PENDING",
      total: 2 * PRICE,
      currency: "INR",
      event: { id: eventId },
      seats: [
        { rowLabel: "A", number: 1, price: PRICE },
        { rowLabel: "A", number: 2, price: PRICE },
      ],
    });
    const { createdAt, expiresAt, payBefore } = res.body.data;
    expect(Date.parse(expiresAt) - Date.parse(createdAt)).toBe(10 * 60 * 1000);
    expect(Date.parse(payBefore) - Date.parse(createdAt)).toBe(9 * 60 * 1000);

    expect((await seatStatuses()).slice(0, 3)).toEqual(["HELD", "HELD", "AVAILABLE"]);
  });

  it("gives a group all of its seats or none", async () => {
    await hold(buyer, [seatIds[1]]);

    const res = await hold(otherBuyer, [seatIds[0], seatIds[1], seatIds[2]]);

    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({
      code: "SEAT_TAKEN",
      details: { seatIds: [seatIds[1]] },
    });
    expect((await seatStatuses()).slice(0, 3)).toEqual(["AVAILABLE", "HELD", "AVAILABLE"]);
  });

  it("lets the next person take a seat whose hold has run out", async () => {
    const first = await hold(buyer, [seatIds[0], seatIds[1]]);
    await expireHold(first.body.data.id);
    expect((await seatStatuses())[0]).toBe("AVAILABLE");

    const second = await hold(otherBuyer, [seatIds[0]]);

    expect(second.status).toBe(201);
    expect((await getBooking(first.body.data.id, buyer)).body.data.status).toBe("EXPIRED");
    const claims = await prisma.bookingSeat.findMany({
      where: { seatId: seatIds[0], active: true },
    });
    expect(claims.map((claim) => claim.bookingId)).toEqual([second.body.data.id]);
  });

  it("refuses seats before sales open", async () => {
    const event = await createEvent(1);
    const seat = await prisma.seat.findFirstOrThrow({ where: { eventId: event } });

    const res = await hold(buyer, [seat.id], event);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("SALE_NOT_OPEN");
  });

  it("refuses more seats than the ticket limit", async () => {
    const res = await hold(buyer, seatIds.slice(0, 4));

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("TICKET_LIMIT");
  });

  it("refuses seats that belong to another event", async () => {
    const otherEvent = await createEvent();

    expect((await hold(buyer, [seatIds[0]], otherEvent)).status).toBe(404);
  });

  it("refuses the same seat twice, and people who are not signed in", async () => {
    expect((await hold(buyer, [seatIds[0], seatIds[0]])).status).toBe(400);
    expect((await request(app).post(`/api/events/${eventId}/holds`).send({ seatIds })).status).toBe(
      401,
    );
  });
});

describe("many requests at once", { timeout: 60_000 }, () => {
  it("gives one seat to exactly one of 20 buyers", async () => {
    const buyers = await createBuyers(20);

    const responses = await Promise.all(buyers.map((person) => hold(person, [seatIds[0]])));

    expect(countResults(responses)).toEqual({ "201": 1, SEAT_TAKEN: 19 });
    expect(await prisma.booking.count({ where: { eventId } })).toBe(1);
  });

  it("gives one seat to exactly one buyer when 10 servers try at once", async () => {
    // Within one server, requests for a seat take turns. Every service here has its own turns, as
    // separate servers do, so only the locks in PostgreSQL stand between them.
    const buyers = await Promise.all(Array.from({ length: 10 }, () => createAccount("BUYER")));

    const results = await Promise.allSettled(
      buyers.map(({ id }) => new BookingsService().holdSeats(id, eventId, [seatIds[0]])),
    );

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    for (const result of results) {
      if (result.status === "rejected") expect(result.reason).toMatchObject({ code: "SEAT_TAKEN" });
    }
    expect(await prisma.booking.count({ where: { eventId } })).toBe(1);
  });

  it("gives an expired seat to exactly one new buyer", async () => {
    await expireHold((await hold(buyer, [seatIds[0]])).body.data.id);
    const buyers = await createBuyers(10);

    const responses = await Promise.all(buyers.map((person) => hold(person, [seatIds[0]])));

    expect(countResults(responses)).toEqual({ "201": 1, SEAT_TAKEN: 9 });
  });

  it("handles overlapping groups without a deadlock or a half-finished booking", async () => {
    const [a, b, c, d, e, f] = seatIds;
    // Every group shares a seat with the others, so only one buyer can win. The seats are
    // listed in different orders, which is what causes deadlocks without a fixed lock order.
    const groups = [
      [a, b, c],
      [e, d, c],
      [f, a, e],
    ];
    const buyers = await createBuyers(12);

    const responses = await Promise.all(
      buyers.map((person, index) => hold(person, groups[index % groups.length])),
    );

    expect(countResults(responses)).toEqual({ "201": 1, SEAT_TAKEN: 11 });
    expect((await seatStatuses()).filter((status) => status === "HELD")).toHaveLength(3);
    expect(await prisma.bookingSeat.count({ where: { booking: { eventId } } })).toBe(3);
  });

  it("makes one booking when a buyer sends the same request 5 times", async () => {
    const seats = [seatIds[0], seatIds[1]];

    const responses = await Promise.all(Array.from({ length: 5 }, () => hold(buyer, seats)));

    expect(countResults(responses)).toEqual({ "201": 5 });
    expect(new Set(responses.map((res) => res.body.data.id)).size).toBe(1);
    expect(await prisma.booking.count({ where: { eventId } })).toBe(1);
  });

  it("does not let one buyer get around the limit with parallel requests", async () => {
    const responses = await Promise.all(seatIds.map((id) => hold(buyer, [id])));

    expect(countResults(responses)).toEqual({ "201": 1, ACTIVE_HOLD_EXISTS: 5 });
  });

  it("cannot double book even if the code has a bug, because the database refuses", async () => {
    const { id } = (await hold(buyer, [seatIds[0]])).body.data;
    const { userId } = await prisma.booking.findUniqueOrThrow({ where: { id } });

    const secondBooking = prisma.booking.create({
      data: {
        userId,
        eventId,
        status: "CONFIRMED",
        total: PRICE,
        expiresAt: new Date(),
        seats: { create: { seatId: seatIds[0], price: PRICE } },
      },
    });

    await expect(secondBooking).rejects.toMatchObject({ code: "P2002" });
  });
});

describe("limits for one buyer", { timeout: 30_000 }, () => {
  it("allows one unpaid hold per event at a time", async () => {
    const first = (await hold(buyer, [seatIds[0]])).body.data;

    const second = await hold(buyer, [seatIds[1]]);

    expect(second.status).toBe(409);
    expect(second.body.error).toMatchObject({
      code: "ACTIVE_HOLD_EXISTS",
      details: { bookingId: first.id },
    });
  });

  it("replaces the buyer's own hold after it has run out", async () => {
    const first = (await hold(buyer, [seatIds[0], seatIds[1]])).body.data;
    await expireHold(first.id);

    const second = await hold(buyer, [seatIds[1], seatIds[2]]);

    expect(second.status).toBe(201);
    expect((await seatStatuses()).slice(0, 3)).toEqual(["AVAILABLE", "HELD", "HELD"]);
    expect(await prisma.booking.findUnique({ where: { id: first.id } })).toMatchObject({
      status: "EXPIRED",
    });
  });

  it("counts tickets the buyer already paid for", async () => {
    await markAsPaid((await hold(buyer, [seatIds[0], seatIds[1]])).body.data.id);

    const tooMany = await hold(buyer, [seatIds[2], seatIds[3]]);
    expect(tooMany.status).toBe(422);
    expect(tooMany.body.error).toMatchObject({
      code: "TICKET_LIMIT",
      details: { ticketLimit: 3, alreadyBought: 2 },
    });

    expect((await hold(buyer, [seatIds[2]])).status).toBe(201);
  });

  it("allows 3 unpaid holds in an hour, even if they were cancelled", async () => {
    for (let count = 0; count < 3; count += 1) {
      const res = await hold(buyer, [seatIds[0]]);
      expect(res.status).toBe(201);
      await cancel(res.body.data.id, buyer);
    }

    const fourth = await hold(buyer, [seatIds[0]]);
    expect(fourth.status).toBe(429);
    expect(fourth.body.error.code).toBe("HOLD_LIMIT");
    const waitSeconds = Number(fourth.headers["retry-after"]);
    expect(waitSeconds).toBeGreaterThan(58 * 60);
    expect(waitSeconds).toBeLessThanOrEqual(60 * 60);

    await prisma.booking.updateMany({
      where: { eventId },
      data: { createdAt: new Date(Date.now() - 61 * 60 * 1000) },
    });
    expect((await hold(buyer, [seatIds[0]])).status).toBe(201);
  });
});

describe("a buyer's booking", { timeout: 30_000 }, () => {
  it("is hidden from everyone else", async () => {
    const { id } = (await hold(buyer, [seatIds[0]])).body.data;

    expect((await getBooking(id, buyer)).status).toBe(200);
    expect((await getBooking(id, otherBuyer)).status).toBe(404);
    expect((await cancel(id, otherBuyer)).status).toBe(404);
    expect((await seatStatuses())[0]).toBe("HELD");
  });

  it("can be cancelled, which frees the seats at once", async () => {
    const { id } = (await hold(buyer, [seatIds[0]])).body.data;

    expect((await cancel(id, buyer)).body.data.status).toBe("CANCELLED");
    // Cancelling again has no extra effect
    expect((await cancel(id, buyer)).status).toBe(200);

    expect((await seatStatuses())[0]).toBe("AVAILABLE");
    expect((await hold(otherBuyer, [seatIds[0]])).status).toBe(201);
  });

  it("is listed with the buyer's other bookings, newest first", async () => {
    const newBuyer = (await createAccount("BUYER")).authorization;
    const otherEvent = await createEvent();
    const otherSeat = await prisma.seat.findFirstOrThrow({ where: { eventId: otherEvent } });
    const first = (await hold(newBuyer, [seatIds[0]])).body.data.id;
    const second = (await hold(newBuyer, [otherSeat.id], otherEvent)).body.data.id;
    await hold(otherBuyer, [seatIds[1]]);

    const all = await listBookings(newBuyer);
    expect(all.status).toBe(200);
    expect(all.body.data.map((booking: { id: string }) => booking.id)).toEqual([second, first]);
    expect(all.body.data[1]).toMatchObject({ status: "PENDING", total: PRICE, payment: null });

    const forOneEvent = await listBookings(newBuyer, `?eventId=${eventId}`);
    expect(forOneEvent.body.data.map((booking: { id: string }) => booking.id)).toEqual([first]);

    expect((await listBookings(newBuyer, "?eventId=not-an-id")).status).toBe(400);
    expect((await request(app).get("/api/bookings")).status).toBe(401);
  });

  it("cannot be cancelled once it is paid for", async () => {
    const { id } = (await hold(buyer, [seatIds[0]])).body.data;
    await markAsPaid(id);

    const res = await cancel(id, buyer);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("BOOKING_CONFIRMED");
    expect((await seatStatuses())[0]).toBe("SOLD");
  });

  it("does not free a seat that someone else has taken since", async () => {
    const { id } = (await hold(buyer, [seatIds[0], seatIds[1]])).body.data;
    await expireHold(id);
    await hold(otherBuyer, [seatIds[0]]);

    await cancel(id, buyer);

    expect((await seatStatuses())[0]).toBe("HELD");
  });
});
