import { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import { withQueryTimeLimit } from "../../lib/query-time-limit.js";
import { buildLayout } from "./events.layout.js";
import type { EventLayout, ListEventsQuery } from "./events.validator.js";

/** What a list of events shows. The first price tier is the cheapest. */
const EVENT_SUMMARY = {
  id: true,
  title: true,
  category: true,
  venue: true,
  city: true,
  startsAt: true,
  salesOpenAt: true,
  timeZone: true,
  status: true,
  posterPath: true,
  priceTiers: {
    select: { id: true, name: true, price: true, currency: true },
    orderBy: { price: "asc" },
  },
} satisfies Prisma.EventSelect;

const EVENT_DETAIL = {
  ...EVENT_SUMMARY,
  description: true,
  ticketLimit: true,
  waitingRoom: true,
  salesPaused: true,
  organizer: { select: { name: true } },
  _count: { select: { seats: true } },
} satisfies Prisma.EventSelect;

export type EventSummaryRecord = Prisma.EventGetPayload<{ select: typeof EVENT_SUMMARY }>;
export type EventDetailRecord = Prisma.EventGetPayload<{ select: typeof EVENT_DETAIL }>;

/** What one price tier of an event has sold so far. */
export interface TierSales {
  tierId: string;
  name: string;
  price: number;
  currency: string;
  seatCount: number;
  soldCount: number;
  /** Seats that someone is holding right now and has not paid for yet. */
  heldCount: number;
  /** From confirmed bookings only, in the smallest unit of the currency. */
  revenue: number;
}

type EventFields = Omit<Prisma.EventUncheckedCreateInput, "organizerId" | "status">;
type EventChanges = Omit<Prisma.EventUpdateManyMutationInput, "status">;

/** Saving thousands of seats takes longer than Prisma's default limits allow. */
const TRANSACTION_LIMITS = { maxWait: 10_000, timeout: 20_000 };

async function saveLayout(
  tx: Prisma.TransactionClient,
  eventId: string,
  layout: EventLayout,
): Promise<void> {
  const { tiers, seats } = buildLayout(eventId, layout);
  await tx.priceTier.createMany({ data: tiers });
  await tx.seat.createMany({ data: seats });
}

/** Every word makes the search slower, so the rest of a very long search is ignored. */
const MAX_SEARCH_WORDS = 8;
/** Normal searches take a few milliseconds, even with a million events. */
const SEARCH_LIMIT_MS = 1000;

/** Every word has to appear somewhere: "comedy mumbai" can match a title and a city. */
function matchesSearch(search: string): Prisma.EventWhereInput[] {
  const words = search.split(/\s+/).filter(Boolean).slice(0, MAX_SEARCH_WORDS);

  return words.map((word) => {
    // % and _ mean "anything" to the database, so mark them as ordinary characters
    const contains = word.replace(/[\\%_]/g, "\\$&");
    const match = { contains, mode: "insensitive" } as const;
    return { OR: [{ title: match }, { venue: match }, { city: match }] };
  });
}

export class EventsRepository {
  // ─── Published events ──────────────────────────────────────────────────────

  /**
   * One page of upcoming events, soonest first, plus one extra row if there are more. Throws a
   * QueryTooSlowError for a search that takes too long.
   */
  async findUpcoming(query: ListEventsQuery): Promise<EventSummaryRecord[]> {
    const { q = "", category, before, cursor, limit } = query;

    const findEvents = (db: Prisma.TransactionClient) =>
      db.event.findMany({
        where: {
          status: "PUBLISHED",
          isDemo: false,
          // Starting at the cursor's date lets the index skip every earlier event. Prisma's own
          // "cursor" option reads them all first.
          startsAt: { gt: new Date(), gte: cursor?.startsAt, lt: before },
          category,
          AND: matchesSearch(q),
          // Events that start together with the last one were partly shown already
          ...(cursor && { OR: [{ startsAt: { gt: cursor.startsAt } }, { id: { gt: cursor.id } }] }),
        },
        orderBy: [{ startsAt: "asc" }, { id: "asc" }],
        take: limit + 1,
        select: EVENT_SUMMARY,
      });

    // Without a search the index always finds a page at once. A search with few matches can end
    // up checking every event, for example one for two different cities.
    return q || category ? withQueryTimeLimit(SEARCH_LIMIT_MS, findEvents) : findEvents(prisma);
  }

  async findPublishedById(id: string): Promise<EventDetailRecord | null> {
    return prisma.event.findFirst({
      where: { id, status: "PUBLISHED", isDemo: false },
      select: EVENT_DETAIL,
    });
  }

  /** Only what a booking or the waiting room has to check. */
  async findSaleDetails(id: string) {
    return prisma.event.findFirst({
      where: { id, status: "PUBLISHED" },
      select: {
        startsAt: true,
        salesOpenAt: true,
        ticketLimit: true,
        waitingRoom: true,
        salesPaused: true,
        isDemo: true,
      },
    });
  }

  // ─── An organizer's own events ─────────────────────────────────────────────
  // Every query includes the organizer, so nobody can reach another organizer's events.

  async findByOrganizer(organizerId: string): Promise<EventSummaryRecord[]> {
    return prisma.event.findMany({
      where: { organizerId },
      orderBy: { createdAt: "desc" },
      select: EVENT_SUMMARY,
    });
  }

  async findOwned(id: string, organizerId: string): Promise<EventDetailRecord | null> {
    return prisma.event.findFirst({ where: { id, organizerId }, select: EVENT_DETAIL });
  }

  /** Most expensive tier first. A seat has at most one active booking, so nothing counts twice. */
  async findSalesByTier(eventId: string): Promise<TierSales[]> {
    const tiers = await prisma.$queryRaw<(Omit<TierSales, "revenue"> & { revenue: bigint })[]>`
      SELECT t.id AS "tierId", t.name, t.price, t.currency,
        COUNT(s.id)::int AS "seatCount",
        COUNT(s.id) FILTER (WHERE s.status = 'SOLD')::int AS "soldCount",
        COUNT(s.id) FILTER (
          WHERE s.status = 'HELD' AND s."holdExpiresAt" > clock_timestamp()
        )::int AS "heldCount",
        COALESCE(SUM(bs.price) FILTER (WHERE b.status = 'CONFIRMED'), 0) AS revenue
      FROM price_tiers t
      JOIN seats s ON s."tierId" = t.id
      LEFT JOIN booking_seats bs ON bs."seatId" = s.id AND bs.active
      LEFT JOIN bookings b ON b.id = bs."bookingId"
      WHERE t."eventId" = ${eventId}
      GROUP BY t.id
      ORDER BY t.price DESC, t.name
    `;
    // PostgreSQL adds up into a 64-bit number, which JSON cannot hold. These sums are far
    // below the size where a normal number stops being exact.
    return tiers.map((tier) => ({ ...tier, revenue: Number(tier.revenue) }));
  }

  /**
   * Saves the event with all its seats, or nothing at all. Returns null if the organizer already
   * has as many open events as they can: drafts, and events that have not started yet.
   */
  async create(
    organizerId: string,
    fields: EventFields,
    layout: EventLayout,
    maxOpenEvents: number,
  ): Promise<EventDetailRecord | null> {
    return prisma.$transaction(async (tx) => {
      // Requests that arrive together wait here for each other, so they cannot all pass the check
      await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${organizerId} FOR NO KEY UPDATE`;
      const openEvents = await tx.event.count({
        where: { organizerId, OR: [{ status: "DRAFT" }, { startsAt: { gt: new Date() } }] },
      });
      if (openEvents >= maxOpenEvents) return null;

      const { id } = await tx.event.create({ data: { ...fields, organizerId } });
      await saveLayout(tx, id, layout);
      return tx.event.findUniqueOrThrow({ where: { id }, select: EVENT_DETAIL });
    }, TRANSACTION_LIMITS);
  }

  /**
   * Changes a draft. Returns null if it is no longer a draft. The first update locks the
   * event, so it cannot be published while its seats are being replaced.
   */
  async updateDraft(
    id: string,
    organizerId: string,
    changes: EventChanges,
    layout?: EventLayout,
  ): Promise<EventDetailRecord | null> {
    return prisma.$transaction(async (tx) => {
      const updated = await tx.event.updateMany({
        where: { id, organizerId, status: "DRAFT" },
        data: { ...changes, updatedAt: new Date() },
      });
      if (updated.count !== 1) return null;

      if (layout) {
        // Deleting a price tier also deletes its seats
        await tx.priceTier.deleteMany({ where: { eventId: id } });
        await saveLayout(tx, id, layout);
      }
      return tx.event.findUniqueOrThrow({ where: { id }, select: EVENT_DETAIL });
    }, TRANSACTION_LIMITS);
  }

  /** Also deletes its price tiers and seats. Returns false if it is no longer a draft. */
  async deleteDraft(id: string, organizerId: string): Promise<boolean> {
    const { count } = await prisma.event.deleteMany({
      where: { id, organizerId, status: "DRAFT" },
    });
    return count === 1;
  }

  /**
   * Returns false if the event is published and its sales are open. Checked in the same step as
   * the change, so sales cannot open in between.
   */
  async setWaitingRoom(id: string, organizerId: string, waitingRoom: boolean): Promise<boolean> {
    const { count } = await prisma.event.updateMany({
      where: {
        id,
        organizerId,
        OR: [{ status: "DRAFT" }, { salesOpenAt: { gt: new Date() } }],
      },
      data: { waitingRoom },
    });
    return count === 1;
  }

  /** Returns false if the event is still a draft. */
  async setSalesPaused(id: string, organizerId: string, salesPaused: boolean): Promise<boolean> {
    const { count } = await prisma.event.updateMany({
      where: { id, organizerId, status: "PUBLISHED" },
      data: { salesPaused },
    });
    return count === 1;
  }

  /** Null removes the poster. */
  async setPoster(id: string, posterPath: string | null): Promise<void> {
    await prisma.event.update({ where: { id }, data: { posterPath } });
  }

  /** Has no effect if the event is already published. */
  async publish(id: string, organizerId: string): Promise<void> {
    await prisma.event.updateMany({
      where: { id, organizerId, status: "DRAFT" },
      data: { status: "PUBLISHED" },
    });
  }
}

export const eventsRepository = new EventsRepository();
