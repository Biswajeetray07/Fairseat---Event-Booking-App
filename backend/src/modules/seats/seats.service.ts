import { NotFoundError } from "../../errors/app.error.js";
import { shareNextLoad } from "../../lib/share-in-progress.js";
import { eventsRepository } from "../events/events.repository.js";
import { toSeatDTO } from "./seats.dto.js";
import { seatsRepository } from "./seats.repository.js";

/** Every seat of an event at one moment. Already JSON, because many people get the same one. */
export interface SeatMap {
  /** A list of SeatDTO. */
  seatsJson: string;
  /** The same list with the server's time. */
  snapshotJson: string;
}

export class SeatsService {
  /**
   * When a sale opens, everyone opens the seat map at once, so they share one read of the seats.
   * It never started before they asked. With an older one, a browser could miss a change: too
   * late to be in the map, and sent before the browser was listening.
   */
  readonly findSeatMap = shareNextLoad((eventId) => this.loadSeatMap(eventId));

  private async loadSeatMap(eventId: string): Promise<SeatMap> {
    const event = await eventsRepository.findSaleDetails(eventId);
    if (!event) throw new NotFoundError("Event not found");

    const seats = await seatsRepository.findByEvent(eventId);
    const serverTime = new Date();
    const seatsJson = JSON.stringify(seats.map((seat) => toSeatDTO(seat, serverTime)));
    return {
      seatsJson,
      snapshotJson: `{"serverTime":${JSON.stringify(serverTime)},"seats":${seatsJson}}`,
    };
  }
}

export const seatsService = new SeatsService();
