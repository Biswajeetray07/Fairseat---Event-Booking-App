import type { TicketRecord } from "../tickets/tickets.repository.js";
import { isStillOnOffer, returnsCloseAt } from "./ticket-returns.schedule.js";

export type TicketReturnStatusDTO =
  | "NOT_LISTED"
  /** On offer. The ticket stays valid until someone has paid for it. */
  | "LISTED"
  /** A friend gave them the ticket, so the refund would go to someone else. */
  | "NOT_THE_BUYER"
  /** It is too late to return it. */
  | "CLOSED";

export interface TicketReturnDTO {
  status: TicketReturnStatusDTO;
  closesAt: Date;
  /** Set while someone from the waitlist is deciding. */
  offeredUntil: Date | null;
  /** The seller wants it back. The person who is deciding is the last one who can buy it. */
  isEnding: boolean;
  /** How many people on the event's waitlist could get it. */
  peopleWaiting: number;
  /** The price that was paid, in the smallest unit of the currency (paise for INR). */
  refundAmount: number;
  currency: string;
}

function statusOf(ticket: TicketRecord, userId: string, now: Date): TicketReturnStatusDTO {
  const { userId: buyerId, event } = ticket.bookingSeat.booking;
  if (buyerId !== userId) return "NOT_THE_BUYER";
  if (now >= returnsCloseAt(event.startsAt)) return "CLOSED";
  return ticket.returns.some((open) => isStillOnOffer(open, now)) ? "LISTED" : "NOT_LISTED";
}

export function toTicketReturnDTO(
  ticket: TicketRecord,
  userId: string,
  peopleWaiting: number,
  now = new Date(),
): TicketReturnDTO {
  const { price, seat, booking } = ticket.bookingSeat;
  const status = statusOf(ticket, userId, now);
  const isListed = status === "LISTED";
  const offer = ticket.returns[0]?.offers[0];
  return {
    status,
    closesAt: returnsCloseAt(booking.event.startsAt),
    offeredUntil: isListed && offer && offer.expiresAt > now ? offer.expiresAt : null,
    isEnding: isListed && ticket.returns[0].withdrawnAt !== null,
    peopleWaiting,
    refundAmount: price,
    currency: seat.tier.currency,
  };
}
