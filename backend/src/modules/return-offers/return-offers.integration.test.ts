import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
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
import { OFFER_LIFETIME_MS } from "./return-offers.constants.js";
import { returnOffersService } from "./return-offers.service.js";

const TEST_PREFIX = "integ-return-offers-";
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

type Account = Awaited<ReturnType<typeof createAccount>>;

let organizerId: string;

// ─── Helpers ─────────────────────────────────────────────────────────────────

const newBuyer = () => createAccount(TEST_PREFIX, "BUYER");

/** Sends a request that has to work, and returns its data. */
async function send(method: "get" | "post" | "delete", path: string, { authorization }: Account) {
  const res = await request(app)[method](path).set("Authorization", authorization);
  if (res.status !== 200) throw new Error(`${method} ${path}: ${JSON.stringify(res.body)}`);
  return res.body.data;
}

/** One person has all 4 tickets of the event. */
async function createSoldOutEvent() {
  const seller = await newBuyer();
  const event = await createEventOnSale(organizerId);
  await payForBooking(await holdSeats(seller.authorization, event.id, event.seatIds));
  const tickets = await prisma.ticket.findMany({
    where: { ownerId: seller.id },
    orderBy: { bookingSeat: { seatId: "asc" } },
  });
  return { id: event.id, seller, ticketIds: tickets.map((ticket) => ticket.id) };
}

const list = (ticketId: string, seller: Account) =>
  send("post", `/api/tickets/${ticketId}/return`, seller);

const withdraw = (ticketId: string, { authorization }: Account) =>
  request(app).delete(`/api/tickets/${ticketId}/return`).set("Authorization", authorization);

const placeOf = (eventId: string, person: Account) =>
  send("get", `/api/events/${eventId}/waitlist`, person);

const join = (eventId: string, person: Account) =>
  send("post", `/api/events/${eventId}/waitlist`, person);

const leave = (eventId: string, person: Account) =>
  send("delete", `/api/events/${eventId}/waitlist`, person);

const decline = (offerId: string, { authorization }: Account) =>
  request(app).delete(`/api/return-offers/${offerId}`).set("Authorization", authorization);

/** New people who join one after the other. */
async function addToWaitlist(eventId: string, count: number): Promise<Account[]> {
  const people: Account[] = [];
  for (let i = 0; i < count; i += 1) {
    const person = await newBuyer();
    await join(eventId, person);
    people.push(person);
  }
  return people;
}

const handOut = () => returnOffersService.handOut();

/** As if the 10 minutes had passed. Usually, our email arrived right at the start of them. */
async function runOut(offerId: string, { emailSentMinutesAgo = 11 as number | null } = {}) {
  if (emailSentMinutesAgo !== null) {
    await prisma.outboxEmail.updateMany({
      where: { kind: "TICKET_OFFER", subjectId: offerId },
      data: { status: "SENT", closedAt: new Date(Date.now() - emailSentMinutesAgo * MINUTE) },
    });
  }
  await prisma.returnOffer.update({
    where: { id: offerId },
    data: { expiresAt: new Date(Date.now() - MINUTE) },
  });
}

const openOffers = (eventId: string) =>
  prisma.returnOffer.findMany({ where: { status: "OFFERED", entry: { eventId } } });

beforeAll(async () => {
  assertTestDatabaseSafety();
  await deleteAccounts(TEST_PREFIX);
  organizerId = (await createAccount(TEST_PREFIX, "ORGANIZER")).id;
}, 30_000);

// The job looks at every event, so nothing may be left over from the test before
beforeEach(async () => {
  await prisma.event.deleteMany({ where: { organizerId } });
});

afterAll(() => deleteAccounts(TEST_PREFIX), 30_000);

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("offering a returned ticket", { timeout: 60_000 }, () => {
  it("goes to the person who has waited longest, for 10 minutes", async () => {
    const { id, seller, ticketIds } = await createSoldOutEvent();
    const [first, second] = await addToWaitlist(id, 2);
    await list(ticketIds[0], seller);

    await handOut();

    const { status, offer } = await placeOf(id, first);
    expect(status).toBe("WAITING");
    expect(offer).toMatchObject({
      section: "Main",
      rowLabel: "A",
      number: 1,
      tier: "Standard",
      price: SEAT_PRICE,
      currency: "INR",
    });
    const timeLeft = Date.parse(offer.expiresAt) - Date.now();
    expect(Math.abs(timeLeft - OFFER_LIFETIME_MS)).toBeLessThan(MINUTE);
    expect((await placeOf(id, second)).offer).toBeNull();
    const ticketReturn = await send("get", `/api/tickets/${ticketIds[0]}/return`, seller);
    expect(ticketReturn).toMatchObject({ status: "LISTED", offeredUntil: offer.expiresAt });
  });

  it("gives 3 tickets to the first 3 people, with 5 servers working at once", async () => {
    const { id, seller, ticketIds } = await createSoldOutEvent();
    const people = await addToWaitlist(id, 5);
    for (const ticketId of ticketIds.slice(0, 3)) await list(ticketId, seller);

    await Promise.all(Array.from({ length: 5 }, handOut));
    // A server that finds another one at work leaves the rest for its next run
    await handOut();

    const offers = await openOffers(id);
    expect(offers).toHaveLength(3);
    expect(new Set(offers.map((offer) => offer.returnId)).size).toBe(3);
    const places = await Promise.all(people.map((person) => placeOf(id, person)));
    expect(places.map((place) => place.offer !== null)).toEqual([true, true, true, false, false]);
  });

  it("never offers a ticket to its seller", async () => {
    const { id, seller, ticketIds } = await createSoldOutEvent();
    await join(id, seller);
    await list(ticketIds[0], seller);

    await handOut();
    expect(await openOffers(id)).toHaveLength(0);

    const [visitor] = await addToWaitlist(id, 1);
    await handOut();
    expect((await placeOf(id, visitor)).offer).not.toBeNull();
  });

  it("skips someone who has as many tickets as the event allows", async () => {
    const [seller, collector] = [await newBuyer(), await newBuyer()];
    const { id, seatIds } = await createEventOnSale(organizerId);
    await payForBooking(await holdSeats(seller.authorization, id, seatIds.slice(0, 3)));
    await payForBooking(await holdSeats(collector.authorization, id, seatIds.slice(3)));
    await join(id, collector);
    const [visitor] = await addToWaitlist(id, 1);
    await prisma.event.update({ where: { id }, data: { ticketLimit: 1 } });
    const ticket = await prisma.ticket.findFirstOrThrow({ where: { ownerId: seller.id } });
    await list(ticket.id, seller);

    await handOut();

    expect((await placeOf(id, collector)).offer).toBeNull();
    expect((await placeOf(id, visitor)).offer).not.toBeNull();
  });

  it("stops when 10 minutes no longer fit in before returns close", async () => {
    const { id, seller, ticketIds } = await createSoldOutEvent();
    await addToWaitlist(id, 1);
    await list(ticketIds[0], seller);
    const startsIn = (milliseconds: number) =>
      prisma.event.update({
        where: { id },
        data: { startsAt: new Date(Date.now() + milliseconds) },
      });

    await startsIn(24 * HOUR + 5 * MINUTE);
    await handOut();
    expect(await openOffers(id)).toHaveLength(0);

    await startsIn(24 * HOUR + 15 * MINUTE);
    await handOut();
    expect(await openOffers(id)).toHaveLength(1);
  });
});

describe("the end of an offer", { timeout: 60_000 }, () => {
  it("passes the ticket on when the time runs out, and costs the person their place", async () => {
    const { id, seller, ticketIds } = await createSoldOutEvent();
    const [first, second] = await addToWaitlist(id, 2);
    await list(ticketIds[0], seller);
    await handOut();
    const { offer } = await placeOf(id, first);

    await runOut(offer.id);
    // Even before the job has noticed it
    expect(await placeOf(id, first)).toMatchObject({ status: "MISSED", offer: null });
    await handOut();

    expect(await placeOf(id, first)).toMatchObject({ status: "MISSED", offer: null });
    expect((await placeOf(id, second)).offer).toMatchObject({ number: offer.number });
    expect(await join(id, first)).toMatchObject({ status: "WAITING", peopleAhead: 1 });
  });

  it.each([
    ["never went out", null],
    ["went out too late", 3],
  ])("costs nobody their place if our email %s", async (_, emailSentMinutesAgo) => {
    const { id, seller, ticketIds } = await createSoldOutEvent();
    const [first, second] = await addToWaitlist(id, 2);
    await list(ticketIds[0], seller);
    await handOut();

    await runOut((await placeOf(id, first)).offer.id, { emailSentMinutesAgo });
    expect(await placeOf(id, first)).toMatchObject({
      status: "WAITING",
      peopleAhead: 0,
      offer: null,
    });

    // The next person is asked, so the ticket does not wait for the first one again and again
    await handOut();
    expect((await placeOf(id, first)).offer).toBeNull();
    const { offer } = await placeOf(id, second);
    expect(offer).not.toBeNull();

    // But if that person does not want it, the first one gets another chance
    await runOut(offer.id);
    await handOut();
    expect((await placeOf(id, second)).status).toBe("MISSED");
    expect((await placeOf(id, first)).offer).not.toBeNull();
  });

  it("lets someone join again right after they missed it, before the job has run", async () => {
    const { id, seller, ticketIds } = await createSoldOutEvent();
    const [first] = await addToWaitlist(id, 2);
    await list(ticketIds[0], seller);
    await handOut();
    await runOut((await placeOf(id, first)).offer.id);

    expect(await join(id, first)).toMatchObject({ status: "WAITING", peopleAhead: 1 });
    await handOut();
    expect((await placeOf(id, first)).status).toBe("WAITING");
  });

  it("keeps the place of someone who says no, but does not ask them again", async () => {
    const { id, seller, ticketIds } = await createSoldOutEvent();
    const [person] = await addToWaitlist(id, 1);
    await list(ticketIds[0], seller);
    await handOut();
    const { offer } = await placeOf(id, person);

    expect((await decline(offer.id, person)).status).toBe(200);
    expect((await decline(offer.id, person)).status).toBe(200);
    await handOut();
    expect(await placeOf(id, person)).toMatchObject({
      status: "WAITING",
      peopleAhead: 0,
      offer: null,
    });

    // Another ticket is a new question
    await list(ticketIds[1], seller);
    await handOut();
    expect((await placeOf(id, person)).offer).toMatchObject({ number: 2 });
  });

  it("cannot be decided by others, or after it has run out", async () => {
    const { id, seller, ticketIds } = await createSoldOutEvent();
    const [person, stranger] = await addToWaitlist(id, 2);
    await list(ticketIds[0], seller);
    await handOut();
    const { offer } = await placeOf(id, person);

    expect((await decline(offer.id, stranger)).status).toBe(404);
    expect((await request(app).delete(`/api/return-offers/${offer.id}`)).status).toBe(401);
    await runOut(offer.id);
    const late = await decline(offer.id, person);
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe("OFFER_OVER");
  });

  it("passes the ticket on when the person leaves the waitlist", async () => {
    const { id, seller, ticketIds } = await createSoldOutEvent();
    const [first, second] = await addToWaitlist(id, 2);
    await list(ticketIds[0], seller);
    await handOut();

    expect(await leave(id, first)).toMatchObject({ status: "LEFT", offer: null });
    await handOut();

    expect((await placeOf(id, second)).offer).not.toBeNull();
  });
});

describe("taking a ticket back", { timeout: 60_000 }, () => {
  it("lets the person who is deciding finish, and asks nobody after them", async () => {
    const { id, seller, ticketIds } = await createSoldOutEvent();
    const [person, next] = await addToWaitlist(id, 2);
    await list(ticketIds[0], seller);
    await handOut();

    const waiting = await withdraw(ticketIds[0], seller);
    expect(waiting.status).toBe(200);
    expect(waiting.body.data).toMatchObject({ status: "LISTED", isEnding: true });
    const { offer } = await placeOf(id, person);
    expect(offer).not.toBeNull();

    await runOut(offer.id);
    // Even before the job has noticed it
    const ticketReturn = await send("get", `/api/tickets/${ticketIds[0]}/return`, seller);
    expect(ticketReturn).toMatchObject({ status: "NOT_LISTED", isEnding: false });
    await handOut();
    expect((await placeOf(id, next)).offer).toBeNull();
    expect(
      await prisma.ticketReturn.findFirst({ where: { ticketId: ticketIds[0] } }),
    ).toMatchObject({ status: "CANCELLED" });
  });

  it("can be called off, and then the next person is asked after all", async () => {
    const { id, seller, ticketIds } = await createSoldOutEvent();
    const [person, next] = await addToWaitlist(id, 2);
    await list(ticketIds[0], seller);
    await handOut();
    await withdraw(ticketIds[0], seller);

    expect(await list(ticketIds[0], seller)).toMatchObject({ status: "LISTED", isEnding: false });

    await decline((await placeOf(id, person)).offer.id, person);
    await handOut();
    expect((await placeOf(id, next)).offer).not.toBeNull();
  });

  it("and offering it at the same moment never both work", async () => {
    const { id, seller, ticketIds } = await createSoldOutEvent();
    await addToWaitlist(id, 4);
    for (const ticketId of ticketIds) await list(ticketId, seller);

    const [answers] = await Promise.all([
      Promise.all(ticketIds.map((ticketId) => withdraw(ticketId, seller))),
      handOut(),
    ]);
    await handOut();

    expect(answers.map((res) => res.status)).toEqual([200, 200, 200, 200]);
    const kept = answers.filter((res) => res.body.data.status === "NOT_LISTED");
    // The seller was told about every offer that is still open
    expect(answers.filter((res) => res.body.data.isEnding)).toHaveLength(4 - kept.length);
    expect(await openOffers(id)).toHaveLength(4 - kept.length);
  });
});
