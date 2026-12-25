import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  TooManyRequestsError,
  UnprocessableError,
} from "../../errors/app.error.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { shareInProgress } from "../../lib/share-in-progress.js";
import { eventsRepository } from "../events/events.repository.js";
import { paymentsRepository } from "../payments/payments.repository.js";
import { returnOffersService } from "../return-offers/return-offers.service.js";
import { currentSeatStatus } from "../seats/seats.availability.js";
import { seatUpdates } from "../seats/seats.updates.js";
import { waitingRoomService } from "../waiting-room/waiting-room.service.js";
import {
  HOLD_DURATION_MS,
  UNPAID_HOLD_LIMIT,
  UNPAID_HOLD_WINDOW_MS,
} from "./bookings.constants.js";
import { toBookingDTO, type BookingDTO } from "./bookings.dto.js";
import { bookingsRepository, type BookingRecord } from "./bookings.repository.js";
import { assertNoneTaken, SeatTurns } from "./bookings.turns.js";

type SaleDetails = NonNullable<Awaited<ReturnType<typeof eventsRepository.findSaleDetails>>>;

interface HoldRequest {
  userId: string;
  eventId: string;
  seatIds: number[];
  ticketLimit: number;
}

interface HoldResult {
  booking: BookingRecord;
  /** Also has seats of the buyer's earlier hold, if that ran out and was released. */
  changedSeatIds: number[];
}

function activeHoldError(bookingId: string): ConflictError {
  return new ConflictError("You are already holding other seats for this event", {
    code: "ACTIVE_HOLD_EXISTS",
    details: { bookingId },
  });
}

function assertOnSale({ salesOpenAt, startsAt, salesPaused }: SaleDetails): void {
  const now = new Date();
  if (now < salesOpenAt) {
    throw new ForbiddenError("Ticket sales have not opened yet", {
      code: "SALE_NOT_OPEN",
      details: { salesOpenAt },
    });
  }
  if (now >= startsAt) {
    throw new ForbiddenError("This event has already started", { code: "SALE_CLOSED" });
  }
  if (salesPaused) {
    throw new ForbiddenError("The organizer has paused ticket sales. Please come back later.", {
      code: "SALES_PAUSED",
    });
  }
}

export class BookingsService {
  private readonly turns = new SeatTurns((eventId, seatIds) =>
    bookingsRepository.findSeatHolders(eventId, seatIds),
  );
  private readonly findSaleDetails = shareInProgress((eventId) =>
    eventsRepository.findSaleDetails(eventId),
  );

  /**
   * Reserves the seats for 10 minutes. The buyer gets all of them or none.
   * Asking for the same seats again returns the same booking.
   */
  async holdSeats(userId: string, eventId: string, seatIds: number[]): Promise<BookingDTO> {
    const event = await this.findSaleDetails(eventId);
    if (!event) throw new NotFoundError("Event not found");
    assertOnSale(event);
    if (event.waitingRoom) await waitingRoomService.assertInside(userId, eventId);

    const request = { userId, eventId, seatIds, ticketLimit: event.ticketLimit };
    const { booking, changedSeatIds } = await this.turns.run(request, () =>
      bookingsRepository.transaction((tx) => this.lockAndHold(tx, request)),
    );
    seatUpdates.publish(eventId, changedSeatIds);
    return toBookingDTO(booking);
  }

  /** The user's latest bookings, newest first. With an event ID, only the ones for that event. */
  async listOwn(userId: string, eventId?: string): Promise<BookingDTO[]> {
    const bookings = await bookingsRepository.findByUser(userId, eventId);
    const now = new Date();
    return bookings.map((booking) => toBookingDTO(booking, now));
  }

  async getOwn(id: string, userId: string): Promise<BookingDTO> {
    return toBookingDTO(await this.findOwned(id, userId));
  }

  /** Gives unpaid seats back early. Cancelling again changes nothing. */
  async cancel(id: string, userId: string): Promise<BookingDTO> {
    const { event, seats, status, returnOffer } = await this.findOwned(id, userId);
    if (returnOffer && status === "PENDING") {
      // There is no seat to give back, but the ticket has to go to the next person
      await returnOffersService.decline(userId, returnOffer.id);
      return this.getOwn(id, userId);
    }
    const seatIds = seats.map(({ seat }) => seat.id);

    await bookingsRepository.transaction(async (tx) => {
      await bookingsRepository.lockBuyer(tx, userId, event.id);
      await bookingsRepository.lockSeats(tx, event.id, seatIds);
      const [booking] = await bookingsRepository.lockBookings(tx, [id]);

      if (booking.status === "CONFIRMED") {
        throw new ConflictError("A paid booking cannot be released", { code: "BOOKING_CONFIRMED" });
      }
      if (booking.status === "PENDING") {
        await bookingsRepository.cancel(tx, id);
        await paymentsRepository.checkNow(tx, id, await bookingsRepository.readClock(tx));
      }
    });
    seatUpdates.publish(event.id, seatIds);
    return this.getOwn(id, userId);
  }

  /**
   * Clears the way for another booking, because a person has at most one unpaid booking for an
   * event. Refuses if its time has not run out yet. Returns the seats that are free again. The
   * caller must hold the lock on the buyer.
   */
  async endOldHold(
    tx: Prisma.TransactionClient,
    userId: string,
    eventId: string,
  ): Promise<number[]> {
    const previous = await bookingsRepository.findPending(tx, userId, eventId);
    if (!previous) return [];

    const seats = previous.isReturnedTicket
      ? []
      : await bookingsRepository.lockSeats(tx, eventId, previous.seatIds);
    if (previous.expiresAt > (await bookingsRepository.readClock(tx))) {
      throw activeHoldError(previous.id);
    }
    // A late payment may have been settled while we waited for the seats. Then they are sold.
    const [{ status }] = await bookingsRepository.lockBookings(tx, [previous.id]);
    if (status !== "PENDING") return [];

    const ownSeats = seats.filter((seat) => seat.currentBookingId === previous.id);
    if (ownSeats.length > 0) await bookingsRepository.releaseExpired(tx, ownSeats);
    else await bookingsRepository.expire(tx, previous.id);
    return ownSeats.map((seat) => seat.id);
  }

  async assertWithinTicketLimit(
    tx: Prisma.TransactionClient,
    { userId, eventId, seatIds, ticketLimit }: HoldRequest,
  ): Promise<void> {
    const alreadyBought = await bookingsRepository.countTickets(userId, eventId, tx);
    if (alreadyBought + seatIds.length <= ticketLimit) return;

    throw new UnprocessableError(`You can have at most ${ticketLimit} tickets for this event`, {
      code: "TICKET_LIMIT",
      details: { ticketLimit, alreadyBought },
    });
  }

  private async lockAndHold(
    tx: Prisma.TransactionClient,
    { userId, eventId, seatIds, ticketLimit }: HoldRequest,
  ): Promise<HoldResult> {
    await bookingsRepository.lockBuyer(tx, userId, eventId);
    let previous = await bookingsRepository.findPending(tx, userId, eventId);
    if (previous?.isReturnedTicket) {
      await this.endOldHold(tx, userId, eventId);
      previous = null;
    }

    // From here on the seats cannot change, so what we check is still true when we write
    const lockedSeats = await bookingsRepository.lockSeats(tx, eventId, [
      ...new Set([...seatIds, ...(previous?.seatIds ?? [])]),
    ]);
    const now = await bookingsRepository.readClock(tx);

    const stillHolding = lockedSeats.some(
      (seat) => seat.currentBookingId === previous?.id && currentSeatStatus(seat, now) === "HELD",
    );
    if (previous && stillHolding) {
      const sameSeats =
        previous.seatIds.length === seatIds.length &&
        previous.seatIds.every((id) => seatIds.includes(id));
      if (sameSeats) {
        return { booking: await bookingsRepository.findById(tx, previous.id), changedSeatIds: [] };
      }

      throw activeHoldError(previous.id);
    }

    const seats = lockedSeats.filter((seat) => seatIds.includes(seat.id));
    if (seats.length !== seatIds.length) {
      throw new NotFoundError("This event does not have all of these seats");
    }
    assertNoneTaken(
      seats.filter((seat) => currentSeatStatus(seat, now) !== "AVAILABLE").map((seat) => seat.id),
    );
    await this.assertWithinTicketLimit(tx, { userId, eventId, seatIds, ticketLimit });
    await this.assertWithinHoldLimit(tx, userId, eventId, now);

    const expired = lockedSeats.filter(
      (seat) => seat.status === "HELD" && currentSeatStatus(seat, now) === "AVAILABLE",
    );
    if (expired.length > 0) await bookingsRepository.releaseExpired(tx, expired);

    const expiresAt = new Date(now.getTime() + HOLD_DURATION_MS);
    const hold = { userId, eventId, seats, now, expiresAt };
    return {
      booking: await bookingsRepository.createHold(tx, hold),
      changedSeatIds: lockedSeats.map((seat) => seat.id),
    };
  }

  private async assertWithinHoldLimit(
    tx: Prisma.TransactionClient,
    userId: string,
    eventId: string,
    now: Date,
  ): Promise<void> {
    const since = new Date(now.getTime() - UNPAID_HOLD_WINDOW_MS);
    const holdTimes = await bookingsRepository.findUnpaidHoldTimes(tx, userId, eventId, since);
    if (holdTimes.length < UNPAID_HOLD_LIMIT) return;

    // There is room again once the oldest of the holds that fill the limit is out of the window
    const oldest = holdTimes[UNPAID_HOLD_LIMIT - 1];
    throw new TooManyRequestsError(
      (oldest.getTime() - since.getTime()) / 1000,
      "You have held seats for this event too many times without paying. Please try again later.",
      { code: "HOLD_LIMIT" },
    );
  }

  private async findOwned(id: string, userId: string): Promise<BookingRecord> {
    const booking = await bookingsRepository.findOwned(id, userId);
    if (!booking) throw new NotFoundError("Booking not found");
    return booking;
  }
}

export const bookingsService = new BookingsService();
