import { createQrCode } from "./tickets.qr.js";
import type { TicketRecord } from "./tickets.repository.js";

export interface TicketDTO {
  id: string;
  event: { id: string; title: string; venue: string; city: string; startsAt: Date };
  section: string;
  rowLabel: string;
  number: number;
  tier: string;
  /** In the smallest unit of the currency (paise for INR). */
  price: number;
  currency: string;
  /** The text to show as a QR code. */
  qrCode: string;
  /** Set while someone could claim this ticket with a link. The link itself is not stored. */
  share: { expiresAt: Date } | null;
}

export function toTicketDTO(ticket: TicketRecord): TicketDTO {
  const { price, seat, booking } = ticket.bookingSeat;
  const [link] = ticket.transfers;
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
    share: link && link.expiresAt > new Date() ? { expiresAt: link.expiresAt } : null,
  };
}
