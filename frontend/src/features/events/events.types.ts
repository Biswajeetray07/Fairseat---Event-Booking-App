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
  /** The cheapest seat, in the smallest unit of the currency (paise for INR). */
  startingPrice: number;
  currency: string;
}

export interface EventPage {
  events: EventSummary[];
  /** Send this back to get the next page. Null on the last page. */
  nextCursor: string | null;
}
