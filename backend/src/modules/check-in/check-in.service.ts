import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnprocessableError,
} from "../../errors/app.error.js";
import { bookingsRepository } from "../bookings/bookings.repository.js";
import { ticketSharingRepository } from "../ticket-sharing/ticket-sharing.repository.js";
import { findManualCodeVersion, readManualCode } from "../tickets/tickets.manual-code.js";
import { readQrCode } from "../tickets/tickets.qr.js";
import { ticketsRepository } from "../tickets/tickets.repository.js";
import {
  toCheckedInTicketDTO,
  type CheckedInTicketDTO,
  type CheckInProgressDTO,
} from "./check-in.dto.js";
import { checkInRepository, type ScannedTicketRecord } from "./check-in.repository.js";
import { checkInOpensAt } from "./check-in.schedule.js";
import type { CheckInInput } from "./check-in.validator.js";

interface ScannedCode {
  ticket: ScannedTicketRecord;
  /** The version of the ticket that this code was made for. */
  version: number;
}

export class CheckInService {
  async getProgress(organizerId: string, eventId: string): Promise<CheckInProgressDTO> {
    const { startsAt } = await this.findOwnEvent(eventId, organizerId);
    return {
      opensAt: checkInOpensAt(startsAt),
      ...(await checkInRepository.countTickets(eventId)),
    };
  }

  /**
   * Lets one person in. The lock on the ticket makes sure that two doors cannot both accept it,
   * and that a friend cannot claim it at the same moment.
   */
  async checkIn(
    organizerId: string,
    eventId: string,
    { code, checkInId }: CheckInInput,
  ): Promise<CheckedInTicketDTO> {
    const { startsAt } = await this.findOwnEvent(eventId, organizerId);
    const { ticket, version } = await this.readCode(eventId, code);

    const checkedInAt = await bookingsRepository.transaction(async (tx) => {
      const locked = await ticketsRepository.lock(tx, ticket.id);
      if (!locked) {
        throw new ConflictError("This ticket was returned, and someone else has bought the seat", {
          code: "TICKET_RETURNED",
        });
      }
      if (locked.qrVersion !== version) {
        throw new ConflictError(
          "This code is out of date, because the ticket was given to someone else",
          { code: "TICKET_OUTDATED" },
        );
      }
      if (locked.checkedInAt) {
        // This scan already let them in, but the answer got lost
        if (locked.checkInId === checkInId) return locked.checkedInAt;
        throw new ConflictError("Someone has already come in with this ticket", {
          code: "TICKET_USED",
          details: toCheckedInTicketDTO(ticket, locked.checkedInAt),
        });
      }

      const now = await bookingsRepository.readClock(tx);
      if (now < checkInOpensAt(startsAt)) {
        throw new ForbiddenError("Check in opens 24 hours before the event", {
          code: "CHECK_IN_NOT_OPEN",
        });
      }
      await ticketSharingRepository.cancelOpen(tx, ticket.id, now);
      await ticketsRepository.markCheckedIn(tx, locked, checkInId, now);
      return now;
    });
    return toCheckedInTicketDTO(ticket, checkedInAt);
  }

  /** Finds the ticket that a code belongs to. Throws if we never made this code. */
  private async readCode(eventId: string, text: string): Promise<ScannedCode> {
    const qrCode = readQrCode(text);
    if (qrCode) {
      const ticket = await checkInRepository.findTicket(qrCode.id);
      if (ticket && ticket.bookingSeat.booking.eventId !== eventId) {
        throw new ConflictError("This ticket is for another event", {
          code: "TICKET_FOR_OTHER_EVENT",
        });
      }
      if (ticket) return { ticket, version: qrCode.qrVersion };
    }

    const manualCode = readManualCode(text);
    if (manualCode) {
      const tickets = await checkInRepository.findTicketsByPrefix(eventId, manualCode.idPrefix);
      for (const ticket of tickets) {
        const version = findManualCodeVersion(ticket, manualCode.code);
        if (version !== null) return { ticket, version };
      }
    }
    throw new UnprocessableError("This is not a ticket for this event", {
      code: "TICKET_INVALID",
    });
  }

  private async findOwnEvent(id: string, organizerId: string): Promise<{ startsAt: Date }> {
    const event = await checkInRepository.findOwnEvent(id, organizerId);
    if (!event) throw new NotFoundError("Event not found");
    return event;
  }
}

export const checkInService = new CheckInService();
