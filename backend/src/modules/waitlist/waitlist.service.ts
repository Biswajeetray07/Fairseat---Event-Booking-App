import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnprocessableError,
} from "../../errors/app.error.js";
import { bookingsRepository } from "../bookings/bookings.repository.js";
import { eventsRepository } from "../events/events.repository.js";
import { returnsCloseAt } from "../ticket-returns/ticket-returns.schedule.js";
import { toWaitlistDTO, type WaitlistDTO } from "./waitlist.dto.js";
import { waitlistRepository } from "./waitlist.repository.js";

type SaleDetails = NonNullable<Awaited<ReturnType<typeof eventsRepository.findSaleDetails>>>;

export class WaitlistService {
  async getOwn(userId: string, eventId: string): Promise<WaitlistDTO> {
    const { startsAt } = await this.findEvent(eventId);
    return toWaitlistDTO(
      await waitlistRepository.findOwn(eventId, userId),
      returnsCloseAt(startsAt),
    );
  }

  /** First come, first served. Asking again while waiting changes nothing. */
  async join(userId: string, eventId: string): Promise<WaitlistDTO> {
    const event = await this.findEvent(eventId);
    const entry = await waitlistRepository.findOwn(eventId, userId);
    if (entry?.status !== "WAITING") {
      await this.assertCanJoin(userId, eventId, event);
      await waitlistRepository.join(eventId, userId);
    }
    return this.getOwn(userId, eventId);
  }

  /** Gives up the place. Joining again later starts at the back. */
  async leave(userId: string, eventId: string): Promise<WaitlistDTO> {
    await waitlistRepository.leave(eventId, userId);
    return this.getOwn(userId, eventId);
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
