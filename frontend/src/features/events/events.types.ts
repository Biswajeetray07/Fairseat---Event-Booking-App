// The shapes the API sends. Dates arrive as ISO strings.

export type EventCategory = "CONCERT" | "COMEDY" | "SPORTS" | "FEST";

export interface EventSummary {
  id: string;
  title: string;
  category: EventCategory;
  venue: string;
  city: string;
  startsAt: string;
  /** Seats cannot be held before this moment. */
  salesOpenAt: string;
  /** Of the venue, for example "Asia/Kolkata". */
  timeZone: string;
  /** The cheapest seat, in the smallest unit of the currency (paise for INR). */
  startingPrice: number;
  currency: string;
  /** Where to load the poster from. Null if the event has none. */
  posterUrl: string | null;
}

export interface PriceTier {
  id: string;
  name: string;
  /** In the smallest unit of the currency. */
  price: number;
  currency: string;
}

export interface EventDetail extends EventSummary {
  description: string;
  /** Null if they have not told us their name. */
  organizerName: string | null;
  /** The organizer has stopped new sales for a while. */
  salesPaused: boolean;
  /** The most tickets one person can have for this event. */
  ticketLimit: number;
  /** Null if buyers do not have to wait in line. */
  waitingRoom: { opensAt: string } | null;
  seatCount: number;
  /** Cheapest first. */
  priceTiers: PriceTier[];
}

export interface EventPage {
  events: EventSummary[];
  /** Send this back to get the next page. Null on the last page. */
  nextCursor: string | null;
}
