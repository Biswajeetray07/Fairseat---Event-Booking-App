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

const TEST_PREFIX = "integ-waitlist-";
const DAY = 24 * 60 * 60 * 1000;

type Account = Awaited<ReturnType<typeof createAccount>>;

let organizerId: string;

// ─── Helpers ─────────────────────────────────────────────────────────────────

const newBuyer = () => createAccount(TEST_PREFIX, "BUYER");

/** One buyer has all the seats of the event. */
async function createSoldOutEvent(startsInDays?: number) {
  const buyer = await newBuyer();
  const event = await createEventOnSale(organizerId, startsInDays);
  await payForBooking(await holdSeats(buyer.authorization, event.id, event.seatIds));
  return { ...event, buyer };
}

const getPlace = (eventId: string, { authorization }: Account) =>
  request(app).get(`/api/events/${eventId}/waitlist`).set("Authorization", authorization);

const join = (eventId: string, { authorization }: Account) =>
  request(app).post(`/api/events/${eventId}/waitlist`).set("Authorization", authorization);

const leave = (eventId: string, { authorization }: Account) =>
  request(app).delete(`/api/events/${eventId}/waitlist`).set("Authorization", authorization);

beforeAll(async () => {
  assertTestDatabaseSafety();
  await deleteAccounts(TEST_PREFIX);
  organizerId = (await createAccount(TEST_PREFIX, "ORGANIZER")).id;
}, 30_000);

afterAll(() => deleteAccounts(TEST_PREFIX), 30_000);

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("the order of the waitlist", { timeout: 60_000 }, () => {
  it("is the order in which people joined", async () => {
    const { id } = await createSoldOutEvent();
    const [first, second] = [await newBuyer(), await newBuyer()];
    expect((await getPlace(id, first)).body.data).toMatchObject({
      status: "NOT_JOINED",
      peopleAhead: null,
    });

    const firstAnswer = await join(id, first);
    const secondAnswer = await join(id, second);

    expect(firstAnswer.status).toBe(200);
    expect(firstAnswer.body.data).toMatchObject({ status: "WAITING", peopleAhead: 0 });
    expect(secondAnswer.body.data).toMatchObject({ status: "WAITING", peopleAhead: 1 });
  });

  it("gives 10 people who join at once 10 different places", async () => {
    const { id } = await createSoldOutEvent();
    const people = await Promise.all(Array.from({ length: 10 }, newBuyer));

    await Promise.all(people.map((person) => join(id, person)));

    const places = await Promise.all(people.map((person) => getPlace(id, person)));
    const peopleAhead = places.map((res) => res.body.data.peopleAhead as number);
    expect(peopleAhead.sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("does not change when someone joins again and again", async () => {
    const { id } = await createSoldOutEvent();
    const [first, second] = [await newBuyer(), await newBuyer()];
    await Promise.all([1, 2, 3].map(() => join(id, first)));
    await join(id, second);

    const again = await join(id, first);

    expect(again.body.data).toMatchObject({ status: "WAITING", peopleAhead: 0 });
    expect(await prisma.waitlistEntry.count({ where: { eventId: id } })).toBe(2);
  });

  it("moves up when someone leaves, who starts at the back after joining again", async () => {
    const { id } = await createSoldOutEvent();
    const [first, second] = [await newBuyer(), await newBuyer()];
    await join(id, first);
    await join(id, second);

    const left = await leave(id, first);

    expect(left.body.data).toMatchObject({ status: "LEFT", peopleAhead: null });
    expect((await leave(id, first)).status).toBe(200);
    expect((await getPlace(id, second)).body.data.peopleAhead).toBe(0);
    expect((await join(id, first)).body.data).toMatchObject({ status: "WAITING", peopleAhead: 1 });
  });
});

describe("joining the waitlist", { timeout: 60_000 }, () => {
  it("is refused while a seat is free, which includes a hold that ran out", async () => {
    const [holder, visitor] = [await newBuyer(), await newBuyer()];
    const { id, seatIds } = await createEventOnSale(organizerId);
    expect((await join(id, visitor)).body.error.code).toBe("SEATS_AVAILABLE");

    await holdSeats(holder.authorization, id, seatIds);
    expect((await join(id, visitor)).status).toBe(200);
    await leave(id, visitor);

    await prisma.seat.update({
      where: { id: seatIds[0] },
      data: { holdExpiresAt: new Date(Date.now() - DAY) },
    });
    const res = await join(id, visitor);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("SEATS_AVAILABLE");
  });

  it("is refused for someone who has as many tickets as the event allows", async () => {
    const { id, buyer } = await createSoldOutEvent();
    // The fixture sold all 4 seats to this buyer
    await prisma.event.update({ where: { id }, data: { ticketLimit: 4 } });

    const res = await join(id, buyer);

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("TICKET_LIMIT");
  });

  it("is refused before ticket sales open and in the last 24 hours", async () => {
    const visitor = await newBuyer();
    const early = await createEventOnSale(organizerId);
    await prisma.event.update({
      where: { id: early.id },
      data: { salesOpenAt: new Date(Date.now() + DAY) },
    });
    const late = await createSoldOutEvent(0.5);

    expect((await join(early.id, visitor)).body.error.code).toBe("SALE_NOT_OPEN");
    expect((await join(late.id, visitor)).body.error.code).toBe("WAITLIST_CLOSED");
  });

  it("needs an account and an event that exists", async () => {
    const { id } = await createEventOnSale(organizerId);
    const visitor = await newBuyer();

    expect((await request(app).post(`/api/events/${id}/waitlist`)).status).toBe(401);
    expect((await request(app).get(`/api/events/${id}/waitlist`)).status).toBe(401);
    expect((await join("no-such-event", visitor)).status).toBe(404);
    expect((await getPlace("no-such-event", visitor)).status).toBe(404);
  });
});
