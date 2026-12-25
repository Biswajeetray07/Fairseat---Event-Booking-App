import { randomBytes } from "node:crypto";
import { env } from "../../config/env.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../../errors/app.error.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { hashToken } from "../../lib/jwt.js";
import { bookingsRepository } from "../bookings/bookings.repository.js";
import { ticketReturnsRepository } from "../ticket-returns/ticket-returns.repository.js";
import { returnsCloseAt } from "../ticket-returns/ticket-returns.schedule.js";
import { ticketsRepository } from "../tickets/tickets.repository.js";
import { LINK_LIFETIME_MS } from "./ticket-sharing.constants.js";
import {
  toSharedTicketDTO,
  type ClaimedTicketDTO,
  type ShareLinkDTO,
  type SharedTicketDTO,
} from "./ticket-sharing.dto.js";
import { ticketSharingRepository, type TransferRecord } from "./ticket-sharing.repository.js";

type Tx = Prisma.TransactionClient;

/** The part after the # stays in the browser, so the secret never ends up in a server's logs. */
function linkTo(token: string): string {
  return new URL(`/claim#${token}`, env.CORS_ORIGIN).href;
}

function ticketUsedError(): ConflictError {
  return new ConflictError("This ticket has already been used to enter the event", {
    code: "TICKET_USED",
  });
}

function assertClaimable(transfer: TransferRecord, now: Date): void {
  if (transfer.claimedAt) {
    throw new ConflictError("Someone has already claimed this ticket", { code: "LINK_USED" });
  }
  // Before the next check, because using a ticket also turns its link off
  if (transfer.ticket.checkedInAt) throw ticketUsedError();
  if (transfer.cancelledAt) {
    throw new ConflictError("The owner of this ticket has turned this link off", {
      code: "LINK_TURNED_OFF",
    });
  }
  if (now >= transfer.expiresAt || now >= transfer.ticket.bookingSeat.booking.event.startsAt) {
    throw new ConflictError("This link has run out. Ask your friend for a new one.", {
      code: "LINK_EXPIRED",
    });
  }
}

export class TicketSharingService {
  /** Creates a link that gives the ticket to whoever claims it. Turns off the one before. */
  async share(userId: string, ticketId: string): Promise<ShareLinkDTO> {
    const token = randomBytes(32).toString("base64url");

    const expiresAt = await bookingsRepository.transaction(async (tx) => {
      const ticket = await ticketsRepository.lockOwned(tx, ticketId, userId);
      const now = await bookingsRepository.readClock(tx);
      if (now >= ticket.startsAt) {
        throw new ForbiddenError("This event has already started, so the ticket stays with you", {
          code: "EVENT_STARTED",
        });
      }
      if (ticket.checkedInAt) throw ticketUsedError();
      if (await ticketReturnsRepository.hasListed(tx, ticketId)) {
        if (now < returnsCloseAt(ticket.startsAt)) {
          throw new ConflictError("Take this ticket back from the waitlist before you share it", {
            code: "TICKET_LISTED",
          });
        }
        // Too late to be sold, so the offer is over
        await ticketReturnsRepository.cancelListed(tx, ticketId, now);
      }

      const linkEndsAt = new Date(
        Math.min(now.getTime() + LINK_LIFETIME_MS, ticket.startsAt.getTime()),
      );
      await ticketSharingRepository.cancelOpen(tx, ticketId, now);
      await ticketSharingRepository.create(tx, {
        ticketId,
        tokenHash: hashToken(token),
        createdAt: now,
        expiresAt: linkEndsAt,
      });
      return linkEndsAt;
    });
    return { url: linkTo(token), expiresAt };
  }

  /** Turns the link off. Doing it again changes nothing. */
  async stopSharing(userId: string, ticketId: string): Promise<void> {
    await bookingsRepository.transaction(async (tx) => {
      await ticketsRepository.lockOwned(tx, ticketId, userId);
      const now = await bookingsRepository.readClock(tx);
      await ticketSharingRepository.cancelOpen(tx, ticketId, now);
    });
  }

  /** What the link is for. Anyone who has it can see this, even without an account. */
  async preview(token: string): Promise<SharedTicketDTO> {
    const transfer = await this.findTransfer(token);
    assertClaimable(transfer, new Date());
    return toSharedTicketDTO(transfer);
  }

  /**
   * Moves the ticket to this person. The old QR code stops working in the same transaction, so
   * there is never a moment with two valid codes or with none.
   */
  async claim(userId: string, token: string): Promise<ClaimedTicketDTO> {
    const { ticketId } = await this.findTransfer(token);

    await bookingsRepository.transaction(async (tx) => {
      const ticket = await ticketsRepository.lock(tx, ticketId);
      if (!ticket) throw new NotFoundError("This link is not valid");
      // Read again, because someone else may have claimed it while we waited for the lock
      const transfer = await this.findTransfer(token, tx);

      if (ticket.ownerId === userId) {
        // Their first try worked, but the answer got lost
        if (transfer.claimedById === userId) return;
        throw new ConflictError("This ticket is already yours. Send the link to a friend.", {
          code: "OWN_TICKET",
        });
      }

      const now = await bookingsRepository.readClock(tx);
      assertClaimable(transfer, now);
      await ticketSharingRepository.claim(tx, transfer.id, ticket, userId, now);
    });
    return { ticketId };
  }

  private async findTransfer(token: string, tx?: Tx): Promise<TransferRecord> {
    const transfer = await ticketSharingRepository.findByTokenHash(hashToken(token), tx);
    if (!transfer) throw new NotFoundError("This link is not valid");
    return transfer;
  }
}

export const ticketSharingService = new TicketSharingService();
