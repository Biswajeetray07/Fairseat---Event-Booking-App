import { ConflictError, NotFoundError } from "../../errors/app.error.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { logger } from "../../lib/logger.js";
import { bookingsRepository } from "../bookings/bookings.repository.js";
import { emailsRepository } from "../emails/emails.repository.js";
import { paymentsRepository } from "../payments/payments.repository.js";
import { ticketsRepository } from "../tickets/tickets.repository.js";
import { returnOffersRepository, type FreeReturn } from "./return-offers.repository.js";

type Tx = Prisma.TransactionClient;

export function offerOverError(): ConflictError {
  return new ConflictError("This offer is over", { code: "OFFER_OVER" });
}

export class ReturnOffersService {
  /**
   * Ends the offers that ran out, and offers every free ticket to the next person in line. All
   * servers do this, and it makes no difference which one gets there first.
   */
  async handOut(): Promise<void> {
    await returnOffersRepository.closeExpired();
    await returnOffersRepository.closeWithdrawn();

    const finishedEvents = new Set<string>();
    for (const free of await returnOffersRepository.findFree()) {
      if (finishedEvents.has(free.eventId)) continue;
      // Another server is busy with this event, or nobody is left who could get a ticket
      if (!(await this.offer(free))) finishedEvents.add(free.eventId);
    }
  }

  /** Lets the ticket go to the next person. They keep their place for other tickets. */
  async decline(userId: string, offerId: string): Promise<void> {
    if (!(await returnOffersRepository.findOwn(offerId, userId))) {
      throw new NotFoundError("Offer not found");
    }
    const wasOpen = await bookingsRepository.transaction(async (tx) => {
      const declined = await returnOffersRepository.decline(tx, offerId);
      if (declined?.bookingId) await this.cancelUnpaid(tx, declined.bookingId);
      return declined !== null;
    });
    if (wasOpen) return;

    // Their first try worked, but the answer got lost
    const offer = await returnOffersRepository.findOwn(offerId, userId);
    if (offer?.status !== "DECLINED") throw offerOverError();
  }

  /** The same, for someone who leaves the waitlist. The caller must hold the event's lock. */
  async declineOpen(tx: Tx, eventId: string, userId: string): Promise<void> {
    const declined = await returnOffersRepository.declineOpen(tx, eventId, userId);
    if (declined?.bookingId) await this.cancelUnpaid(tx, declined.bookingId);
  }

  /** If they have paid at this very moment, they get the money back. */
  private async cancelUnpaid(tx: Tx, bookingId: string): Promise<void> {
    const [{ status }] = await bookingsRepository.lockBookings(tx, [bookingId]);
    if (status !== "PENDING") return;
    await bookingsRepository.cancel(tx, bookingId);
    await paymentsRepository.checkNow(tx, bookingId, await bookingsRepository.readClock(tx));
  }

  private async offer({ returnId, ticketId, eventId }: FreeReturn): Promise<boolean> {
    const offerId = await bookingsRepository.transaction(async (tx) => {
      if (!(await returnOffersRepository.tryLockEvent(tx, eventId))) return null;
      // The owner may be taking it back at this very moment
      await ticketsRepository.lock(tx, ticketId);
      const offered = await returnOffersRepository.offerToNext(tx, returnId);
      if (offered) await emailsRepository.enqueue(tx, "TICKET_OFFER", offered);
      return offered;
    });
    if (offerId) logger.info({ offerId, returnId }, "Offered a returned ticket");
    return offerId !== null;
  }
}

export const returnOffersService = new ReturnOffersService();
