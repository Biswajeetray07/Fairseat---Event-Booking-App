import { ConflictError, ForbiddenError, NotFoundError } from "../../errors/app.error.js";
import { bookingsRepository } from "../bookings/bookings.repository.js";
import { returnOffersRepository } from "../return-offers/return-offers.repository.js";
import { ticketSharingRepository } from "../ticket-sharing/ticket-sharing.repository.js";
import { ticketsRepository } from "../tickets/tickets.repository.js";
import { waitlistRepository } from "../waitlist/waitlist.repository.js";
import { toTicketReturnDTO, type TicketReturnDTO } from "./ticket-returns.dto.js";
import { ticketReturnsRepository } from "./ticket-returns.repository.js";
import { returnsCloseAt } from "./ticket-returns.schedule.js";

export class TicketReturnsService {
  async getOwn(userId: string, ticketId: string): Promise<TicketReturnDTO> {
    const ticket = await ticketsRepository.findOwned(ticketId, userId);
    if (!ticket) throw new NotFoundError("Ticket not found");

    const eventId = ticket.bookingSeat.booking.event.id;
    return toTicketReturnDTO(
      ticket,
      userId,
      await waitlistRepository.countOthersWaiting(eventId, userId),
    );
  }

  /** Puts the ticket on offer. The owner keeps it until someone else has paid for it. */
  async list(userId: string, ticketId: string): Promise<TicketReturnDTO> {
    await bookingsRepository.transaction(async (tx) => {
      const ticket = await ticketsRepository.lockOwned(tx, ticketId, userId);
      if (ticket.buyerId !== userId) {
        throw new ForbiddenError("Only the person who bought this ticket can return it", {
          code: "NOT_THE_BUYER",
        });
      }

      const now = await bookingsRepository.readClock(tx);
      if (now >= returnsCloseAt(ticket.startsAt)) {
        throw new ForbiddenError("It is too late to return this ticket", {
          code: "RETURNS_CLOSED",
        });
      }
      if (await ticketReturnsRepository.hasListed(tx, ticketId)) {
        await ticketReturnsRepository.keepOffering(tx, ticketId);
        return;
      }

      if (await ticketSharingRepository.hasWorkingLink(tx, ticketId, now)) {
        throw new ConflictError("Turn off the link to this ticket before you return it", {
          code: "TICKET_SHARED",
        });
      }
      // A link that ran out must not come back to life
      await ticketSharingRepository.cancelOpen(tx, ticketId, now);
      await ticketReturnsRepository.create(tx, ticketId, userId, now);
    });
    return this.getOwn(userId, ticketId);
  }

  /**
   * Takes the ticket off offer again. If someone is deciding about it right now, they keep the time
   * they were promised, but nobody comes after them. Otherwise a long waitlist could keep the
   * seller from ever getting the ticket back. Doing it twice changes nothing.
   */
  async withdraw(userId: string, ticketId: string): Promise<TicketReturnDTO> {
    await bookingsRepository.transaction(async (tx) => {
      await ticketsRepository.lockOwned(tx, ticketId, userId);
      const now = await bookingsRepository.readClock(tx);
      if (await returnOffersRepository.hasOpen(tx, ticketId, now)) {
        await ticketReturnsRepository.stopOffering(tx, ticketId, now);
        return;
      }
      await ticketReturnsRepository.cancelListed(tx, ticketId, now);
    });
    return this.getOwn(userId, ticketId);
  }
}

export const ticketReturnsService = new TicketReturnsService();
