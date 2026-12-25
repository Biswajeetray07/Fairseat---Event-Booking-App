import { ConflictError, ForbiddenError, NotFoundError } from "../../errors/app.error.js";
import { logger } from "../../lib/logger.js";
import { shareInProgress } from "../../lib/share-in-progress.js";
import { eventsRepository } from "../events/events.repository.js";
import { toWaitingRoomDTO, type WaitingRoomDTO } from "./waiting-room.dto.js";
import { waitingRoomRepository } from "./waiting-room.repository.js";
import { waitingRoomOpensAt } from "./waiting-room.schedule.js";

function notYourTurnError(): ForbiddenError {
  return new ForbiddenError("Wait for your turn in the waiting room before you pick seats", {
    code: "NOT_YOUR_TURN",
  });
}

export class WaitingRoomService {
  // Many people join in the same moment
  private readonly findSaleDetails = shareInProgress((eventId) =>
    eventsRepository.findSaleDetails(eventId),
  );

  /** One place per person. Asking again while waiting changes nothing, so it is safe to repeat. */
  async join(userId: string, eventId: string): Promise<WaitingRoomDTO> {
    const { salesOpenAt, startsAt, isDemo } = await this.findEvent(eventId);
    // The event is deleted soon, and with it everything that a real person would buy
    if (isDemo) {
      throw new ForbiddenError("Only simulated buyers can join this event", { code: "DEMO_ONLY" });
    }
    const opensAt = waitingRoomOpensAt(salesOpenAt);
    const now = new Date();
    if (now < opensAt) {
      throw new ForbiddenError("The waiting room is not open yet", {
        code: "WAITING_ROOM_NOT_OPEN",
        details: { opensAt },
      });
    }
    if (now >= startsAt) {
      throw new ForbiddenError("This event has already started", { code: "SALE_CLOSED" });
    }

    await waitingRoomRepository.join(eventId, userId);
    return this.getOwn(userId, eventId);
  }

  async getOwn(userId: string, eventId: string): Promise<WaitingRoomDTO> {
    const { salesOpenAt } = await this.findEvent(eventId);
    return toWaitingRoomDTO(salesOpenAt, await waitingRoomRepository.findOwn(eventId, userId));
  }

  /** Starts the time to pick seats. Coming in twice does not give more time. */
  async enter(userId: string, eventId: string): Promise<WaitingRoomDTO> {
    await this.findEvent(eventId);
    if (!(await waitingRoomRepository.enter(eventId, userId))) {
      await this.assertInside(userId, eventId);
    }
    return this.getOwn(userId, eventId);
  }

  /** Gives up the place. Joining again later starts at the back. */
  async leave(userId: string, eventId: string): Promise<WaitingRoomDTO> {
    await waitingRoomRepository.leave(eventId, userId);
    return this.getOwn(userId, eventId);
  }

  /** Call this before holding seats for an event that has a waiting room. */
  async assertInside(userId: string, eventId: string): Promise<void> {
    if (!(await waitingRoomRepository.isInside(eventId, userId))) throw notYourTurnError();
  }

  /** Only for the leading server. Returns false if another server leads now. */
  async letPeopleIn(eventId: string, token: number): Promise<boolean> {
    await waitingRoomRepository.givePlaces(eventId, token);
    const invited = await waitingRoomRepository.inviteNext(eventId, token);
    if (invited === null) return false;

    if (invited > 0) logger.info({ eventId, invited, token }, "Let people into the event");
    return true;
  }

  /** Throws if there is no such event or if it has no waiting room. */
  async findEvent(eventId: string) {
    const event = await this.findSaleDetails(eventId);
    if (!event) throw new NotFoundError("Event not found");
    if (!event.waitingRoom) {
      throw new ConflictError("This event has no waiting room", { code: "NO_WAITING_ROOM" });
    }
    return event;
  }
}

export const waitingRoomService = new WaitingRoomService();
