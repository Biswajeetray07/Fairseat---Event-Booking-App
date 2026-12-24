import type { EventDetailRecord, EventSummaryRecord } from "./events.repository.js";

/** An event in a list. Prices are in the smallest unit of the currency (paise for INR). */
export interface EventSummaryDTO {
  id: string;
  title: string;
  category: string;
  venue: string;
  city: string;
  startsAt: Date;
  salesOpenAt: Date;
  status: string;
  startingPrice: number;
  currency: string;
}

export interface EventDetailDTO extends EventSummaryDTO {
  description: string;
  ticketLimit: number;
  seatCount: number;
  priceTiers: { id: string; name: string; price: number; currency: string }[];
}

export interface EventPageDTO {
  events: EventSummaryDTO[];
  /** Send this as `cursor` to get the next page. Null on the last page. */
  nextCursor: string | null;
}

export function toEventSummaryDTO(event: EventSummaryRecord): EventSummaryDTO {
  const [cheapest] = event.priceTiers;
  return {
    id: event.id,
    title: event.title,
    category: event.category,
    venue: event.venue,
    city: event.city,
    startsAt: event.startsAt,
    salesOpenAt: event.salesOpenAt,
    status: event.status,
    startingPrice: cheapest.price,
    currency: cheapest.currency,
  };
}

export function toEventDetailDTO(event: EventDetailRecord): EventDetailDTO {
  return {
    ...toEventSummaryDTO(event),
    description: event.description,
    ticketLimit: event.ticketLimit,
    seatCount: event._count.seats,
    priceTiers: event.priceTiers,
  };
}
