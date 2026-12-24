import type { PaymentStatus, Prisma, RefundReason } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import { PAYMENT_CHECK_SECONDS, REFUND_RETRY_SECONDS } from "./payments.constants.js";

const PAYMENT = {
  id: true,
  status: true,
  amount: true,
  currency: true,
  providerPaymentId: true,
  checkoutUrl: true,
} satisfies Prisma.PaymentSelect;

export type PaymentRecord = Prisma.PaymentGetPayload<{ select: typeof PAYMENT }>;

export interface ClaimedRefund {
  id: string;
  amount: number;
  attempts: number;
  providerPaymentId: string;
}

type Tx = Prisma.TransactionClient;

/** How many payments or refunds one run of a job handles. */
const JOB_BATCH_SIZE = 10;

export class PaymentsRepository {
  // ─── Starting a payment ────────────────────────────────────────────────────

  /** What has to be checked before the buyer can pay. Lock the booking first. */
  async findPayableBooking(tx: Tx, bookingId: string, userId: string) {
    return tx.booking.findFirst({
      where: { id: bookingId, userId },
      select: {
        status: true,
        total: true,
        expiresAt: true,
        event: { select: { title: true } },
        seats: { take: 1, select: { seat: { select: { tier: { select: { currency: true } } } } } },
        payment: { select: PAYMENT },
      },
    });
  }

  async create(
    tx: Tx,
    payment: { bookingId: string; amount: number; currency: string; now: Date },
  ): Promise<PaymentRecord> {
    const { bookingId, amount, currency, now } = payment;
    const nextCheckAt = new Date(now.getTime() + PAYMENT_CHECK_SECONDS * 1000);
    return tx.payment.create({
      data: { bookingId, amount, currency, nextCheckAt },
      select: PAYMENT,
    });
  }

  async saveCheckout(
    tx: Tx,
    id: string,
    checkout: { providerPaymentId: string; checkoutUrl: string },
  ): Promise<PaymentRecord> {
    // The buyer may already have paid, and then the status must stay SUCCEEDED
    await tx.payment.updateMany({ where: { id, status: "CREATED" }, data: { status: "PENDING" } });
    return tx.payment.update({ where: { id }, data: checkout, select: PAYMENT });
  }

  // ─── After the buyer has paid ──────────────────────────────────────────────

  /** Returns false if this message was handled before. Two at once wait for each other. */
  async recordWebhookEvent(tx: Tx, id: string): Promise<boolean> {
    const { count } = await tx.webhookEvent.createMany({ data: [{ id }], skipDuplicates: true });
    return count === 1;
  }

  /** The seats of a booking never change, so this can be read before anything is locked. */
  async findBookingOf(tx: Tx, paymentId: string) {
    const payment = await tx.payment.findUnique({
      where: { id: paymentId },
      select: {
        booking: {
          select: { id: true, userId: true, eventId: true, seats: { select: { seatId: true } } },
        },
      },
    });
    if (!payment) return null;

    const { seats, ...booking } = payment.booking;
    return { ...booking, seatIds: seats.map((seat) => seat.seatId) };
  }

  async lock(
    tx: Tx,
    id: string,
  ): Promise<{ status: PaymentStatus; amount: number; currency: string }> {
    const [payment] = await tx.$queryRaw<
      { status: PaymentStatus; amount: number; currency: string }[]
    >`SELECT status, amount, currency FROM payments WHERE id = ${id} FOR UPDATE`;
    return payment;
  }

  async markSucceeded(tx: Tx, id: string, providerPaymentId: string): Promise<void> {
    await tx.payment.update({ where: { id }, data: { status: "SUCCEEDED", providerPaymentId } });
  }

  async markFailed(id: string): Promise<void> {
    await prisma.payment.updateMany({
      where: { id, status: "PENDING" },
      data: { status: "FAILED" },
    });
  }

  /** Saves that we owe this money. A job sends it, so it survives a crash or restart. */
  async createRefund(
    tx: Tx,
    refund: { paymentId: string; amount: number; reason: RefundReason; nextAttemptAt: Date },
  ): Promise<void> {
    await tx.refund.create({ data: refund });
  }

  // ─── Jobs ──────────────────────────────────────────────────────────────────
  // SKIP LOCKED lets several servers run these at once without taking the same row.
  // Moving the next time forward means that a row is picked up again after a crash.

  async claimDueRefunds(): Promise<ClaimedRefund[]> {
    return prisma.$queryRaw<ClaimedRefund[]>`
      WITH due AS MATERIALIZED (
        SELECT id
        FROM refunds
        WHERE status <> 'SUCCEEDED' AND "nextAttemptAt" <= clock_timestamp()
        ORDER BY "nextAttemptAt"
        LIMIT ${JOB_BATCH_SIZE}::int
        FOR UPDATE SKIP LOCKED
      )
      UPDATE refunds r
      SET status = 'SENDING',
          attempts = r.attempts + 1,
          "nextAttemptAt" = clock_timestamp()
            + ${REFUND_RETRY_SECONDS}::int * power(2, LEAST(r.attempts, 7)) * interval '1 second',
          "updatedAt" = clock_timestamp()
      FROM due, payments p
      WHERE r.id = due.id AND p.id = r."paymentId"
      RETURNING r.id, r.amount, r.attempts, p."providerPaymentId"
    `;
  }

  async markRefunded(id: string): Promise<void> {
    await prisma.refund.update({ where: { id }, data: { status: "SUCCEEDED" } });
  }

  /** Payments that have been waiting for the provider's message for too long. */
  async claimUnansweredPayments(): Promise<{ id: string; providerPaymentId: string }[]> {
    return prisma.$queryRaw<{ id: string; providerPaymentId: string }[]>`
      WITH due AS MATERIALIZED (
        SELECT id
        FROM payments
        WHERE status = 'PENDING' AND "nextCheckAt" <= clock_timestamp()
        ORDER BY "nextCheckAt"
        LIMIT ${JOB_BATCH_SIZE}::int
        FOR UPDATE SKIP LOCKED
      )
      UPDATE payments p
      SET "nextCheckAt" = clock_timestamp() + ${PAYMENT_CHECK_SECONDS}::int * interval '1 second'
      FROM due
      WHERE p.id = due.id
      RETURNING p.id, p."providerPaymentId"
    `;
  }
}

export const paymentsRepository = new PaymentsRepository();
