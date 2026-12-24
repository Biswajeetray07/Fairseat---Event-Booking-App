import { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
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
  status: true,
  priceTiers: {
    select: { id: true, name: true, price: true, currency: true },
    orderBy: { price: "asc" },
  },
} satisfies Prisma.EventSelect;

const EVENT_DETAIL = {
  ...EVENT_SUMMARY,
  description: true,
  ticketLimit: true,
  _count: { select: { seats: true } },
} satisfies Prisma.EventSelect;

export type EventSummaryRecord = Prisma.EventGetPayload<{ select: typeof EVENT_SUMMARY }>;
export type EventDetailRecord = Prisma.EventGetPayload<{ select: typeof EVENT_DETAIL }>;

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

export class EventsRepository {
  // ─── Published events ──────────────────────────────────────────────────────

  /** One page of upcoming events, soonest first, plus one extra row if there are more. */
  async findUpcoming({ cursor, limit }: ListEventsQuery): Promise<EventSummaryRecord[]> {
    return prisma.event.findMany({
      where: { status: "PUBLISHED", startsAt: { gt: new Date() } },
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      take: limit + 1,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      select: EVENT_SUMMARY,
    });
  }

  async findPublishedById(id: string): Promise<EventDetailRecord | null> {
    return prisma.event.findFirst({ where: { id, status: "PUBLISHED" }, select: EVENT_DETAIL });
  }

  /** Only what a booking has to check. */
  async findSaleDetails(id: string) {
    return prisma.event.findFirst({
      where: { id, status: "PUBLISHED" },
      select: { startsAt: true, salesOpenAt: true, ticketLimit: true },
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

  /** Saves the event with all its seats, or nothing at all. */
  async create(
    organizerId: string,
    fields: EventFields,
    layout: EventLayout,
  ): Promise<EventDetailRecord> {
    return prisma.$transaction(async (tx) => {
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

  /** Has no effect if the event is already published. */
  async publish(id: string, organizerId: string): Promise<void> {
    await prisma.event.updateMany({
      where: { id, organizerId, status: "DRAFT" },
      data: { status: "PUBLISHED" },
    });
  }
}

export const eventsRepository = new EventsRepository();
