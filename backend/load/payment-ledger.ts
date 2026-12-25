import type { FakePayment } from "../fake-pay/app.js";
import { prisma } from "../src/lib/prisma.js";

// Compares our database with what the payment provider knows, which is where the money really is.

/**
 * Lists every payment that has not come to a proper end. The rule: the money we kept is exactly
 * the price of the tickets that are valid. It covers a payment without a ticket or a refund, a
 * ticket that nobody paid for, a refund that was sent twice, and one that was only written down.
 */
export async function findOpenEnds(atProvider: Iterable<FakePayment>): Promise<string[]> {
  const payments = await prisma.payment.findMany({
    select: {
      id: true,
      status: true,
      refunds: { select: { status: true } },
      booking: {
        select: { seats: { select: { price: true, ticket: { select: { status: true } } } } },
      },
    },
  });
  const known = new Map([...atProvider].map((payment) => [payment.paymentId, payment]));

  const problems = payments.flatMap(({ id, status, refunds, booking }) => {
    const provider = known.get(id);
    known.delete(id);
    const received = provider?.paid ? provider.amount : 0;
    const sentBack = [...(provider?.refunds.values() ?? [])].reduce((sum, value) => sum + value, 0);
    const worth = booking.seats
      .filter((seat) => seat.ticket?.status === "VALID")
      .reduce((sum, seat) => sum + seat.price, 0);

    const found: string[] = [];
    if (status !== "SUCCEEDED" && status !== "FAILED") found.push(`is still ${status}`);
    if (received - sentBack !== worth) {
      found.push(`received ${received}, sent back ${sentBack}, but the tickets cost ${worth}`);
    }
    if (refunds.some((refund) => refund.status !== "SUCCEEDED")) found.push("has an open refund");
    if (status === "FAILED" && !provider?.closed) found.push("can still be paid");
    return found.map((problem) => `Payment ${id} ${problem}`);
  });

  for (const { paymentId } of known.values()) {
    problems.push(`Payment ${paymentId} exists only at the provider`);
  }
  const unsentEmails = await prisma.outboxEmail.count({ where: { status: "WAITING" } });
  if (unsentEmails > 0) problems.push(`${unsentEmails} emails have not been sent`);
  return problems;
}

/** What the buyer has in the end. */
export async function describeResult(bookingId: string): Promise<string> {
  const [tickets, refund] = await Promise.all([
    prisma.ticket.count({ where: { status: "VALID", bookingSeat: { bookingId } } }),
    prisma.refund.findFirst({ where: { ticketId: null, payment: { bookingId } } }),
  ]);
  if (tickets > 0) return refund ? "tickets and a refund" : `${tickets} valid`;
  return refund ? "full refund" : "nothing paid";
}

const LONG_AGO = new Date(0);

/**
 * As if the server had been down for a while: everything that waits for a time to pass is due.
 * Payments are left out, so a test can show that the provider's own message is enough.
 */
export async function passTime(): Promise<void> {
  await prisma.idempotencyKey.updateMany({
    where: { status: "IN_PROGRESS" },
    data: { lockedUntil: LONG_AGO },
  });
  await prisma.refund.updateMany({
    where: { status: { not: "SUCCEEDED" } },
    data: { nextAttemptAt: LONG_AGO },
  });
  await prisma.outboxEmail.updateMany({
    where: { status: "WAITING" },
    data: { nextAttemptAt: LONG_AGO },
  });
}

/** Makes the job ask the provider about every open payment, which it does after 2 minutes. */
export async function makePaymentChecksDue(): Promise<void> {
  await prisma.payment.updateMany({
    where: { status: "PENDING" },
    data: { nextCheckAt: LONG_AGO },
  });
}
