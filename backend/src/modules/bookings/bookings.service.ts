import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnprocessableError,
} from "../../errors/app.error.js";
import { eventsRepository } from "../events/events.repository.js";
import { currentSeatStatus } from "../seats/seats.availability.js";
import { HOLD_DURATION_MS } from "./bookings.constants.js";
import { toBookingDTO, type BookingDTO } from "./bookings.dto.js";
import { bookingsRepository, type BookingRecord } from "./bookings.repository.js";

export class BookingsService {
  /**
   * Reserves the seats for 10 minutes. The buyer gets all of them or none.
   *
   * NAIVE, on purpose: it reads the seats, checks them, and then writes. Two requests can
   * both read a seat as available before either one writes, and then both get it. This
   * version stays in git as "naive-booking", to show the bug the safe version fixes.
   */
  async holdSeats(userId: string, eventId: string, seatIds: number[]): Promise<BookingDTO> {
    const event = await eventsRepository.findSaleDetails(eventId);
    if (!event) throw new NotFoundError("Event not found");

    const now = new Date();
    if (now < event.salesOpenAt) {
      throw new ForbiddenError("Ticket sales have not opened yet", {
        code: "SALE_NOT_OPEN",
        details: { salesOpenAt: event.salesOpenAt },
      });
    }
    if (now >= event.startsAt) {
      throw new ForbiddenError("This event has already started", { code: "SALE_CLOSED" });
    }
    if (seatIds.length > event.ticketLimit) {
      throw new UnprocessableError(`You can book at most ${event.ticketLimit} tickets`, {
        code: "TICKET_LIMIT",
        details: { ticketLimit: event.ticketLimit },
      });
    }

    const seats = await bookingsRepository.findRequestedSeats(eventId, seatIds);
    if (seats.length !== seatIds.length) {
      throw new NotFoundError("This event does not have all of these seats");
    }

    const taken = seats.filter((seat) => currentSeatStatus(seat, now) !== "AVAILABLE");
    if (taken.length > 0) {
      throw new ConflictError("Someone else already has at least one of these seats", {
        code: "SEAT_TAKEN",
        details: { seatIds: taken.map((seat) => seat.id) },
      });
    }

    // The bug lives here: other requests can pass the check above before this one writes
    const expiresAt = new Date(now.getTime() + HOLD_DURATION_MS);
    const booking = await bookingsRepository.createHold({ userId, eventId, seats, now, expiresAt });
    return toBookingDTO(booking);
  }

  async getOwn(id: string, userId: string): Promise<BookingDTO> {
    return toBookingDTO(await this.findOwned(id, userId));
  }

  /** Gives unpaid seats back early. Cancelling again changes nothing. */
  async cancel(id: string, userId: string): Promise<BookingDTO> {
    const booking = await this.findOwned(id, userId);
    if (booking.status === "CONFIRMED") {
      throw new ConflictError("A paid booking cannot be released", { code: "BOOKING_CONFIRMED" });
    }

    if (booking.status === "PENDING") await bookingsRepository.cancel(id);
    return this.getOwn(id, userId);
  }

  private async findOwned(id: string, userId: string): Promise<BookingRecord> {
    const booking = await bookingsRepository.findOwned(id, userId);
    if (!booking) throw new NotFoundError("Booking not found");
    return booking;
  }
}

export const bookingsService = new BookingsService();
