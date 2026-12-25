import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakePay, type FakePayment } from "../../../fake-pay/app.js";
import app from "../../app.js";
import { env } from "../../config/env.js";
import type { Role } from "../../generated/prisma/client.js";
import { signAccessToken } from "../../lib/jwt.js";
import { prisma } from "../../lib/prisma.js";
import { runRetentionCleanup } from "../../lib/retention-cleanup.js";
import { SIGNATURE_HEADER, signMessage } from "../../service/payment/fake-pay.signature.js";
import { assertTestDatabaseSafety } from "../../test/assert-test-database.js";
import { eventsService } from "../events/events.service.js";
import { checkOpenPayments, sendDueRefunds } from "./payments.jobs.js";

// The real app, a real PostgreSQL database, and our fake payment provider over real HTTP.
// Most tests send the provider's webhook themselves, to control exactly when it arrives.

const TEST_PREFIX = "integ-payments-";
const DAY = 24 * 60 * 60 * 1000;
const PRICE = 150_000;

let organizerId: string;
let buyer: string;
let otherBuyer: string;
let eventId: string;
let seatIds: number[];

let apiServer: Server;
let fakePayServer: Server;
let fakePay: ReturnType<typeof createFakePay>;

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

async function createEvent(): Promise<string> {
  const { id } = await eventsService.create(organizerId, {
    title: "Mumbai Nights",
    category: "CONCERT",
    venue: "Harbour Arena",
    city: "Mumbai",
    startsAt: new Date(Date.now() + 30 * DAY),
    salesOpenAt: new Date(Date.now() - DAY),
    layout: {
      priceTiers: [{ name: "Standard", price: PRICE }],
      sections: [{ name: "Main", tier: "Standard", rows: 1, seatsPerRow: 4 }],
    },
  });
  await eventsService.publish(id, organizerId);
  return id;
}

function hold(authorization: string, seats: number[]) {
  return request(app)
    .post(`/api/events/${eventId}/holds`)
    .set("Authorization", authorization)
    .send({ seatIds: seats });
}

async function holdSeats(authorization: string, seats: number[]): Promise<string> {
  const res = await hold(authorization, seats);
  expect(res.status).toBe(201);
  return res.body.data.id;
}

function startPayment(authorization: string, bookingId: string, key: string = randomUUID()) {
  return request(app)
    .post(`/api/bookings/${bookingId}/payment`)
    .set("Authorization", authorization)
    .set("Idempotency-Key", key);
}

/** Like the web app: when told that the request is still running, it asks again. */
async function startPaymentWithRetries(authorization: string, bookingId: string, key: string) {
  for (;;) {
    const res = await startPayment(authorization, bookingId, key);
    if (res.body.error?.code !== "REQUEST_IN_PROGRESS") return res;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

/** The payment as the provider knows it. */
function atProvider(paymentId: string): FakePayment {
  const matches = [...fakePay.payments.values()].filter((one) => one.paymentId === paymentId);
  expect(matches).toHaveLength(1);
  return matches[0];
}

/** Holds seats and pays for them, but the provider has not told us about it yet. */
async function holdAndPay(authorization: string, seats: number[]) {
  const bookingId = await holdSeats(authorization, seats);
  const res = await startPayment(authorization, bookingId);
  expect(res.status).toBe(201);
  const payment = atProvider(res.body.data.id);
  payment.paid = true;
  return { bookingId, payment };
}

function sendWebhook(payment: FakePayment, changes: { eventId?: string; amount?: number } = {}) {
  const body = JSON.stringify({
    eventId: `evt_${payment.providerPaymentId}`,
    paymentId: payment.paymentId,
    providerPaymentId: payment.providerPaymentId,
    amount: payment.amount,
    currency: payment.currency,
    ...changes,
  });
  return request(app)
    .post("/api/webhooks/fake-pay")
    .set("Content-Type", "application/json")
    .set(SIGNATURE_HEADER, signMessage(env.FAKE_PAY_SECRET, body))
    .send(body);
}

async function getBooking(id: string, authorization: string) {
  const res = await request(app).get(`/api/bookings/${id}`).set("Authorization", authorization);
  expect(res.status).toBe(200);
  return res.body.data;
}

function countTickets(bookingId: string): Promise<number> {
  return prisma.ticket.count({ where: { bookingSeat: { bookingId } } });
}

/** Makes a hold run out now. A full minute, because clocks can differ a little. */
async function expireHold(bookingId: string): Promise<void> {
  const past = new Date(Date.now() - 60_000);
  await prisma.booking.update({ where: { id: bookingId }, data: { expiresAt: past } });
  await prisma.seat.updateMany({
    where: { currentBookingId: bookingId },
    data: { holdExpiresAt: past },
  });
}

/** Makes the next run of the refund job try this one again without waiting. */
async function makeRefundDue(paymentId: string): Promise<void> {
  await prisma.refund.updateMany({
    where: { paymentId },
    data: { nextAttemptAt: new Date(Date.now() - 60_000) },
  });
}

function refundsAtProvider(payment: FakePayment): number[] {
  return [...payment.refunds.values()];
}

async function deleteTestData(): Promise<void> {
  const email = { startsWith: TEST_PREFIX };
  // Also deletes their seats, bookings, payments and tickets
  await prisma.event.deleteMany({ where: { organizer: { email } } });
  await prisma.user.deleteMany({ where: { email } });
}

beforeAll(async () => {
  assertTestDatabaseSafety();
  await deleteTestData();
  organizerId = (await createAccount("ORGANIZER")).id;

  apiServer = app.listen(0, "127.0.0.1");
  await once(apiServer, "listening");
  const { port } = apiServer.address() as AddressInfo;

  fakePay = createFakePay({
    baseUrl: env.FAKE_PAY_URL,
    webhookUrl: `http://127.0.0.1:${port}/api/webhooks/fake-pay`,
    secret: env.FAKE_PAY_SECRET,
  });
  fakePayServer = fakePay.app.listen(Number(new URL(env.FAKE_PAY_URL).port), "127.0.0.1");
  await once(fakePayServer, "listening");
}, 30_000);

beforeEach(async () => {
  fakePay.problems.checkoutsFail = false;
  fakePay.problems.refundsFail = false;
  fakePay.problems.refundsPending = false;
  buyer = (await createAccount("BUYER")).authorization;
  otherBuyer = (await createAccount("BUYER")).authorization;
  eventId = await createEvent();
  const seats = await prisma.seat.findMany({ where: { eventId }, orderBy: { id: "asc" } });
  seatIds = seats.map((seat) => seat.id);
}, 30_000);

afterAll(async () => {
  apiServer?.close();
  fakePayServer?.close();
  await deleteTestData();
}, 30_000);

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("paying for a booking", { timeout: 60_000 }, () => {
  it("goes from hold to tickets through the provider's checkout page", async () => {
    const bookingId = await holdSeats(buyer, [seatIds[0], seatIds[1]]);
    const { data } = (await startPayment(buyer, bookingId)).body;
    expect(data).toMatchObject({ status: "PENDING", amount: 2 * PRICE, currency: "INR" });

    const bookingUrl = `${env.CORS_ORIGIN}/bookings/${bookingId}`;
    const page = await (await fetch(data.checkoutUrl)).text();
    expect(page).toContain("Mumbai Nights");
    // The way back without paying
    expect(page).toContain(`href="${bookingUrl}"`);

    const paid = await fetch(`${data.checkoutUrl}/pay`, { method: "POST", redirect: "manual" });
    expect(paid.status).toBe(303);
    expect(paid.headers.get("location")).toBe(`${bookingUrl}?checkout=done`);

    await vi.waitFor(
      async () => expect((await getBooking(bookingId, buyer)).status).toBe("CONFIRMED"),
      { timeout: 20_000, interval: 250 },
    );
    expect(await getBooking(bookingId, buyer)).toMatchObject({
      payment: { status: "SUCCEEDED", refund: null },
    });
    expect(await countTickets(bookingId)).toBe(2);
    const seat = await prisma.seat.findUniqueOrThrow({ where: { id: seatIds[0] } });
    expect(seat.status).toBe("SOLD");
  });

  it("creates one payment when the same request is sent 10 times at once", async () => {
    const bookingId = await holdSeats(buyer, [seatIds[0]]);
    const key = randomUUID();

    const responses = await Promise.all(
      Array.from({ length: 10 }, () => startPaymentWithRetries(buyer, bookingId, key)),
    );

    expect(responses.map((res) => res.status)).toEqual(Array(10).fill(201));
    expect(new Set(responses.map((res) => res.body.data.checkoutUrl)).size).toBe(1);
    // Fails if the provider has more than one
    atProvider(responses[0].body.data.id);
  });

  it("gives a second key for the same booking the same checkout", async () => {
    const bookingId = await holdSeats(buyer, [seatIds[0]]);

    const first = await startPayment(buyer, bookingId);
    const second = await startPayment(buyer, bookingId);

    expect(second.status).toBe(201);
    expect(second.body.data).toEqual(first.body.data);
  });

  it("refuses a key that was used for another booking", async () => {
    const key = randomUUID();
    await startPayment(buyer, await holdSeats(buyer, [seatIds[0]]), key);
    const { bookingId } = await prisma.payment.findFirstOrThrow({
      where: { booking: { eventId } },
    });
    await request(app).delete(`/api/bookings/${bookingId}`).set("Authorization", buyer);

    const res = await startPayment(buyer, await holdSeats(buyer, [seatIds[1]]), key);

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("IDEMPOTENCY_KEY_REUSED");
  });

  it("can be tried again with the same key after the provider was down", async () => {
    const bookingId = await holdSeats(buyer, [seatIds[0]]);
    const key = randomUUID();
    fakePay.problems.checkoutsFail = true;

    const failed = await startPayment(buyer, bookingId, key);
    expect(failed.status).toBe(503);
    expect(failed.body.error.code).toBe("PAYMENT_UNAVAILABLE");

    fakePay.problems.checkoutsFail = false;
    expect((await startPayment(buyer, bookingId, key)).status).toBe(201);
  });

  it("refuses a hold that ran out, someone else's booking, and a missing key", async () => {
    const bookingId = await holdSeats(buyer, [seatIds[0]]);

    expect((await startPayment(otherBuyer, bookingId)).status).toBe(404);
    expect((await startPayment(buyer, bookingId, "short")).status).toBe(400);

    await expireHold(bookingId);
    const res = await startPayment(buyer, bookingId);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("HOLD_EXPIRED");
  });
});

describe("old messages of the provider", { timeout: 60_000 }, () => {
  it("are forgotten after 30 days", async () => {
    const day = 24 * 60 * 60 * 1000;
    const [old, recent] = [randomUUID(), randomUUID()];
    await prisma.webhookEvent.createMany({
      data: [
        { id: old, receivedAt: new Date(Date.now() - 31 * day) },
        { id: recent, receivedAt: new Date(Date.now() - 29 * day) },
      ],
    });

    await runRetentionCleanup();

    const left = await prisma.webhookEvent.findMany({ where: { id: { in: [old, recent] } } });
    expect(left.map((message) => message.id)).toEqual([recent]);
  });
});

describe("the provider's webhook", { timeout: 60_000 }, () => {
  it("makes one ticket when it arrives 5 times at once", async () => {
    const { bookingId, payment } = await holdAndPay(buyer, [seatIds[0]]);

    const responses = await Promise.all(Array.from({ length: 5 }, () => sendWebhook(payment)));

    expect(responses.map((res) => res.status)).toEqual([200, 200, 200, 200, 200]);
    expect(await countTickets(bookingId)).toBe(1);
  });

  it("changes nothing when a different message reports the same payment", async () => {
    const { bookingId, payment } = await holdAndPay(buyer, [seatIds[0]]);
    await sendWebhook(payment);

    expect((await sendWebhook(payment, { eventId: `evt_${randomUUID()}` })).status).toBe(200);

    expect(await countTickets(bookingId)).toBe(1);
    expect((await getBooking(bookingId, buyer)).payment.refund).toBeNull();
  });

  it("is refused when the signature is wrong, missing or old", async () => {
    const { bookingId, payment } = await holdAndPay(buyer, [seatIds[0]]);
    const body = JSON.stringify({ paymentId: payment.paymentId });
    const post = () =>
      request(app).post("/api/webhooks/fake-pay").set("Content-Type", "application/json");
    const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);

    const refused = await Promise.all([
      post().set(SIGNATURE_HEADER, signMessage("a-wrong-secret", body)).send(body),
      post().send(body),
      post()
        .set(SIGNATURE_HEADER, signMessage(env.FAKE_PAY_SECRET, body, tenMinutesAgo))
        .send(body),
    ]);

    expect(refused.map((res) => res.status)).toEqual([400, 400, 400]);
    expect((await getBooking(bookingId, buyer)).status).toBe("PENDING");
  });

  it("is not needed: we ask the provider ourselves if it never arrives", async () => {
    const { bookingId, payment } = await holdAndPay(buyer, [seatIds[0]]);
    await prisma.payment.update({
      where: { id: payment.paymentId },
      data: { nextCheckAt: new Date(Date.now() - 60_000) },
    });

    await checkOpenPayments();

    expect((await getBooking(bookingId, buyer)).status).toBe("CONFIRMED");
    expect(await countTickets(bookingId)).toBe(1);
  });
});

describe("a buyer who comes back from the payment page", { timeout: 60_000 }, () => {
  function checkPayment(bookingId: string, authorization = buyer) {
    return request(app)
      .post(`/api/bookings/${bookingId}/payment/check`)
      .set("Authorization", authorization);
  }

  it("gets the tickets at once, even if the provider's message is late", async () => {
    const { bookingId } = await holdAndPay(buyer, [seatIds[0]]);

    expect((await checkPayment(bookingId)).status).toBe(200);

    expect((await getBooking(bookingId, buyer)).status).toBe("CONFIRMED");
    expect(await countTickets(bookingId)).toBe(1);
  });

  it("gets one ticket if the message arrives in the same moment", async () => {
    const { bookingId, payment } = await holdAndPay(buyer, [seatIds[0]]);

    const answers = await Promise.all([
      checkPayment(bookingId),
      sendWebhook(payment),
      checkPayment(bookingId),
    ]);

    expect(answers.map((res) => res.status)).toEqual([200, 200, 200]);
    expect(await countTickets(bookingId)).toBe(1);
    expect(refundsAtProvider(payment)).toEqual([]);
  });

  it("gets nothing without having paid", async () => {
    const bookingId = await holdSeats(buyer, [seatIds[0]]);
    expect((await checkPayment(bookingId)).status).toBe(200);
    await startPayment(buyer, bookingId);
    expect((await checkPayment(bookingId)).status).toBe(200);

    expect((await getBooking(bookingId, buyer)).status).toBe("PENDING");
    expect(await countTickets(bookingId)).toBe(0);
  });

  it("can only ask about their own booking", async () => {
    const { bookingId } = await holdAndPay(buyer, [seatIds[0]]);
    expect((await checkPayment(bookingId, otherBuyer)).status).toBe(404);
    expect((await getBooking(bookingId, buyer)).status).toBe("PENDING");
  });
});

describe("the checkout page", { timeout: 60_000 }, () => {
  /** Tries to pay on the page, like a buyer who left it open. Returns the page's status. */
  async function payOnPage(payment: FakePayment): Promise<number> {
    const url = new URL(`/checkout/${payment.providerPaymentId}/pay`, env.FAKE_PAY_URL);
    return (await fetch(url, { method: "POST", redirect: "manual" })).status;
  }

  async function openCheckout(): Promise<{ bookingId: string; payment: FakePayment }> {
    const bookingId = await holdSeats(buyer, [seatIds[0]]);
    const res = await startPayment(buyer, bookingId);
    return { bookingId, payment: atProvider(res.body.data.id) };
  }

  it("closes when the buyer releases the seats", async () => {
    const { bookingId, payment } = await openCheckout();
    await request(app).delete(`/api/bookings/${bookingId}`).set("Authorization", buyer);

    await checkOpenPayments();

    expect(await payOnPage(payment)).toBe(410);
    expect((await getBooking(bookingId, buyer)).payment.status).toBe("FAILED");
  });

  it("closes when the hold runs out, and not before", async () => {
    const bookingId = await holdSeats(buyer, [seatIds[0]]);
    // Ends before the usual check after 2 minutes
    const expiresAt = new Date(Date.now() + 90_000);
    await prisma.booking.update({ where: { id: bookingId }, data: { expiresAt } });
    const payment = atProvider((await startPayment(buyer, bookingId)).body.data.id);
    const where = { id: payment.paymentId };
    expect((await prisma.payment.findUniqueOrThrow({ where })).nextCheckAt).toEqual(expiresAt);

    // A check during the hold leaves the page open, and plans the next one for the end
    const past = new Date(Date.now() - 60_000);
    await prisma.payment.update({ where, data: { nextCheckAt: past } });
    await checkOpenPayments();
    expect(payment.closed).toBe(false);
    expect((await prisma.payment.findUniqueOrThrow({ where })).nextCheckAt).toEqual(expiresAt);

    await expireHold(bookingId);
    await prisma.payment.update({ where, data: { nextCheckAt: past } });
    await checkOpenPayments();
    expect(await payOnPage(payment)).toBe(410);
    expect((await getBooking(bookingId, buyer)).payment.status).toBe("FAILED");
  });

  it("still leads to a refund if the buyer paid just before it closed", async () => {
    const { bookingId, payment } = await openCheckout();
    payment.paid = true;
    await request(app).delete(`/api/bookings/${bookingId}`).set("Authorization", buyer);

    await checkOpenPayments();

    expect(await getBooking(bookingId, buyer)).toMatchObject({
      status: "CANCELLED",
      payment: { status: "SUCCEEDED", refund: { reason: "BOOKING_CANCELLED", amount: PRICE } },
    });
  });

  it("closes for everyone in one run, even if the provider has a problem with some", async () => {
    // The provider does not know the first 12, so closing them fails
    const past = new Date(Date.now() - 60_000);
    const bookings = await prisma.booking.createManyAndReturn({
      data: Array.from({ length: 12 }, () => ({
        userId: organizerId,
        eventId,
        status: "CANCELLED" as const,
        total: PRICE,
        expiresAt: past,
      })),
    });
    const bookingIds = bookings.map(({ id }) => id);
    await prisma.payment.createMany({
      data: bookingIds.map((id) => ({
        bookingId: id,
        providerPaymentId: `unknown_${id}`,
        status: "PENDING" as const,
        amount: PRICE,
        currency: "INR",
        nextCheckAt: past,
      })),
    });
    const { bookingId, payment } = await openCheckout();
    await request(app).delete(`/api/bookings/${bookingId}`).set("Authorization", buyer);

    await checkOpenPayments();

    expect(payment.closed).toBe(true);
    const stillDue = await prisma.payment.count({
      where: { bookingId: { in: bookingIds }, nextCheckAt: { lte: new Date() } },
    });
    expect(stillDue).toBe(0);
  });
});

describe("a payment that comes too late", { timeout: 60_000 }, () => {
  it("still gives tickets if nobody else has taken the seats", async () => {
    const { bookingId, payment } = await holdAndPay(buyer, [seatIds[0]]);
    await expireHold(bookingId);

    await sendWebhook(payment);

    expect((await getBooking(bookingId, buyer)).status).toBe("CONFIRMED");
    expect(await countTickets(bookingId)).toBe(1);
  });

  it("is refunded in full, once, if someone else has one of the seats", async () => {
    const { bookingId, payment } = await holdAndPay(buyer, [seatIds[0], seatIds[1]]);
    await expireHold(bookingId);
    const newBookingId = await holdSeats(otherBuyer, [seatIds[1]]);

    await sendWebhook(payment);
    expect(await getBooking(bookingId, buyer)).toMatchObject({
      status: "EXPIRED",
      payment: { refund: { status: "DUE", amount: 2 * PRICE, reason: "SEATS_LOST" } },
    });

    await sendDueRefunds();
    await sendDueRefunds();

    expect(refundsAtProvider(payment)).toEqual([2 * PRICE]);
    expect((await getBooking(bookingId, buyer)).payment.refund.status).toBe("SUCCEEDED");
    expect(await countTickets(bookingId)).toBe(0);
    expect((await getBooking(newBookingId, otherBuyer)).status).toBe("PENDING");
  });

  it("is refunded if the buyer cancelled in the meantime", async () => {
    const { bookingId, payment } = await holdAndPay(buyer, [seatIds[0]]);
    await request(app).delete(`/api/bookings/${bookingId}`).set("Authorization", buyer);

    await sendWebhook(payment);

    expect(await getBooking(bookingId, buyer)).toMatchObject({
      status: "CANCELLED",
      payment: { refund: { reason: "BOOKING_CANCELLED" } },
    });
  });

  it("ends in tickets or a refund when it races with a new buyer", async () => {
    // Each round uses its own seat. Which side wins is down to timing.
    for (const seatId of seatIds.slice(0, 3)) {
      const [first, second] = [await createAccount("BUYER"), await createAccount("BUYER")];
      const { bookingId, payment } = await holdAndPay(first.authorization, [seatId]);
      await expireHold(bookingId);

      const [webhook, newHold] = await Promise.all([
        sendWebhook(payment),
        hold(second.authorization, [seatId]),
      ]);

      expect(webhook.status).toBe(200);
      const booking = await getBooking(bookingId, first.authorization);
      if (newHold.status === 201) {
        expect(booking).toMatchObject({
          status: "EXPIRED",
          payment: { refund: { amount: PRICE, reason: "SEATS_LOST" } },
        });
        expect(await countTickets(bookingId)).toBe(0);
      } else {
        expect(newHold.body.error.code).toBe("SEAT_TAKEN");
        expect(booking).toMatchObject({ status: "CONFIRMED", payment: { refund: null } });
        expect(await countTickets(bookingId)).toBe(1);
      }
    }
  });
});

describe("refunds", { timeout: 60_000 }, () => {
  it("returns what was charged if the amount is wrong, and frees the seats", async () => {
    const { bookingId, payment } = await holdAndPay(buyer, [seatIds[0]]);

    await sendWebhook(payment, { amount: 100 });

    expect(await getBooking(bookingId, buyer)).toMatchObject({
      status: "CANCELLED",
      payment: { refund: { amount: 100, reason: "AMOUNT_MISMATCH" } },
    });
    expect((await hold(otherBuyer, [seatIds[0]])).status).toBe(201);
  });

  it("are only done once the provider says so, and are not sent twice", async () => {
    const { bookingId, payment } = await holdAndPay(buyer, [seatIds[0]]);
    await request(app).delete(`/api/bookings/${bookingId}`).set("Authorization", buyer);
    await sendWebhook(payment);

    fakePay.problems.refundsPending = true;
    await makeRefundDue(payment.paymentId);
    await sendDueRefunds();
    expect((await getBooking(bookingId, buyer)).payment.refund.status).toBe("SENDING");

    fakePay.problems.refundsPending = false;
    await makeRefundDue(payment.paymentId);
    await sendDueRefunds();
    expect((await getBooking(bookingId, buyer)).payment.refund.status).toBe("SUCCEEDED");
    expect(refundsAtProvider(payment)).toEqual([PRICE]);
  });

  it("are sent again after a failure, and only once when they work", async () => {
    const { bookingId, payment } = await holdAndPay(buyer, [seatIds[0]]);
    await request(app).delete(`/api/bookings/${bookingId}`).set("Authorization", buyer);
    await sendWebhook(payment);

    fakePay.problems.refundsFail = true;
    await makeRefundDue(payment.paymentId);
    await sendDueRefunds();
    expect((await getBooking(bookingId, buyer)).payment.refund.status).toBe("SENDING");
    expect(refundsAtProvider(payment)).toEqual([]);

    fakePay.problems.refundsFail = false;
    await makeRefundDue(payment.paymentId);
    await sendDueRefunds();
    expect((await getBooking(bookingId, buyer)).payment.refund.status).toBe("SUCCEEDED");

    // As if we crashed after the provider refunded it, but before we saved that
    await prisma.refund.updateMany({
      where: { paymentId: payment.paymentId },
      data: { status: "SENDING" },
    });
    await makeRefundDue(payment.paymentId);
    await sendDueRefunds();
    expect(refundsAtProvider(payment)).toEqual([PRICE]);
  });
});
