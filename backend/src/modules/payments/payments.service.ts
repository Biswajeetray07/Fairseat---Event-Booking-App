import type { IncomingHttpHeaders } from "node:http";
import { env } from "../../config/env.js";
import {
  ConflictError,
  NotFoundError,
  ServiceUnavailableError,
  UnprocessableError,
} from "../../errors/app.error.js";
import type { BookingStatus, Prisma, RefundReason } from "../../generated/prisma/client.js";
import { logger } from "../../lib/logger.js";
import type { PaidPayment } from "../../service/payment/payment-provider.js";
import { paymentProvider } from "../../service/payment/payment.service.js";
import { bookingsRepository, type LockedSeat } from "../bookings/bookings.repository.js";
import { emailsRepository } from "../emails/emails.repository.js";
import { offerPurchase } from "../return-offers/return-offers.purchase.js";
import { returnOffersRepository } from "../return-offers/return-offers.repository.js";
import { seatUpdates } from "../seats/seats.updates.js";
import { ticketsRepository } from "../tickets/tickets.repository.js";
import { waitingRoomRepository } from "../waiting-room/waiting-room.repository.js";
import { idempotencyRepository, type KeyedRequest } from "./idempotency.repository.js";
import { CHECKOUT_LIFETIME_MS, MIN_TIME_LEFT_MS } from "./payments.constants.js";
import { toPaymentDTO, type PaymentDTO } from "./payments.dto.js";
import { paymentsRepository, type PaymentRecord } from "./payments.repository.js";

type Tx = Prisma.TransactionClient;

type StartResult =
  | { type: "ANSWERED_BEFORE"; response: PaymentDTO }
  | { type: "STARTED"; payment: PaymentRecord; description: string };

interface SettledSeats {
  eventId: string;
  seatIds: number[];
}

export class PaymentsService {
  /**
   * Gets a checkout page for the booking. Sending the same key again returns the same answer.
   * The provider is called between two transactions, never inside one, because a slow
   * provider would keep the locks and block other buyers.
   */
  async start(userId: string, bookingId: string, key: string): Promise<PaymentDTO> {
    const keyed: KeyedRequest = { userId, key, request: `pay-booking:${bookingId}` };

    const started = await bookingsRepository.transaction(async (tx): Promise<StartResult> => {
      const now = await bookingsRepository.readClock(tx);
      const response = await this.claimKey(tx, keyed, now);
      if (response) return { type: "ANSWERED_BEFORE", response };
      return this.findOrCreatePayment(tx, userId, bookingId);
    });
    if (started.type === "ANSWERED_BEFORE") return started.response;

    const checkout = await this.createCheckout(started, bookingId, keyed);

    return bookingsRepository.transaction(async (tx) => {
      const payment = await paymentsRepository.saveCheckout(tx, started.payment.id, checkout);
      const response = toPaymentDTO(payment);
      await idempotencyRepository.complete(tx, keyed, { ...response });
      return response;
    });
  }

  /** Handles a message from the provider. Getting the same message again changes nothing. */
  async handleWebhook(rawBody: Buffer, headers: IncomingHttpHeaders): Promise<void> {
    const event = paymentProvider.readWebhook(rawBody, headers);
    if (!event) return;

    const settled = await bookingsRepository.transaction(async (tx) => {
      const isNew = await paymentsRepository.recordWebhookEvent(tx, event.eventId);
      return isNew ? this.settle(tx, event) : null;
    });
    if (settled) seatUpdates.publish(settled.eventId, settled.seatIds);
  }

  /**
   * For a buyer who has just come back from paying. Asks the provider right away, so they do not
   * have to wait for its message. If both arrive at once, the payment is still settled only once.
   */
  async check(userId: string, bookingId: string): Promise<void> {
    const booking = await paymentsRepository.findToCheck(bookingId, userId);
    if (!booking) throw new NotFoundError("Booking not found");

    const { payment } = booking;
    // Another provider would not know it
    if (payment?.status !== "PENDING" || payment.provider !== env.PAYMENT_PROVIDER) return;
    if (!payment.providerPaymentId) return;

    const { status, ...paid } = await this.askProvider(payment.id, payment.providerPaymentId);
    if (status === "SUCCEEDED") await this.handlePaid(paid);
  }

  /** For a payment that we asked the provider about ourselves. */
  async handlePaid(paid: PaidPayment): Promise<void> {
    const settled = await bookingsRepository.transaction((tx) => this.settle(tx, paid));
    if (settled) seatUpdates.publish(settled.eventId, settled.seatIds);
  }

  private async askProvider(paymentId: string, providerPaymentId: string) {
    try {
      return await paymentProvider.getPayment(providerPaymentId);
    } catch (err) {
      logger.error({ err, paymentId }, "Could not check a payment for a waiting buyer");
      throw new ServiceUnavailableError(
        "The payment provider is not answering. Your payment is checked again by itself.",
        5,
        "PAYMENT_UNAVAILABLE",
      );
    }
  }

  /** Returns the saved answer if this request was finished before. */
  private async claimKey(tx: Tx, keyed: KeyedRequest, now: Date): Promise<PaymentDTO | null> {
    const claim = await idempotencyRepository.claim(tx, keyed, now);
    switch (claim.status) {
      case "CLAIMED":
        return null;
      case "COMPLETED":
        return claim.response as unknown as PaymentDTO;
      case "IN_PROGRESS":
        throw new ConflictError("This request is still being handled. Try again in a moment.", {
          code: "REQUEST_IN_PROGRESS",
          retryAfterSeconds: 1,
        });
      case "KEY_REUSED":
        throw new UnprocessableError("This idempotency key was used for a different request", {
          code: "IDEMPOTENCY_KEY_REUSED",
        });
    }
  }

  private async findOrCreatePayment(
    tx: Tx,
    userId: string,
    bookingId: string,
  ): Promise<StartResult> {
    await bookingsRepository.lockBookings(tx, [bookingId]);
    const booking = await paymentsRepository.findPayableBooking(tx, bookingId, userId);
    if (!booking) throw new NotFoundError("Booking not found");
    if (booking.status === "CONFIRMED") {
      throw new ConflictError("This booking is already paid", { code: "BOOKING_CONFIRMED" });
    }

    const now = await bookingsRepository.readClock(tx);
    const timeLeft = booking.expiresAt.getTime() - now.getTime();
    if (booking.status !== "PENDING" || timeLeft < MIN_TIME_LEFT_MS) {
      throw new ConflictError("There is no time left to pay for these seats", {
        code: "HOLD_EXPIRED",
      });
    }

    const payment =
      booking.payment ??
      (await paymentsRepository.create(tx, {
        bookingId,
        amount: booking.total,
        currency: booking.seats[0].seat.tier.currency,
        now,
        holdEndsAt: booking.expiresAt,
      }));
    return { type: "STARTED", payment, description: booking.event.title };
  }

  private async createCheckout(
    { payment, description }: Extract<StartResult, { type: "STARTED" }>,
    bookingId: string,
    keyed: KeyedRequest,
  ) {
    const { id, amount, currency, providerPaymentId, checkoutUrl } = payment;
    if (providerPaymentId && checkoutUrl) return { providerPaymentId, checkoutUrl };
    const bookingUrl = new URL(`/bookings/${bookingId}`, env.CORS_ORIGIN).href;

    try {
      return await paymentProvider.createCheckout({
        paymentId: id,
        amount,
        currency,
        description,
        // Only changes what the page says. Whether they paid, the provider tells us itself.
        successUrl: `${bookingUrl}?checkout=done`,
        cancelUrl: bookingUrl,
        expiresAt: new Date(payment.createdAt.getTime() + CHECKOUT_LIFETIME_MS),
      });
    } catch (err) {
      logger.error({ err, paymentId: id }, "Could not create a checkout");
      await idempotencyRepository.release(keyed);
      throw new ServiceUnavailableError(
        "The payment provider is not answering. Nothing was charged. Please try again.",
        5,
        "PAYMENT_UNAVAILABLE",
      );
    }
  }

  /**
   * Turns a successful payment into tickets, or into a refund if the buyer can no longer
   * have the seats. There is no third outcome. It takes its locks in the same order as
   * booking does: returned ticket and offer, seats, booking, payment. Returns null if it was
   * settled before.
   */
  private async settle(tx: Tx, paid: PaidPayment): Promise<SettledSeats | null> {
    const { paymentId } = paid;
    const booking = await paymentsRepository.findBookingOf(tx, paymentId);
    if (!booking) throw new NotFoundError("Payment not found");

    const { returnedTicket } = booking;
    const offer =
      returnedTicket &&
      (await offerPurchase.lock(tx, returnedTicket.offerId, returnedTicket.ticketId));
    const seats = await bookingsRepository.lockSeats(tx, booking.eventId, booking.seatIds);
    const [{ status }] = await bookingsRepository.lockBookings(tx, [booking.id]);
    const payment = await paymentsRepository.lock(tx, paymentId);
    if (payment.status === "SUCCEEDED") return null;

    await paymentsRepository.markSucceeded(tx, paymentId, paid.providerPaymentId);

    const now = await bookingsRepository.readClock(tx);
    let reason: RefundReason | null;
    if (paid.amount !== payment.amount || paid.currency !== payment.currency) {
      reason = "AMOUNT_MISMATCH";
    } else if (offer) {
      reason = offerPurchase.whyLost(status, offer, now);
    } else {
      reason = this.whySeatsAreLost(booking.id, status, seats);
    }

    if (reason === null && offer) {
      const buyer = { bookingId: booking.id, userId: booking.userId };
      await offerPurchase.complete(tx, buyer, offer, now);
      return booking;
    }
    if (reason === null) {
      await bookingsRepository.confirm(tx, booking.id);
      await ticketsRepository.createForBooking(tx, booking.id, booking.userId);
      await waitingRoomRepository.leaveAfterPaying(tx, booking.eventId, booking.userId);
      return booking;
    }

    logger.warn({ paymentId, reason }, "A payment has to be refunded");
    // Lets the ticket go to the next person, unless the offer has ended already
    if (offer) await returnOffersRepository.decline(tx, offer.id);
    if (status === "PENDING") await bookingsRepository.cancel(tx, booking.id);
    else await bookingsRepository.releaseSeats(tx, booking.id);
    const refundId = await paymentsRepository.createRefund(tx, {
      paymentId,
      amount: paid.amount,
      reason,
      nextAttemptAt: now,
    });
    await emailsRepository.enqueue(tx, "PAYMENT_REFUNDED", refundId);
    return booking;
  }

  /** A late payment is still fine, as long as nobody else has taken any of the seats. */
  private whySeatsAreLost(
    bookingId: string,
    status: BookingStatus,
    seats: LockedSeat[],
  ): RefundReason | null {
    if (status === "CANCELLED") return "BOOKING_CANCELLED";
    const stillOurs = seats.every((seat) => seat.currentBookingId === bookingId);
    return status === "PENDING" && stillOurs ? null : "SEATS_LOST";
  }
}

export const paymentsService = new PaymentsService();
