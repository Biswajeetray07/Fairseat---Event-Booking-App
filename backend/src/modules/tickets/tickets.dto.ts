import { isStillOnOffer, returnsCloseAt } from "../ticket-returns/ticket-returns.schedule.js";
import { createManualCode } from "./tickets.manual-code.js";
import { createQrCode } from "./tickets.qr.js";
import type { TicketRecord } from "./tickets.repository.js";

export interface TicketDTO {
  id: string;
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
  /** In the smallest unit of the currency (paise for INR). */
  price: number;
  currency: string;
  /** The text to show as a QR code. */
  qrCode: string;
  /** 16 characters to read out at the door if the QR code cannot be scanned. */
  manualCode: string;
  /** Set once someone has come in with this ticket. */
  checkedInAt: Date | null;
  /** Set while someone could claim this ticket with a link. The link itself is not stored. */
  share: { expiresAt: Date } | null;
  /** On offer for the waitlist. It cannot be shared at the same time. */
  isListed: boolean;
}

export function toTicketDTO(ticket: TicketRecord): TicketDTO {
  const { price, seat, booking } = ticket.bookingSeat;
  const [link] = ticket.transfers;
  const now = new Date();
  return {
    id: ticket.id,
    event: booking.event,
    section: seat.section,
    rowLabel: seat.rowLabel,
    number: seat.number,
    tier: seat.tier.name,
    price,
    currency: seat.tier.currency,
    qrCode: createQrCode(ticket),
    manualCode: createManualCode(ticket),
    checkedInAt: ticket.checkedInAt,
    share: link && link.expiresAt > now ? { expiresAt: link.expiresAt } : null,
    isListed:
      ticket.returns.some((open) => isStillOnOffer(open, now)) &&
      now < returnsCloseAt(booking.event.startsAt),
  };
}
