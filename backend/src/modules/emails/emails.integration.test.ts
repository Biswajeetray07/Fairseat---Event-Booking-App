import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { emailService } from "../../service/email/email.service.js";
import { assertTestDatabaseSafety } from "../../test/assert-test-database.js";
import {
  createAccount,
  createEventOnSale,
  deleteAccounts,
  holdSeats,
  payForBooking,
} from "../../test/booking-fixtures.js";
import { authRepository } from "../auth/auth.repository.js";
import { bookingsRepository } from "../bookings/bookings.repository.js";
import { returnOffersService } from "../return-offers/return-offers.service.js";
import { EMAIL_KEPT_MS, EMAIL_MAX_ATTEMPTS } from "./emails.constants.js";
import { sendDueEmails } from "./emails.jobs.js";
import { emailsRepository } from "./emails.repository.js";

vi.mock("../../service/email/email.service.js", () => ({ emailService: { send: vi.fn() } }));

const sendMail = vi.mocked(emailService).send;

const TEST_PREFIX = "integ-emails-";
const MINUTE = 60 * 1000;

type Account = Awaited<ReturnType<typeof createAccount>>;

let organizerId: string;

// ─── Helpers ─────────────────────────────────────────────────────────────────

const newBuyer = () => createAccount(TEST_PREFIX, "BUYER");

/** Sends a request that has to work, and returns its data. */
async function send(method: "get" | "post" | "delete", path: string, { authorization }: Account) {
  const res = await request(app)[method](path).set("Authorization", authorization);
  if (res.status >= 300) throw new Error(`${method} ${path}: ${JSON.stringify(res.body)}`);
  return res.body.data;
}

async function emailOf({ id }: Account): Promise<string> {
  return (await prisma.user.findUniqueOrThrow({ where: { id } })).email;
}

/** The seller returned seat 1 of a sold out event, and someone has an offer for it. */
async function makeOffer() {
  const [seller, person] = [await newBuyer(), await newBuyer()];
  const event = await createEventOnSale(organizerId);
  const bookingId = await holdSeats(seller.authorization, event.id, event.seatIds);
  await payForBooking(bookingId);
  await send("post", `/api/events/${event.id}/waitlist`, person);
  const ticket = await prisma.ticket.findFirstOrThrow({
    where: { ownerId: seller.id },
    orderBy: { bookingSeat: { seatId: "asc" } },
  });
  await send("post", `/api/tickets/${ticket.id}/return`, seller);
  await returnOffersService.handOut();
  const offer = await prisma.returnOffer.findFirstOrThrow({
    where: { status: "OFFERED", entry: { userId: person.id } },
  });
  return { eventId: event.id, seller, bookingId, person, offerId: offer.id };
}

const outbox = () => prisma.outboxEmail.findMany({ orderBy: { createdAt: "asc" } });

/** As if enough time had passed for the next try. */
const makeDue = () =>
  prisma.outboxEmail.updateMany({ data: { nextAttemptAt: new Date(Date.now() - MINUTE) } });

beforeAll(async () => {
  assertTestDatabaseSafety();
  await deleteAccounts(TEST_PREFIX);
  organizerId = (await createAccount(TEST_PREFIX, "ORGANIZER")).id;
}, 30_000);

// Other test files leave emails behind that nobody sent
beforeEach(async () => {
  await prisma.event.deleteMany({ where: { organizerId } });
  await prisma.outboxEmail.deleteMany();
  sendMail.mockReset();
});

afterAll(() => deleteAccounts(TEST_PREFIX), 30_000);

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("what people are told", { timeout: 60_000 }, () => {
  it("tells the next person on the waitlist about their offer", async () => {
    const { eventId, person } = await makeOffer();

    await sendDueEmails();

    expect(sendMail).toHaveBeenCalledTimes(1);
    const [to, content] = sendMail.mock.calls[0];
    expect(to).toBe(await emailOf(person));
    expect(content.subject).toBe("A ticket for Mumbai Nights is waiting for you");
    expect(content.text).toContain("Main, row A, seat 1, for ₹1,500.00");
    expect(content.text).toContain(`/events/${eventId}`);
  });

  it("tells the seller that their ticket is sold, once", async () => {
    const { seller, bookingId, person, offerId } = await makeOffer();
    await sendDueEmails();
    sendMail.mockClear();

    const purchase = await send("post", `/api/return-offers/${offerId}/booking`, person);
    await payForBooking(purchase.id);
    await sendDueEmails();
    await sendDueEmails();

    expect(sendMail).toHaveBeenCalledTimes(1);
    const [to, content] = sendMail.mock.calls[0];
    expect(to).toBe(await emailOf(seller));
    expect(content.subject).toBe("Your ticket for Mumbai Nights is sold");
    expect(content.text).toContain("You get ₹1,500.00 back");
    expect(content.text).toContain(`/bookings/${bookingId}`);
  });

  it("tells a buyer why their payment is refunded", async () => {
    const buyer = await newBuyer();
    const event = await createEventOnSale(organizerId);
    const bookingId = await holdSeats(buyer.authorization, event.id, event.seatIds.slice(0, 1));
    await send("delete", `/api/bookings/${bookingId}`, buyer);
    await payForBooking(bookingId);

    await sendDueEmails();

    expect(sendMail).toHaveBeenCalledTimes(1);
    const [to, content] = sendMail.mock.calls[0];
    expect(to).toBe(await emailOf(buyer));
    expect(content.text).toContain("Your payment arrived after you had released the seats.");
  });
});

describe("a changed password", { timeout: 60_000 }, () => {
  it("is reported to the owner every time", async () => {
    const buyer = await newBuyer();

    await authRepository.updatePasswordAndRevokeSessions(buyer.id, "first-hash");
    await authRepository.updatePasswordAndRevokeSessions(buyer.id, "second-hash");
    await sendDueEmails();

    expect(sendMail).toHaveBeenCalledTimes(2);
    const [to, content] = sendMail.mock.calls[0];
    expect(to).toBe(await emailOf(buyer));
    expect(content.subject).toBe("Your FairSeat password was changed");
    expect(content.text).toContain("/forgot-password");
  });
});

describe("the outbox", { timeout: 60_000 }, () => {
  it("keeps no email if the change it is about is undone", async () => {
    const change = bookingsRepository.transaction(async (tx) => {
      await emailsRepository.enqueue(tx, "TICKET_SOLD", "a-refund");
      throw new Error("The server crashed");
    });

    await expect(change).rejects.toThrow("The server crashed");
    expect(await outbox()).toEqual([]);
  });

  it("sends each email once, even if 5 servers look for work at once", async () => {
    await makeOffer();

    await Promise.all(Array.from({ length: 5 }, sendDueEmails));
    await sendDueEmails();

    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(await outbox()).toMatchObject([{ status: "SENT", attempts: 1 }]);
  });

  it("tries again later if the mail server does not answer", async () => {
    await makeOffer();
    sendMail.mockRejectedValueOnce(new Error("The mail server is down"));

    await sendDueEmails();
    await sendDueEmails();
    expect(sendMail).toHaveBeenCalledTimes(1);
    const [waiting] = await outbox();
    expect(waiting.status).toBe("WAITING");
    expect(waiting.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + MINUTE / 2);

    await makeDue();
    await sendDueEmails();
    expect(sendMail).toHaveBeenCalledTimes(2);
    expect(await outbox()).toMatchObject([{ status: "SENT", attempts: 2 }]);
  });

  it("sends an email that another server took before it crashed", async () => {
    await makeOffer();
    // Taken, and then nothing happens any more
    expect(await emailsRepository.claimDue()).toHaveLength(1);
    await sendDueEmails();
    expect(sendMail).not.toHaveBeenCalled();

    await makeDue();
    await sendDueEmails();
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("waits longer after every try, up to an hour, and then gives up", async () => {
    await makeOffer();
    // Long enough for every try
    await prisma.returnOffer.updateMany({
      where: { status: "OFFERED" },
      data: { expiresAt: new Date(Date.now() + 24 * 60 * MINUTE) },
    });
    sendMail.mockRejectedValue(new Error("The mail server is down"));

    const waits: number[] = [];
    for (let attempt = 1; attempt <= EMAIL_MAX_ATTEMPTS; attempt += 1) {
      await makeDue();
      await sendDueEmails();
      const [{ nextAttemptAt }] = await outbox();
      waits.push(Math.round((nextAttemptAt.getTime() - Date.now()) / MINUTE));
    }

    expect(waits).toEqual([1, 2, 4, 8, 16, 32, 60, 60, 60, 60, 60, 60]);
    expect(await outbox()).toMatchObject([{ status: "FAILED", attempts: EMAIL_MAX_ATTEMPTS }]);
    await makeDue();
    await sendDueEmails();
    expect(sendMail).toHaveBeenCalledTimes(EMAIL_MAX_ATTEMPTS);
  });

  it("does not write about an offer that is over", async () => {
    const { person, offerId } = await makeOffer();
    await send("delete", `/api/return-offers/${offerId}`, person);

    await sendDueEmails();

    expect(sendMail).not.toHaveBeenCalled();
    expect(await outbox()).toMatchObject([{ status: "SKIPPED" }]);
  });

  it("forgets old emails, but never one that still has to be sent", async () => {
    const longAgo = new Date(Date.now() - 2 * EMAIL_KEPT_MS);
    await prisma.outboxEmail.createMany({
      data: [
        { kind: "TICKET_SOLD", subjectId: "old", status: "SENT", closedAt: longAgo },
        { kind: "TICKET_SOLD", subjectId: "new", status: "SENT", closedAt: new Date() },
        { kind: "TICKET_SOLD", subjectId: "waiting", createdAt: longAgo },
      ],
    });

    await emailsRepository.deleteClosedBefore(new Date(Date.now() - EMAIL_KEPT_MS));

    const left = (await outbox()).map(({ subjectId }) => subjectId);
    expect(left.sort()).toEqual(["new", "waiting"]);
  });
});
