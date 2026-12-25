import type { TransferRecord } from "./ticket-sharing.repository.js";

export interface ShareLinkDTO {
  /** Only returned once, because we do not store it. */
  url: string;
  expiresAt: Date;
}

/** What anyone with the link can see before claiming. Not the QR code, and not who sent it. */
export interface SharedTicketDTO {
  event: {
    id: string;
    title: string;
    venue: string;
    city: string;
    startsAt: Date;
    timeZone: string;
  };
  section: string;
  rowLabel: string;
  number: number;
  tier: string;
  expiresAt: Date;
}

export interface ClaimedTicketDTO {
  ticketId: string;
}

export function toSharedTicketDTO({ expiresAt, ticket }: TransferRecord): SharedTicketDTO {
  const { seat, booking } = ticket.bookingSeat;
  return {
    event: booking.event,
    section: seat.section,
    rowLabel: seat.rowLabel,
    number: seat.number,
    tier: seat.tier.name,
    expiresAt,
  };
}
