import { ConflictError, NotFoundError } from "../../errors/app.error.js";
import { logger } from "../../lib/logger.js";
import { bookingsRepository } from "../bookings/bookings.repository.js";
import { ticketsRepository } from "../tickets/tickets.repository.js";
import { returnOffersRepository, type FreeReturn } from "./return-offers.repository.js";

export class ReturnOffersService {
  /**
   * Ends the offers that ran out, and offers every free ticket to the next person in line. All
   * servers do this, and it makes no difference which one gets there first.
   */
  async handOut(): Promise<void> {
    await returnOffersRepository.closeExpired();

    const finishedEvents = new Set<string>();
    for (const free of await returnOffersRepository.findFree()) {
      if (finishedEvents.has(free.eventId)) continue;
      // Another server is busy with this event, or nobody is left who could get a ticket
      if (!(await this.offer(free))) finishedEvents.add(free.eventId);
    }
  }

  /** Lets the ticket go to the next person. They keep their place for other tickets. */
  async decline(userId: string, offerId: string): Promise<void> {
    const status = await returnOffersRepository.findOwnStatus(offerId, userId);
    if (!status) throw new NotFoundError("Offer not found");
    if (await returnOffersRepository.decline(offerId)) return;

    // Their first try worked, but the answer got lost
    if ((await returnOffersRepository.findOwnStatus(offerId, userId)) === "DECLINED") return;
    throw new ConflictError("This offer has run out", { code: "OFFER_OVER" });
  }

  private async offer({ returnId, ticketId, eventId }: FreeReturn): Promise<boolean> {
    const offerId = await bookingsRepository.transaction(async (tx) => {
      if (!(await returnOffersRepository.tryLockEvent(tx, eventId))) return null;
      // The owner may be taking it back at this very moment
      await ticketsRepository.lock(tx, ticketId);
      return returnOffersRepository.offerToNext(tx, returnId);
    });
    if (offerId) logger.info({ offerId, returnId }, "Offered a returned ticket");
    return offerId !== null;
  }
}

export const returnOffersService = new ReturnOffersService();
