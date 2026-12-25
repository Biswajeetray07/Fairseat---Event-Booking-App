import { env } from "../../config/env.js";
import { waitingRoomOpensAt } from "../waiting-room/waiting-room.schedule.js";
import { posterUrl } from "./events.poster.js";
import type { EventDetailRecord, EventSummaryRecord, TierSales } from "./events.repository.js";

/** An event in a list. Prices are in the smallest unit of the currency (paise for INR). */
export interface EventSummaryDTO {
  id: string;
  title: string;
  category: string;
  venue: string;
  city: string;
  startsAt: Date;
  salesOpenAt: Date;
  /** Where the event takes place, such as "Asia/Kolkata". Show its dates in this zone. */
  timeZone: string;
  status: string;
  startingPrice: number;
  currency: string;
  /** Where to load the poster from. Null if the event has none. */
  posterUrl: string | null;
}

export interface EventDetailDTO extends EventSummaryDTO {
  description: string;
  ticketLimit: number;
  /** Null if buyers do not have to wait in line. */
  waitingRoom: { opensAt: Date } | null;
  /** The organizer has stopped new sales for now. */
  salesPaused: boolean;
  /** Null if the organizer has not set a name. */
  organizerName: string | null;
  seatCount: number;
  priceTiers: { id: string; name: string; price: number; currency: string }[];
}

/** What only the event's organizer sees. */
export interface OwnEventDetailDTO extends EventDetailDTO {
  /** False where the app runs without file storage. */
  canUploadPoster: boolean;
}

export interface EventPageDTO {
  events: EventSummaryDTO[];
  /** Send this as `cursor` to get the next page. Null on the last page. */
  nextCursor: string | null;
}

/** What the web app needs to upload a poster straight to file storage. */
export interface PosterUploadDTO {
  /** Send the file here with PUT. Its type and size must be the ones that were announced. */
  uploadUrl: string;
  /** Send this back afterwards, so the poster can be checked and attached to the event. */
  key: string;
  expiresInSeconds: number;
  maxBytes: number;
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
    timeZone: event.timeZone,
    status: event.status,
    startingPrice: cheapest.price,
    currency: cheapest.currency,
    posterUrl: posterUrl(event.posterPath),
  };
}

export function toEventDetailDTO(event: EventDetailRecord): EventDetailDTO {
  return {
    ...toEventSummaryDTO(event),
    description: event.description,
    ticketLimit: event.ticketLimit,
    waitingRoom: event.waitingRoom ? { opensAt: waitingRoomOpensAt(event.salesOpenAt) } : null,
    salesPaused: event.salesPaused,
    organizerName: event.organizer.name,
    seatCount: event._count.seats,
    priceTiers: event.priceTiers,
  };
}

export function toOwnEventDetailDTO(event: EventDetailRecord): OwnEventDetailDTO {
  return { ...toEventDetailDTO(event), canUploadPoster: env.POSTERS_ENABLED };
}

interface SalesDTO {
  seatCount: number;
  soldCount: number;
  /** Held right now and not paid for yet. */
  heldCount: number;
  availableCount: number;
  /** From confirmed bookings only, in the smallest unit of the currency. */
  revenue: number;
}

/** How an event is selling, in total and for each price tier (most expensive first). */
export interface EventStatsDTO extends SalesDTO {
  currency: string;
  tiers: (SalesDTO & { tierId: string; name: string; price: number })[];
}

export function toEventStatsDTO(sales: TierSales[]): EventStatsDTO {
  const tiers = sales.map((tier) => ({
    tierId: tier.tierId,
    name: tier.name,
    price: tier.price,
    seatCount: tier.seatCount,
    soldCount: tier.soldCount,
    heldCount: tier.heldCount,
    availableCount: tier.seatCount - tier.soldCount - tier.heldCount,
    revenue: tier.revenue,
  }));
  const sum = (count: (tier: (typeof tiers)[number]) => number) =>
    tiers.reduce((total, tier) => total + count(tier), 0);

  return {
    currency: sales[0]?.currency ?? "INR",
    seatCount: sum((tier) => tier.seatCount),
    soldCount: sum((tier) => tier.soldCount),
    heldCount: sum((tier) => tier.heldCount),
    availableCount: sum((tier) => tier.availableCount),
    revenue: sum((tier) => tier.revenue),
    tiers,
  };
}
