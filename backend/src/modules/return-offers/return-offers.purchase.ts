import { NotFoundError } from "../../errors/app.error.js";
import type { BookingStatus, Prisma, RefundReason } from "../../generated/prisma/client.js";
import { toBookingDTO, type BookingDTO } from "../bookings/bookings.dto.js";
import { bookingsRepository } from "../bookings/bookings.repository.js";
import { bookingsService } from "../bookings/bookings.service.js";
import { emailsRepository } from "../emails/emails.repository.js";
import { paymentsRepository } from "../payments/payments.repository.js";
import { seatUpdates } from "../seats/seats.updates.js";
import { returnsCloseAt } from "../ticket-returns/ticket-returns.schedule.js";
import { ticketsRepository } from "../tickets/tickets.repository.js";
import { returnOffersRepository, type LockedOffer } from "./return-offers.repository.js";
import { offerOverError } from "./return-offers.service.js";

type Tx = Prisma.TransactionClient;

/**
 * Buying a returned ticket. The buyer gets a booking like any other, so paying works the same.
 * The difference is that the seat stays with the seller until the money has arrived.
 */
export class OfferPurchase {
  /** Creates the booking to pay for. It ends together with the offer. Asking again returns it. */
  async reserve(userId: string, offerId: string): Promise<BookingDTO> {
    const offer = await returnOffersRepository.findOwn(offerId, userId);
    if (!offer) throw new NotFoundError("Offer not found");
    const { id: eventId, ticketLimit } = offer.entry.event;
    const { seatId, price } = offer.ticketReturn.ticket.bookingSeat;

    const { booking, freedSeatIds } = await bookingsRepository.transaction(async (tx) => {
      await bookingsRepository.lockBuyer(tx, userId, eventId);
      const { status, expiresAt, bookingId } = await returnOffersRepository.lock(tx, offerId);
      if (bookingId) {
        return { booking: await bookingsRepository.findById(tx, bookingId), freedSeatIds: [] };
      }

      const now = await bookingsRepository.readClock(tx);
      if (status !== "OFFERED" || expiresAt <= now) throw offerOverError();
      const seatIds = [seatId];
      const freed = await bookingsService.endOldHold(tx, userId, eventId);
      await bookingsService.assertWithinTicketLimit(tx, { userId, eventId, seatIds, ticketLimit });

      const reservation = { userId, eventId, seatId, price, now, expiresAt };
      const created = await bookingsRepository.createForOffer(tx, reservation);
      await returnOffersRepository.setBooking(tx, offerId, created);
      return { booking: await bookingsRepository.findById(tx, created), freedSeatIds: freed };
    });
    seatUpdates.publish(eventId, freedSeatIds);
    return toBookingDTO(booking);
  }

  // ─── Steps of settling a payment ───────────────────────────────────────────

  /** From here on, nobody can take the ticket back, pass it on or end the offer. */
  async lock(tx: Tx, offerId: string, ticketId: string): Promise<LockedOffer> {
    await ticketsRepository.lock(tx, ticketId);
    return returnOffersRepository.lock(tx, offerId);
  }

  /** Null if the buyer can still have the ticket. */
  whyLost(bookingStatus: BookingStatus, offer: LockedOffer, now: Date): RefundReason | null {
    if (bookingStatus === "CANCELLED") return "BOOKING_CANCELLED";
    const canHaveIt =
      bookingStatus === "PENDING" &&
      offer.status === "OFFERED" &&
      offer.returnStatus === "LISTED" &&
      now < returnsCloseAt(offer.startsAt);
    return canHaveIt ? null : "OFFER_OVER";
  }

  /**
   * Ends the seller's ticket, gives the buyer a new one for the same seat, and saves that we owe
   * the seller their money. It all happens in one transaction, so the seat always has exactly
   * one valid ticket, and the seller is never refunded for a ticket they still have.
   */
  async complete(
    tx: Tx,
    buyer: { bookingId: string; userId: string },
    offer: LockedOffer,
    now: Date,
  ): Promise<void> {
    const sold = await ticketsRepository.markReturned(tx, offer.ticketId, now);
    if (!sold.paymentId) throw new Error(`Ticket ${offer.ticketId} was never paid for`);

    await bookingsRepository.moveSeat(tx, sold, buyer.bookingId);
    await bookingsRepository.confirm(tx, buyer.bookingId);
    await ticketsRepository.createForBooking(tx, buyer.bookingId, buyer.userId);
    await returnOffersRepository.markBought(tx, offer, now);
    const refundId = await paymentsRepository.createRefund(tx, {
      paymentId: sold.paymentId,
      ticketId: offer.ticketId,
      amount: sold.price,
      reason: "TICKET_RETURNED",
      nextAttemptAt: now,
    });
    await emailsRepository.enqueue(tx, "TICKET_SOLD", refundId);
  }
}

export const offerPurchase = new OfferPurchase();
