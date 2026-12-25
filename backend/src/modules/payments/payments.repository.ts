import { env } from "../../config/env.js";
import type { PaymentStatus, Prisma, RefundReason } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import {
  JOB_BATCH_SIZE,
  PAYMENT_CHECK_SECONDS,
  REFUND_RETRY_SECONDS,
} from "./payments.constants.js";

const PAYMENT = {
  id: true,
  status: true,
  amount: true,
  currency: true,
  providerPaymentId: true,
  checkoutUrl: true,
  createdAt: true,
} satisfies Prisma.PaymentSelect;

export type PaymentRecord = Prisma.PaymentGetPayload<{ select: typeof PAYMENT }>;

export interface ClaimedRefund {
  id: string;
  amount: number;
  attempts: number;
  providerPaymentId: string;
}

export interface OpenPayment {
  id: string;
  providerPaymentId: string;
  /** The hold ran out or was released, so nobody should be able to pay any more. */
  isTooLate: boolean;
}

interface NewPayment {
  bookingId: string;
  amount: number;
  currency: string;
  now: Date;
  holdEndsAt: Date;
}

type Tx = Prisma.TransactionClient;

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
    { bookingId, amount, currency, now, holdEndsAt }: NewPayment,
  ): Promise<PaymentRecord> {
    const usualCheck = now.getTime() + PAYMENT_CHECK_SECONDS * 1000;
    const nextCheckAt = new Date(Math.min(usualCheck, holdEndsAt.getTime()));
    return tx.payment.create({
      data: { bookingId, amount, currency, nextCheckAt, provider: env.PAYMENT_PROVIDER },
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
    return tx.payment.update({
      where: { id },
      data: { ...checkout, provider: env.PAYMENT_PROVIDER },
      select: PAYMENT,
    });
  }

  /** Lets the job close the checkout page on its next run. For a booking that was released. */
  async checkNow(tx: Tx, bookingId: string, now: Date): Promise<void> {
    await tx.payment.updateMany({
      where: { bookingId, status: { in: ["CREATED", "PENDING"] } },
      data: { nextCheckAt: now },
    });
  }

  // ─── After the buyer has paid ──────────────────────────────────────────────

  /** Null if this user has no such booking. */
  async findToCheck(bookingId: string, userId: string) {
    return prisma.booking.findFirst({
      where: { id: bookingId, userId },
      select: {
        payment: { select: { id: true, status: true, provider: true, providerPaymentId: true } },
      },
    });
  }

  /** Returns false if this message was handled before. Two at once wait for each other. */
  async recordWebhookEvent(tx: Tx, id: string): Promise<boolean> {
    const { count } = await tx.webhookEvent.createMany({ data: [{ id }], skipDuplicates: true });
    return count === 1;
  }

  async deleteWebhookEventsBefore(cutoff: Date): Promise<number> {
    const { count } = await prisma.webhookEvent.deleteMany({
      where: { receivedAt: { lt: cutoff } },
    });
    return count;
  }

  /** The seats of a booking never change, so this can be read before anything is locked. */
  async findBookingOf(tx: Tx, paymentId: string) {
    const payment = await tx.payment.findUnique({
      where: { id: paymentId },
      select: {
        booking: {
          select: {
            id: true,
            userId: true,
            eventId: true,
            seats: { select: { seatId: true } },
            returnOffer: { select: { id: true, ticketReturn: { select: { ticketId: true } } } },
          },
        },
      },
    });
    if (!payment) return null;

    const { seats, returnOffer, ...booking } = payment.booking;
    return {
      ...booking,
      seatIds: seats.map((seat) => seat.seatId),
      /** Set if this payment is for a ticket that someone else returned. */
      returnedTicket: returnOffer && {
        offerId: returnOffer.id,
        ticketId: returnOffer.ticketReturn.ticketId,
      },
    };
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

  /** Saves that we owe this money, and returns the refund's ID. A job sends it after this. */
  async createRefund(
    tx: Tx,
    refund: {
      paymentId: string;
      amount: number;
      reason: RefundReason;
      nextAttemptAt: Date;
      /** For one returned ticket. Without it, the refund is for the whole payment. */
      ticketId?: string;
    },
  ): Promise<string> {
    const { id } = await tx.refund.create({ data: refund, select: { id: true } });
    return id;
  }

  /** Everything the email about a refund says. */
  async findRefundForEmail(id: string) {
    return prisma.refund.findUnique({
      where: { id },
      select: {
        amount: true,
        reason: true,
        payment: {
          select: {
            currency: true,
            booking: {
              select: {
                id: true,
                user: { select: { email: true, name: true } },
                event: { select: { title: true, isDemo: true } },
              },
            },
          },
        },
        ticket: {
          select: {
            bookingSeat: {
              select: { seat: { select: { section: true, rowLabel: true, number: true } } },
            },
          },
        },
      },
    });
  }

  // ─── Jobs ──────────────────────────────────────────────────────────────────
  // SKIP LOCKED lets several servers run these at once without taking the same row.
  // Moving the next time forward means that a row is picked up again after a crash.
  // Payments of another provider are left alone, because the current one does not know them.

  async claimDueRefunds(): Promise<ClaimedRefund[]> {
    return prisma.$queryRaw<ClaimedRefund[]>`
      WITH due AS MATERIALIZED (
        SELECT r.id
        FROM refunds r
        JOIN payments p ON p.id = r."paymentId"
        WHERE r.status <> 'SUCCEEDED'
          AND r."nextAttemptAt" <= clock_timestamp()
          AND p.provider = ${env.PAYMENT_PROVIDER}
        ORDER BY r."nextAttemptAt"
        LIMIT ${JOB_BATCH_SIZE}::int
        FOR UPDATE OF r SKIP LOCKED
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

  /**
   * Payments that have waited too long for the provider's message, or whose hold is over. The
   * next check is never later than the end of the hold, so the page closes on time.
   */
  async claimOpenPayments(): Promise<OpenPayment[]> {
    return prisma.$queryRaw<OpenPayment[]>`
      WITH due AS MATERIALIZED (
        SELECT p.id,
               b."expiresAt",
               b.status <> 'PENDING' OR b."expiresAt" <= clock_timestamp() AS "isTooLate"
        FROM payments p
        JOIN bookings b ON b.id = p."bookingId"
        WHERE p.status = 'PENDING'
          AND p."nextCheckAt" <= clock_timestamp()
          AND p.provider = ${env.PAYMENT_PROVIDER}
        ORDER BY p."nextCheckAt"
        LIMIT ${JOB_BATCH_SIZE}::int
        FOR UPDATE OF p SKIP LOCKED
      ), next AS (
        SELECT clock_timestamp() + ${PAYMENT_CHECK_SECONDS}::int * interval '1 second' AS "checkAt"
      )
      UPDATE payments p
      SET "nextCheckAt" = CASE
            WHEN due."isTooLate" THEN next."checkAt"
            ELSE LEAST(next."checkAt", due."expiresAt")
          END
      FROM due, next
      WHERE p.id = due.id
      RETURNING p.id, p."providerPaymentId", due."isTooLate"
    `;
  }
}

export const paymentsRepository = new PaymentsRepository();
