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
}

export function toTicketDTO(ticket: TicketRecord): TicketDTO {
  const { price, seat, booking } = ticket.bookingSeat;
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
  };
}
