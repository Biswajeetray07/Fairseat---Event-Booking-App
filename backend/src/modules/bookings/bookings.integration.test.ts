import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import app from "../../app.js";
import type { Role } from "../../generated/prisma/client.js";
import { signAccessToken } from "../../lib/jwt.js";
import { prisma } from "../../lib/prisma.js";
import { assertTestDatabaseSafety } from "../../test/assert-test-database.js";
import { eventsService } from "../events/events.service.js";

// The real app and a real PostgreSQL database. Nothing is mocked.
//
// These rules must hold in every version of booking. Requests run one at a time here. The
// test with many buyers at once comes with the safe version, because the naive one fails it.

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
  const past = new Date(Date.now() - 1000);
  await prisma.booking.update({ where: { id: bookingId }, data: { expiresAt: past } });
  await prisma.seat.updateMany({
    where: { currentBookingId: bookingId },
    data: { holdExpiresAt: past },
  });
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
    const before = Date.now();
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
    const heldFor = new Date(res.body.data.expiresAt).getTime() - before;
    expect(heldFor).toBeGreaterThanOrEqual(10 * 60 * 1000);
    expect(heldFor).toBeLessThan(11 * 60 * 1000);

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

  it("does not free a seat that someone else has taken since", async () => {
    const { id } = (await hold(buyer, [seatIds[0], seatIds[1]])).body.data;
    await expireHold(id);
    await hold(otherBuyer, [seatIds[0]]);

    await cancel(id, buyer);

    expect((await seatStatuses())[0]).toBe("HELD");
  });
});
