import type { EventCategory, EventDetail, EventSummary } from "../events/events.types";

/** A draft is only visible to its organizer, and can still be changed. */
export type EventStatus = "DRAFT" | "PUBLISHED";

export interface OwnEvent extends EventSummary {
  status: EventStatus;
}

export interface OwnEventDetail extends EventDetail {
  status: EventStatus;
  /** False where the app runs without file storage. */
  canUploadPoster: boolean;
}

/** Blocks of seats. The server creates every seat in them. */
export interface LayoutInput {
  priceTiers: { name: string; price: number }[];
  /** `tier` is the name of one of the price tiers. */
  sections: { name: string; tier: string; rows: number; seatsPerRow: number }[];
}

/** What the API needs to create an event. When a draft is changed, the layout can be left out. */
export interface EventInput {
  title: string;
  description: string;
  category: EventCategory;
  venue: string;
  city: string;
  /** Both moments are ISO strings with a time zone. */
  startsAt: string;
  salesOpenAt: string;
  timeZone: string;
  ticketLimit: number;
  layout?: LayoutInput;
}

interface Sales {
  seatCount: number;
  soldCount: number;
  /** Held right now and not paid for yet. */
  heldCount: number;
  availableCount: number;
  /** From confirmed bookings only, in the smallest unit of the currency. */
  revenue: number;
}

/** How an event is selling, in total and for each price tier (most expensive first). */
export interface EventStats extends Sales {
  currency: string;
  tiers: (Sales & { tierId: string; name: string; price: number })[];
}
