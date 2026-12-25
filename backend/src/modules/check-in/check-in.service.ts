import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnprocessableError,
} from "../../errors/app.error.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { bookingsRepository } from "../bookings/bookings.repository.js";
import { ticketSharingRepository } from "../ticket-sharing/ticket-sharing.repository.js";
import { findManualCodeVersion, readManualCode } from "../tickets/tickets.manual-code.js";
import { readQrCode } from "../tickets/tickets.qr.js";
import { ticketsRepository, type LockedTicket } from "../tickets/tickets.repository.js";
import {
  toCheckedInTicketDTO,
  toSeatDTO,
  type CheckedInTicketDTO,
  type CheckInProgressDTO,
  type CheckInResultDTO,
} from "./check-in.dto.js";
import { checkInRepository, type ScannedTicketRecord } from "./check-in.repository.js";
import { checkInOpensAt } from "./check-in.schedule.js";
import type { CheckInInput } from "./check-in.validator.js";

function checkInGoneError(): ConflictError {
  return new ConflictError("This check in was undone. Scan the ticket again.", {
    code: "CHECK_IN_UNDONE",
  });
}

interface ScannedCode {
  ticket: ScannedTicketRecord;
  /** The version of the ticket that this code was made for. */
  version: number;
}

/**
 * Locks several tickets, always in the same order. Two doors that each wait for a ticket of the
 * other would otherwise wait forever.
 */
async function lockAll(
  tx: Prisma.TransactionClient,
  tickets: ScannedTicketRecord[],
): Promise<LockedTicket[]> {
  const locked: LockedTicket[] = [];
  for (const id of [...new Set(tickets.map((ticket) => ticket.id))].sort()) {
    const ticket = await ticketsRepository.lock(tx, id);
    if (ticket) locked.push(ticket);
  }
  return locked;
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
  ): Promise<CheckInResultDTO> {
    const { startsAt } = await this.findOwnEvent(eventId, organizerId);
    const { ticket, version } = await this.readCode(eventId, code);

    const { checkedInAt, ownerId } = await bookingsRepository.transaction(async (tx) => {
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
        if (locked.checkInId === checkInId) {
          return { checkedInAt: locked.checkedInAt, ownerId: locked.ownerId };
        }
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
      return { checkedInAt: now, ownerId: locked.ownerId };
    });
    const others = await checkInRepository.findUnused(eventId, ownerId);
    return { ...toCheckedInTicketDTO(ticket, checkedInAt), others: others.map(toSeatDTO) };
  }

  /**
   * After a scan, also lets in everyone else whose ticket is on the same phone. All of them get the
   * ID of that scan, so asking again changes nothing, and undoing it undoes the whole group.
   * Returns every ticket that this scan has let in.
   */
  async checkInGroup(
    organizerId: string,
    eventId: string,
    checkInId: string,
  ): Promise<CheckedInTicketDTO[]> {
    await this.findOwnEvent(eventId, organizerId);
    const scanned = await checkInRepository.findCheckedIn(eventId, checkInId);
    if (scanned.length === 0) throw checkInGoneError();
    const { ownerId } = scanned[0];
    const unused = await checkInRepository.findUnused(eventId, ownerId);

    await bookingsRepository.transaction(async (tx) => {
      const tickets = await lockAll(tx, [...scanned, ...unused]);
      // Someone may have undone the scan in the meantime
      if (!tickets.some((ticket) => ticket.checkInId === checkInId)) throw checkInGoneError();

      const now = await bookingsRepository.readClock(tx);
      for (const ticket of tickets) {
        // Another door was faster, or a friend has claimed it
        if (ticket.checkedInAt || ticket.ownerId !== ownerId) continue;
        if (await ticketSharingRepository.hasWorkingLink(tx, ticket.id, now)) continue;
        await ticketsRepository.markCheckedIn(tx, ticket, checkInId, now);
      }
    });

    const group = await checkInRepository.findCheckedIn(eventId, checkInId);
    return group.flatMap((ticket) =>
      ticket.checkedInAt ? toCheckedInTicketDTO(ticket, ticket.checkedInAt) : [],
    );
  }

  /**
   * For a check-in that was a mistake. The tickets can then be used again. Undoing it twice changes
   * nothing, and neither does a request that arrives after someone else came in with the ticket.
   */
  async undo(organizerId: string, eventId: string, checkInId: string): Promise<CheckInProgressDTO> {
    await this.findOwnEvent(eventId, organizerId);
    const scanned = await checkInRepository.findCheckedIn(eventId, checkInId);
    await bookingsRepository.transaction(async (tx) => {
      const tickets = await lockAll(tx, scanned);
      const now = await bookingsRepository.readClock(tx);
      for (const ticket of tickets) {
        if (ticket.checkInId === checkInId) await ticketsRepository.undoCheckIn(tx, ticket, now);
      }
    });
    return this.getProgress(organizerId, eventId);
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
