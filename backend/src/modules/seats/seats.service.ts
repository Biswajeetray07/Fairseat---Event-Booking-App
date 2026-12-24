import { NotFoundError } from "../../errors/app.error.js";
import { eventsRepository } from "../events/events.repository.js";
import { toSeatDTO, type SeatDTO } from "./seats.dto.js";
import { seatsRepository } from "./seats.repository.js";

export class SeatsService {
  async listForEvent(eventId: string): Promise<SeatDTO[]> {
    const event = await eventsRepository.findSaleDetails(eventId);
    if (!event) throw new NotFoundError("Event not found");

    const seats = await seatsRepository.findByEvent(eventId);
    const now = new Date();
    return seats.map((seat) => toSeatDTO(seat, now));
  }
}

export const seatsService = new SeatsService();
