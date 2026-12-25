import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createFakePay, type FakePayment } from "../../../fake-pay/app.js";
import app from "../../app.js";
import { env } from "../../config/env.js";
import { prisma } from "../../lib/prisma.js";
import { assertTestDatabaseSafety } from "../../test/assert-test-database.js";
import {
  createAccount,
  createEventOnSale,
  deleteAccounts,
  holdSeats,
  SEAT_PRICE,
} from "../../test/booking-fixtures.js";
import { bookingsRepository } from "../bookings/bookings.repository.js";
import { checkOpenPayments, sendDueRefunds } from "../payments/payments.jobs.js";
import { paymentsService } from "../payments/payments.service.js";
import { returnOffersService } from "./return-offers.service.js";

// The real app and database, with checkouts and refunds at our fake payment provider

const TEST_PREFIX = "integ-offer-purchase-";
const MINUTE = 60 * 1000;

type Account = Awaited<ReturnType<typeof createAccount>>;

let organizerId: string;
let fakePay: ReturnType<typeof createFakePay>;
let fakePayServer: Server;

// ─── Helpers ─────────────────────────────────────────────────────────────────

const newBuyer = () => createAccount(TEST_PREFIX, "BUYER");
const handOut = () => returnOffersService.handOut();

const call = (method: "get" | "post" | "delete", path: string, { authorization }: Account) =>
  request(app)[method](path).set("Authorization", authorization);

/** Sends a request that has to work, and returns its data. */
async function send(method: "get" | "post" | "delete", path: string, person: Account) {
  const res = await call(method, path, person);
  if (res.status >= 300) throw new Error(`${method} ${path}: ${JSON.stringify(res.body)}`);
  return res.body.data;
}

/** Pays on the checkout page. The provider has not told us about it yet. */
async function payAtProvider(bookingId: string, person: Account): Promise<FakePayment> {
  const res = await call("post", `/api/bookings/${bookingId}/payment`, person).set(
    "Idempotency-Key",
    randomUUID(),
  );
  expect(res.status).toBe(201);
  const payment = [...fakePay.payments.values()].find((one) => one.paymentId === res.body.data.id);
  if (!payment) throw new Error("The provider does not know this payment");
  payment.paid = true;
  return payment;
}

/** What happens when the provider tells us about a payment. */
const report = ({ paymentId, providerPaymentId, amount, currency }: FakePayment, changes = {}) =>
  paymentsService.handlePaid({ paymentId, providerPaymentId, amount, currency, ...changes });

const refundsAtProvider = (payment: FakePayment) => [...payment.refunds.values()];

/** The seller has seats 1 and 2, and a fan has seats 3 and 4. Everything is paid for. */
async function createSoldOutEvent() {
  const [seller, fan] = [await newBuyer(), await newBuyer()];
  const { id, seatIds } = await createEventOnSale(organizerId);
  const bookingId = await holdSeats(seller.authorization, id, seatIds.slice(0, 2));
  const payment = await payAtProvider(bookingId, seller);
  await report(payment);
  await report(await payAtProvider(await holdSeats(fan.authorization, id, seatIds.slice(2)), fan));
  const tickets = await prisma.ticket.findMany({
    where: { ownerId: seller.id },
    orderBy: { bookingSeat: { seatId: "asc" } },
  });
  return { id, seatIds, seller, bookingId, payment, ticketIds: tickets.map(({ id }) => id) };
}

async function addToWaitlist(eventId: string): Promise<Account> {
  const person = await newBuyer();
  await send("post", `/api/events/${eventId}/waitlist`, person);
  return person;
}

const list = (ticketId: string, seller: Account) =>
  send("post", `/api/tickets/${ticketId}/return`, seller);

const placeOf = (eventId: string, person: Account) =>
  send("get", `/api/events/${eventId}/waitlist`, person);

const reserve = (offerId: string, person: Account) =>
  call("post", `/api/return-offers/${offerId}/booking`, person);

/** Someone from the waitlist has an offer for the seller's first ticket. */
async function createOffer() {
  const event = await createSoldOutEvent();
  const person = await addToWaitlist(event.id);
  await list(event.ticketIds[0], event.seller);
  await handOut();
  const { offer } = await placeOf(event.id, person);
  return { ...event, person, offerId: offer.id as string };
}

/** The same, and they have paid for it. The provider has not told us about it yet. */
async function createPaidOffer() {
  const offer = await createOffer();
  const booking = await send("post", `/api/return-offers/${offer.offerId}/booking`, offer.person);
  const newBookingId: string = booking.id;
  return { ...offer, newBookingId, newPayment: await payAtProvider(newBookingId, offer.person) };
}

/** As if the 10 minutes had passed. */
async function runOut(offerId: string): Promise<void> {
  const expiresAt = new Date(Date.now() - MINUTE);
  const { bookingId } = await prisma.returnOffer.update({
    where: { id: offerId },
    data: { expiresAt },
  });
  if (bookingId) await prisma.booking.update({ where: { id: bookingId }, data: { expiresAt } });
}

/** Who can get in with this seat. It has to be exactly one person at any time. */
async function ownerOf(seatId: number): Promise<string> {
  const tickets = await prisma.ticket.findMany({
    where: { status: "VALID", bookingSeat: { seatId } },
    include: { bookingSeat: true },
  });
  const seat = await prisma.seat.findUniqueOrThrow({ where: { id: seatId } });
  expect(tickets).toHaveLength(1);
  expect(tickets[0].bookingSeat.active).toBe(true);
  expect(seat).toMatchObject({
    status: "SOLD",
    currentBookingId: tickets[0].bookingSeat.bookingId,
  });
  return tickets[0].ownerId;
}

/** Puts seats 3 and 4 back on sale, so there is something else to pick. */
async function freeFanSeats(seatIds: number[]): Promise<number[]> {
  const fanSeats = seatIds.slice(2);
  await prisma.ticket.updateMany({
    where: { bookingSeat: { seatId: { in: fanSeats } } },
    data: { status: "RETURNED" },
  });
  await prisma.bookingSeat.updateMany({
    where: { seatId: { in: fanSeats } },
    data: { active: false },
  });
  await prisma.seat.updateMany({
    where: { id: { in: fanSeats } },
    data: { status: "AVAILABLE", currentBookingId: null },
  });
  return fanSeats;
}

/** Resolves once this many transactions wait for a lock that another one has. */
async function untilWaiting(count: number): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const [{ waiting }] = await prisma.$queryRaw<{ waiting: number }[]>`
      SELECT COUNT(*)::int AS waiting FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'
    `;
    if (waiting >= count) return;
    await sleep(50);
  }
  throw new Error(`There were never ${count} transactions waiting`);
}

const bookingOf = (id: string, person: Account) => send("get", `/api/bookings/${id}`, person);

beforeAll(async () => {
  assertTestDatabaseSafety();
  await deleteAccounts(TEST_PREFIX);
  organizerId = (await createAccount(TEST_PREFIX, "ORGANIZER")).id;

  // The tests report payments themselves, so the provider's messages go nowhere
  fakePay = createFakePay({
    baseUrl: env.FAKE_PAY_URL,
    webhookUrl: "http://127.0.0.1:9/unused",
    secret: env.FAKE_PAY_SECRET,
  });
  fakePayServer = fakePay.app.listen(Number(new URL(env.FAKE_PAY_URL).port), "127.0.0.1");
  await once(fakePayServer, "listening");
}, 30_000);

// The job looks at every event, so nothing may be left over from the test before
beforeEach(() => prisma.event.deleteMany({ where: { organizerId } }), 30_000);

afterAll(async () => {
  fakePayServer?.close();
  await deleteAccounts(TEST_PREFIX);
}, 30_000);

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("buying a returned ticket", { timeout: 60_000 }, () => {
  it("moves the seat to the buyer, and then refunds the seller for that ticket", async () => {
    const sale = await createPaidOffer();
    const { id, seatIds, seller, person, ticketIds } = sale;
    expect(await ownerOf(seatIds[0])).toBe(seller.id);

    await report(sale.newPayment);

    expect(await ownerOf(seatIds[0])).toBe(person.id);
    expect(await ownerOf(seatIds[1])).toBe(seller.id);
    expect((await call("get", `/api/tickets/${ticketIds[0]}`, seller)).status).toBe(404);
    const [ticket] = await send("get", "/api/tickets", person);
    expect(ticket).toMatchObject({ number: 1, price: SEAT_PRICE, isListed: false });
    expect(ticket.id).not.toBe(ticketIds[0]);
    expect(await bookingOf(sale.newBookingId, person)).toMatchObject({
      status: "CONFIRMED",
      fromWaitlist: true,
      payment: { status: "SUCCEEDED", refund: null },
    });
    expect((await placeOf(id, person)).status).toBe("LEFT");

    // Only the price of the one ticket goes back, out of a payment for two
    expect(refundsAtProvider(sale.payment)).toEqual([]);
    await sendDueRefunds();
    await sendDueRefunds();
    expect(refundsAtProvider(sale.payment)).toEqual([SEAT_PRICE]);
    const booking = await bookingOf(sale.bookingId, seller);
    expect(booking).toMatchObject({ status: "CONFIRMED", payment: { refund: null } });
    expect(booking.seats.map((seat: { refund: unknown }) => seat.refund)).toEqual([
      { status: "SUCCEEDED", amount: SEAT_PRICE },
      null,
    ]);
  });

  it("happens once, even if the provider reports the payment 5 times at once", async () => {
    const sale = await createPaidOffer();

    await Promise.all(Array.from({ length: 5 }, () => report(sale.newPayment)));

    expect(await ownerOf(sale.seatIds[0])).toBe(sale.person.id);
    expect(await prisma.refund.count({ where: { ticketId: sale.ticketIds[0] } })).toBe(1);
    expect(await prisma.ticket.count({ where: { ownerId: sale.person.id } })).toBe(1);
  });

  it("refunds both tickets if both are sold at the same moment", async () => {
    const event = await createSoldOutEvent();
    const people = [await addToWaitlist(event.id), await addToWaitlist(event.id)];
    for (const ticketId of event.ticketIds) await list(ticketId, event.seller);
    await handOut();
    const payments = await Promise.all(
      people.map(async (person) => {
        const { offer } = await placeOf(event.id, person);
        const booking = await send("post", `/api/return-offers/${offer.id}/booking`, person);
        return payAtProvider(booking.id, person);
      }),
    );

    await Promise.all(payments.map((payment) => report(payment)));
    await sendDueRefunds();

    expect(await ownerOf(event.seatIds[0])).toBe(people[0].id);
    expect(await ownerOf(event.seatIds[1])).toBe(people[1].id);
    expect(refundsAtProvider(event.payment)).toEqual([SEAT_PRICE, SEAT_PRICE]);
  });

  it("lets the buyer return the ticket again", async () => {
    const sale = await createPaidOffer();
    await report(sale.newPayment);
    const [ticket] = await send("get", "/api/tickets", sale.person);

    expect(await list(ticket.id, sale.person)).toMatchObject({
      status: "LISTED",
      refundAmount: SEAT_PRICE,
    });
  });
});

describe("the booking for a returned ticket", { timeout: 60_000 }, () => {
  it("is the same one if the person asks again", async () => {
    const { id, offerId, person } = await createOffer();

    const answers = await Promise.all([1, 2, 3].map(() => reserve(offerId, person)));

    expect(answers.map((res) => res.status)).toEqual([201, 201, 201]);
    const { offer } = await placeOf(id, person);
    expect(new Set(answers.map((res) => res.body.data.id))).toEqual(new Set([offer.bookingId]));
    expect(answers[0].body.data).toMatchObject({
      status: "PENDING",
      total: SEAT_PRICE,
      expiresAt: offer.expiresAt,
      fromWaitlist: true,
    });
  });

  it("is refused for others, and once the offer is over", async () => {
    const { offerId, person } = await createOffer();

    expect((await reserve(offerId, await newBuyer())).status).toBe(404);
    await runOut(offerId);
    const late = await reserve(offerId, person);
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe("OFFER_OVER");
  });

  it("cannot exist next to another unpaid booking for the event", async () => {
    const { id, seatIds, offerId, person } = await createOffer();
    const fanSeats = await freeFanSeats(seatIds);
    const hold = () =>
      call("post", `/api/events/${id}/holds`, person).send({ seatIds: [fanSeats[0]] });

    const held = await hold();
    expect(held.status).toBe(201);
    expect((await reserve(offerId, person)).body.error.code).toBe("ACTIVE_HOLD_EXISTS");

    await send("delete", `/api/bookings/${held.body.data.id}`, person);
    expect((await reserve(offerId, person)).status).toBe(201);
    expect((await hold()).body.error.code).toBe("ACTIVE_HOLD_EXISTS");

    // Even if the job has not closed the offer yet
    await runOut(offerId);
    expect((await hold()).status).toBe(201);
  });

  it("does not free the seat of an old hold that is being paid at this moment", async () => {
    const { id, seatIds, offerId, person } = await createOffer();
    const [seatId] = await freeFanSeats(seatIds);
    const oldBookingId = await holdSeats(person.authorization, id, [seatId]);
    const payment = await payAtProvider(oldBookingId, person);
    const past = new Date(Date.now() - MINUTE);
    await prisma.booking.update({ where: { id: oldBookingId }, data: { expiresAt: past } });
    await prisma.seat.update({ where: { id: seatId }, data: { holdExpiresAt: past } });

    // While we keep the booking locked, the payment has the seat and waits for the booking.
    // Accepting the offer then sees an unpaid booking, and waits for the seat.
    const { settling, reserving } = await prisma.$transaction(
      async (tx) => {
        await bookingsRepository.lockBookings(tx, [oldBookingId]);
        const settling = report(payment);
        await untilWaiting(1);
        const reserving = reserve(offerId, person).then((res) => res);
        await untilWaiting(2);
        return { settling, reserving };
      },
      { timeout: 30_000 },
    );
    await settling;

    expect((await reserving).status).toBe(201);
    expect(await ownerOf(seatId)).toBe(person.id);
    expect((await bookingOf(oldBookingId, person)).status).toBe("CONFIRMED");
  });

  it("lets the ticket go to the next person when it is released", async () => {
    const { id, offerId, person } = await createOffer();
    const next = await addToWaitlist(id);
    const { id: bookingId } = (await reserve(offerId, person)).body.data;

    const released = await send("delete", `/api/bookings/${bookingId}`, person);
    await handOut();

    expect(released.status).toBe("CANCELLED");
    expect(await placeOf(id, person)).toMatchObject({ status: "WAITING", offer: null });
    expect((await placeOf(id, next)).offer).not.toBeNull();
  });

  it("ends when the person leaves the waitlist, and closes the checkout page", async () => {
    const { id, offerId, person } = await createOffer();
    const { id: bookingId } = (await reserve(offerId, person)).body.data;
    const payment = await payAtProvider(bookingId, person);
    payment.paid = false;

    await send("delete", `/api/events/${id}/waitlist`, person);
    await checkOpenPayments();

    expect((await bookingOf(bookingId, person)).status).toBe("CANCELLED");
    expect(payment.closed).toBe(true);
  });
});

describe("a payment that comes too late", { timeout: 60_000 }, () => {
  /** The buyer gets everything back, and the seller has lost nothing. */
  async function expectFullRefund(
    sale: Awaited<ReturnType<typeof createPaidOffer>>,
    reason: string,
  ): Promise<void> {
    const { payment } = await bookingOf(sale.newBookingId, sale.person);
    expect(payment.refund).toMatchObject({ amount: SEAT_PRICE, reason });
    expect(await ownerOf(sale.seatIds[0])).toBe(sale.seller.id);
    await sendDueRefunds();
    expect(refundsAtProvider(sale.newPayment)).toEqual([SEAT_PRICE]);
    expect(refundsAtProvider(sale.payment)).toEqual([]);
  }

  it("is refunded if the ticket has gone to the next person, who can still buy it", async () => {
    const sale = await createPaidOffer();
    const next = await addToWaitlist(sale.id);
    await runOut(sale.offerId);
    await handOut();

    await report(sale.newPayment);

    await expectFullRefund(sale, "OFFER_OVER");
    const { offer } = await placeOf(sale.id, next);
    const booking = await send("post", `/api/return-offers/${offer.id}/booking`, next);
    await report(await payAtProvider(booking.id, next));
    expect(await ownerOf(sale.seatIds[0])).toBe(next.id);
  });

  it("is refunded if the seller took the ticket back when the time was over", async () => {
    const sale = await createPaidOffer();
    await runOut(sale.offerId);
    await send("delete", `/api/tickets/${sale.ticketIds[0]}/return`, sale.seller);

    await report(sale.newPayment);

    await expectFullRefund(sale, "OFFER_OVER");
  });

  it("is refunded if the person had said no", async () => {
    const sale = await createPaidOffer();
    await send("delete", `/api/return-offers/${sale.offerId}`, sale.person);

    await report(sale.newPayment);

    await expectFullRefund(sale, "BOOKING_CANCELLED");
  });

  it("is refunded if the amount is wrong, and the ticket goes to the next person", async () => {
    const sale = await createPaidOffer();
    const next = await addToWaitlist(sale.id);

    await report(sale.newPayment, { amount: SEAT_PRICE - 100 });
    await handOut();

    expect(await ownerOf(sale.seatIds[0])).toBe(sale.seller.id);
    const { payment } = await bookingOf(sale.newBookingId, sale.person);
    expect(payment.refund).toMatchObject({ amount: SEAT_PRICE - 100, reason: "AMOUNT_MISMATCH" });
    expect((await placeOf(sale.id, next)).offer).not.toBeNull();
  });

  it("ends in a ticket or a refund when it races with the job and the seller", async () => {
    // Which of the three gets there first is down to timing
    for (let round = 0; round < 4; round += 1) {
      const sale = await createPaidOffer();
      const { seller, person, ticketIds, newBookingId } = sale;
      await addToWaitlist(sale.id);
      await runOut(sale.offerId);

      const [, withdrawn] = await Promise.all([
        report(sale.newPayment),
        call("delete", `/api/tickets/${ticketIds[0]}/return`, seller),
        handOut(),
      ]);

      const owner = await ownerOf(sale.seatIds[0]);
      const { status, payment } = await bookingOf(newBookingId, person);
      const sellerRefunds = await prisma.refund.count({ where: { ticketId: ticketIds[0] } });
      if (owner === person.id) {
        expect({ status, refund: payment.refund, sellerRefunds }).toEqual({
          status: "CONFIRMED",
          refund: null,
          sellerRefunds: 1,
        });
        expect(withdrawn.status).toBe(404);
      } else {
        expect(owner).toBe(seller.id);
        expect(payment.refund).toMatchObject({ amount: SEAT_PRICE, reason: "OFFER_OVER" });
        expect(sellerRefunds).toBe(0);
      }
    }
  });
});
