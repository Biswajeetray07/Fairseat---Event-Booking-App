import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnprocessableError,
} from "../../errors/app.error.js";
import { bookingsRepository } from "../bookings/bookings.repository.js";
import { eventsRepository } from "../events/events.repository.js";
import { returnOffersRepository } from "../return-offers/return-offers.repository.js";
import { returnOffersService } from "../return-offers/return-offers.service.js";
import { returnsCloseAt } from "../ticket-returns/ticket-returns.schedule.js";
import { toWaitlistDTO, type WaitlistDTO } from "./waitlist.dto.js";
import { waitlistRepository } from "./waitlist.repository.js";

type SaleDetails = NonNullable<Awaited<ReturnType<typeof eventsRepository.findSaleDetails>>>;

export class WaitlistService {
  async getOwn(userId: string, eventId: string): Promise<WaitlistDTO> {
    const { startsAt } = await this.findEvent(eventId);
    let [entry, offer] = await this.findPlace(eventId, userId);
    if (offer && offer.expiresAt <= new Date()) {
      // The job has not noticed it yet. Closing it decides if they keep their place.
      await returnOffersRepository.closeExpired();
      [entry, offer] = await this.findPlace(eventId, userId);
    }
    return toWaitlistDTO(entry, offer, returnsCloseAt(startsAt));
  }

  /** First come, first served. Asking again while waiting changes nothing. */
  async join(userId: string, eventId: string): Promise<WaitlistDTO> {
    const event = await this.findEvent(eventId);
    const place = await this.getOwn(userId, eventId);
    if (place.status === "WAITING") return place;

    await this.assertCanJoin(userId, eventId, event);
    await waitlistRepository.join(eventId, userId);
    return this.getOwn(userId, eventId);
  }

  /** Gives up the place, and a ticket that is offered to them right now. */
  async leave(userId: string, eventId: string): Promise<WaitlistDTO> {
    await bookingsRepository.transaction(async (tx) => {
      // Otherwise they could get a new offer in the same moment
      await returnOffersRepository.lockEvent(tx, eventId);
      // The offer before the place, in the same order as when an offer runs out
      await returnOffersService.declineOpen(tx, eventId, userId);
      await waitlistRepository.leave(tx, eventId, userId);
    });
    return this.getOwn(userId, eventId);
  }

  private findPlace(eventId: string, userId: string) {
    return Promise.all([
      waitlistRepository.findOwn(eventId, userId),
      returnOffersRepository.findOpen(eventId, userId),
    ]);
  }

  private async assertCanJoin(
    userId: string,
    eventId: string,
    { startsAt, salesOpenAt, ticketLimit, isDemo }: SaleDetails,
  ): Promise<void> {
    if (isDemo) {
      throw new ForbiddenError("Only simulated buyers can join this event", { code: "DEMO_ONLY" });
    }
    const now = new Date();
    if (now < salesOpenAt) {
      throw new ForbiddenError("Ticket sales have not opened yet", {
        code: "SALE_NOT_OPEN",
        details: { salesOpenAt },
      });
    }
    if (now >= returnsCloseAt(startsAt)) {
      throw new ForbiddenError("The waitlist is closed, because the event starts soon", {
        code: "WAITLIST_CLOSED",
      });
    }
    if (await waitlistRepository.hasFreeSeats(eventId)) {
      throw new ConflictError("There are still free seats, so you do not have to wait", {
        code: "SEATS_AVAILABLE",
      });
    }
    if ((await bookingsRepository.countTickets(userId, eventId)) >= ticketLimit) {
      throw new UnprocessableError(`You can have at most ${ticketLimit} tickets for this event`, {
        code: "TICKET_LIMIT",
        details: { ticketLimit },
      });
    }
  }

  private async findEvent(eventId: string): Promise<SaleDetails> {
    const event = await eventsRepository.findSaleDetails(eventId);
    if (!event) throw new NotFoundError("Event not found");
    return event;
  }
}

export const waitlistService = new WaitlistService();
