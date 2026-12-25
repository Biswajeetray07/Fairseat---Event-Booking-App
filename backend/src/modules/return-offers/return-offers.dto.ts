import type { OpenOfferRecord } from "./return-offers.repository.js";

/** A returned ticket that one person from the waitlist can have. */
export interface ReturnOfferDTO {
  id: string;
  section: string;
  rowLabel: string;
  number: number;
  /** The name of the price tier. */
  tier: string;
  /** What the first buyer paid, in the smallest unit of the currency (paise for INR). */
  price: number;
  currency: string;
  /** After this, the ticket goes to the next person. */
  expiresAt: Date;
  /** Set once they want to buy it. They can pay for it there. */
  bookingId: string | null;
}

export function toReturnOfferDTO(offer: OpenOfferRecord): ReturnOfferDTO {
  const { id, expiresAt, bookingId, ticketReturn } = offer;
  const { price, seat } = ticketReturn.ticket.bookingSeat;
  return {
    id,
    section: seat.section,
    rowLabel: seat.rowLabel,
    number: seat.number,
    tier: seat.tier.name,
    price,
    currency: seat.tier.currency,
    expiresAt,
    bookingId,
  };
}
