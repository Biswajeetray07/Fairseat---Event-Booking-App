/** A returned ticket that one person can have until expiresAt. */
export interface ReturnOffer {
  id: string;
  section: string;
  rowLabel: string;
  number: number;
  /** The name of the price tier. */
  tier: string;
  /** What the first buyer paid, in the smallest unit of the currency (paise for INR). */
  price: number;
  currency: string;
  expiresAt: string;
  /** Set once they want to buy it. */
  bookingId: string | null;
}

/** Where the signed-in user stands on the waitlist of an event. Dates arrive as ISO strings. */
export interface WaitlistPlace {
  /** MISSED means that they knew about an offer and let it run out, which costs their place. */
  status: "NOT_JOINED" | "WAITING" | "LEFT" | "MISSED";
  /** Only set while waiting. */
  peopleAhead: number | null;
  offer: ReturnOffer | null;
  /** From then on, no tickets are taken back. */
  closesAt: string;
}
