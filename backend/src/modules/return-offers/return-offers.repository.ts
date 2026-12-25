import {
  Prisma,
  type ReturnOfferStatus,
  type TicketReturnStatus,
} from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import { CLOSES_BEFORE_EVENT_MS } from "../ticket-returns/ticket-returns.schedule.js";
import { FAIR_NOTICE_MS, OFFER_LIFETIME_MS, RETURN_BATCH_SIZE } from "./return-offers.constants.js";

type Tx = Prisma.TransactionClient;

/** An offer that cannot change until the transaction ends. */
export interface LockedOffer {
  id: string;
  status: ReturnOfferStatus;
  expiresAt: Date;
  bookingId: string | null;
  entryId: number;
  returnId: string;
  returnStatus: TicketReturnStatus;
  ticketId: string;
  /** When the event starts. */
  startsAt: Date;
}

export interface FreeReturn {
  returnId: string;
  ticketId: string;
  eventId: string;
}

const SEAT = {
  price: true,
  seat: {
    select: {
      section: true,
      rowLabel: true,
      number: true,
      tier: { select: { name: true, currency: true } },
    },
  },
} satisfies Prisma.BookingSeatSelect;

const OPEN_OFFER = {
  id: true,
  expiresAt: true,
  bookingId: true,
  ticketReturn: { select: { ticket: { select: { bookingSeat: { select: SEAT } } } } },
} satisfies Prisma.ReturnOfferSelect;

/** The offer of one person. Its time may have run out, although it is not closed yet. */
export type OpenOfferRecord = Prisma.ReturnOfferGetPayload<{ select: typeof OPEN_OFFER }>;

// ─── Parts of the queries below ───

const OFFER_SECONDS = OFFER_LIFETIME_MS / 1000;
/** Every offer has to end before returns close, so that nobody gets less time than others. */
const LAST_OFFER_SECONDS = CLOSES_BEFORE_EVENT_MS / 1000 + OFFER_SECONDS;

const RETURNS = Prisma.sql`
  ticket_returns r
  JOIN tickets t ON t.id = r."ticketId"
  JOIN booking_seats bs ON bs.id = t."bookingSeatId"
  JOIN bookings b ON b.id = bs."bookingId"
  JOIN events ev ON ev.id = b."eventId"
`;

/** The return is on offer, and nobody is deciding about it at the moment. */
const IS_FREE = Prisma.sql`
  r.status = 'LISTED' AND r."withdrawnAt" IS NULL AND NOT ev."salesPaused"
  AND ev."startsAt" >= clock_timestamp() + ${LAST_OFFER_SECONDS}::int * interval '1 second'
  AND NOT EXISTS (
    SELECT 1 FROM return_offers o WHERE o."returnId" = r.id AND o.status = 'OFFERED'
  )
`;

/**
 * This person could buy the ticket. It leaves out the seller, people who are deciding about
 * another ticket or said no to this one, and people who have as many tickets as allowed.
 */
const CAN_GET_IT = Prisma.sql`
  w."eventId" = b."eventId"
  AND w.status = 'WAITING'
  AND w."userId" <> r."sellerId"
  AND NOT EXISTS (
    SELECT 1 FROM return_offers o WHERE o."entryId" = w.id AND o.status = 'OFFERED'
  )
  AND NOT EXISTS (
    SELECT 1 FROM return_offers o
    WHERE o."entryId" = w.id AND o."returnId" = r.id
      AND o.status = 'DECLINED' AND o."createdAt" >= w."joinedAt"
  )
  AND ev."ticketLimit" > (
    SELECT COUNT(*)
    FROM booking_seats own
    JOIN bookings ob ON ob.id = own."bookingId"
    WHERE own.active AND ob.status = 'CONFIRMED'
      AND ob."userId" = w."userId" AND ob."eventId" = w."eventId"
  )
`;

const lockKey = (eventId: string) => `return-offers:${eventId}`;

export class ReturnOffersRepository {
  // ─── Locks ─────────────────────────────────────────────────────────────────
  // Held until the transaction ends. Take the event's lock before the lock of a ticket.

  /** False if another server is handing out tickets for this event right now. */
  async tryLockEvent(tx: Tx, eventId: string): Promise<boolean> {
    const [{ locked }] = await tx.$queryRaw<{ locked: boolean }[]>`
      SELECT pg_try_advisory_xact_lock(hashtextextended(${lockKey(eventId)}, 0)) AS "locked"
    `;
    return locked;
  }

  /** Waits until nobody is handing out tickets for this event. */
  async lockEvent(tx: Tx, eventId: string): Promise<void> {
    await tx.$executeRaw`
      SELECT pg_advisory_xact_lock(hashtextextended(${lockKey(eventId)}, 0))
    `;
  }

  // ─── Handing out tickets ───────────────────────────────────────────────────

  /**
   * Ends the offers that ran out. Whoever let one run out loses their place, because the next
   * ticket would most likely wait 10 minutes for them again. They keep it if they did not react
   * and our email was late or never went out. One statement does all of it, so a crash cannot
   * leave it half done.
   */
  async closeExpired(): Promise<void> {
    await prisma.$executeRaw`
      WITH due AS MATERIALIZED (
        SELECT id FROM return_offers
        WHERE status = 'OFFERED' AND "expiresAt" <= clock_timestamp()
        ORDER BY id
        FOR UPDATE
      ), ended AS (
        UPDATE return_offers o
        SET status = 'EXPIRED', "closedAt" = clock_timestamp()
        FROM due
        WHERE o.id = due.id
        RETURNING o.id, o."entryId", o."bookingId", o."expiresAt"
      ), unpaid AS (
        UPDATE bookings b
        SET status = 'EXPIRED', "updatedAt" = clock_timestamp()
        FROM ended
        WHERE b.id = ended."bookingId" AND b.status = 'PENDING'
      )
      UPDATE waitlist_entries w
      SET status = 'MISSED'
      FROM ended
      WHERE w.id = ended."entryId" AND w.status = 'WAITING'
        AND (
          ended."bookingId" IS NOT NULL
          OR EXISTS (
            SELECT 1 FROM outbox_emails e
            WHERE e.kind = 'TICKET_OFFER' AND e."subjectId" = ended.id AND e.status = 'SENT'
              AND e."closedAt" <= ended."expiresAt"
                - ${FAIR_NOTICE_MS / 1000}::int * interval '1 second'
          )
        )
    `;
  }

  /** Ends the returns whose seller wants the ticket back, once nobody can buy it any more. */
  async closeWithdrawn(): Promise<void> {
    await prisma.$executeRaw`
      UPDATE ticket_returns r
      SET status = 'CANCELLED', "closedAt" = clock_timestamp()
      WHERE r.status = 'LISTED' AND r."withdrawnAt" IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM return_offers o WHERE o."returnId" = r.id AND o.status = 'OFFERED'
        )
    `;
  }

  /** Returned tickets that someone could get, the longest waiting ticket first. */
  async findFree(): Promise<FreeReturn[]> {
    return prisma.$queryRaw<FreeReturn[]>`
      SELECT r.id AS "returnId", r."ticketId", b."eventId"
      FROM ${RETURNS}
      WHERE ${IS_FREE}
        AND EXISTS (SELECT 1 FROM waitlist_entries w WHERE ${CAN_GET_IT})
      ORDER BY r."createdAt", r.id
      LIMIT ${RETURN_BATCH_SIZE}::int
    `;
  }

  /**
   * Offers the ticket to whoever has waited longest. Someone who missed it because our email did
   * not reach them comes after the others, or one person could block it for as long as no email
   * goes out. Checks everything again, because it may have changed since findFree. The caller must
   * hold the locks on the event and on the ticket. Returns the offer's ID, or null if there is
   * nothing to offer or nobody to offer it to.
   */
  async offerToNext(tx: Tx, returnId: string): Promise<string | null> {
    const offers = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO return_offers (id, "returnId", "entryId", "createdAt", "expiresAt")
      SELECT gen_random_uuid()::text, r.id, w.id, clock_timestamp(),
             clock_timestamp() + ${OFFER_SECONDS}::int * interval '1 second'
      FROM ${RETURNS}
      JOIN waitlist_entries w ON ${CAN_GET_IT}
      WHERE r.id = ${returnId} AND ${IS_FREE}
      ORDER BY (
          SELECT COUNT(*) FROM return_offers o
          WHERE o."entryId" = w.id AND o."returnId" = r.id
            AND o.status = 'EXPIRED' AND o."createdAt" >= w."joinedAt"
        ), w."joinedAt", w.id
      LIMIT 1
      RETURNING id
    `;
    return offers[0]?.id ?? null;
  }

  // ─── One person's offer ────────────────────────────────────────────────────

  async findOpen(eventId: string, userId: string): Promise<OpenOfferRecord | null> {
    return prisma.returnOffer.findFirst({
      where: { status: "OFFERED", entry: { eventId, userId } },
      select: OPEN_OFFER,
    });
  }

  /** Null if there is no such offer, or if it was made to someone else. */
  async findOwn(id: string, userId: string) {
    return prisma.returnOffer.findFirst({
      where: { id, entry: { userId } },
      select: {
        status: true,
        entry: { select: { event: { select: { id: true, ticketLimit: true } } } },
        ticketReturn: {
          select: {
            ticket: { select: { bookingSeat: { select: { seatId: true, price: true } } } },
          },
        },
      },
    });
  }

  /** Waits until nobody else is changing this offer, then returns it as it is now. */
  async lock(tx: Tx, id: string): Promise<LockedOffer> {
    const [offer] = await tx.$queryRaw<LockedOffer[]>`
      SELECT o.id, o.status, o."expiresAt", o."bookingId", o."entryId", o."returnId",
             r.status AS "returnStatus", r."ticketId", ev."startsAt"
      FROM return_offers o
      JOIN ticket_returns r ON r.id = o."returnId"
      JOIN waitlist_entries w ON w.id = o."entryId"
      JOIN events ev ON ev.id = w."eventId"
      WHERE o.id = ${id}
      FOR UPDATE OF o
    `;
    return offer;
  }

  async setBooking(tx: Tx, id: string, bookingId: string): Promise<void> {
    await tx.returnOffer.update({ where: { id }, data: { bookingId } });
  }

  /** Ends everything around the sale. They have their ticket, so they leave the waitlist. */
  async markBought(tx: Tx, { id, returnId, entryId }: LockedOffer, now: Date): Promise<void> {
    await tx.returnOffer.update({ where: { id }, data: { status: "BOUGHT", closedAt: now } });
    await tx.ticketReturn.update({
      where: { id: returnId },
      data: { status: "SOLD", closedAt: now },
    });
    await tx.waitlistEntry.update({ where: { id: entryId }, data: { status: "LEFT" } });
  }

  /** Null if the offer was over already. Otherwise it says which booking has to end with it. */
  async decline(tx: Tx, id: string): Promise<{ bookingId: string | null } | null> {
    const [declined] = await tx.$queryRaw<{ bookingId: string | null }[]>`
      UPDATE return_offers
      SET status = 'DECLINED', "closedAt" = clock_timestamp()
      WHERE id = ${id} AND status = 'OFFERED' AND "expiresAt" > clock_timestamp()
      RETURNING "bookingId"
    `;
    return declined ?? null;
  }

  /** For someone who leaves the waitlist. The caller must hold the lock on the event. */
  async declineOpen(
    tx: Tx,
    eventId: string,
    userId: string,
  ): Promise<{ bookingId: string | null } | null> {
    const [declined] = await tx.$queryRaw<{ bookingId: string | null }[]>`
      UPDATE return_offers o
      SET status = 'DECLINED', "closedAt" = clock_timestamp()
      FROM waitlist_entries w
      WHERE w.id = o."entryId" AND w."eventId" = ${eventId} AND w."userId" = ${userId}
        AND o.status = 'OFFERED'
      RETURNING o."bookingId"
    `;
    return declined ?? null;
  }

  /** Whether someone is deciding about this ticket. The caller must hold the lock on it. */
  async hasOpen(tx: Tx, ticketId: string, now: Date): Promise<boolean> {
    const count = await tx.returnOffer.count({
      where: {
        status: "OFFERED",
        expiresAt: { gt: now },
        ticketReturn: { ticketId, status: "LISTED" },
      },
    });
    return count > 0;
  }

  /** Everything the email about an offer says. */
  async findForEmail(id: string) {
    return prisma.returnOffer.findUnique({
      where: { id },
      select: {
        ...OPEN_OFFER,
        status: true,
        entry: {
          select: {
            user: { select: { email: true, name: true } },
            event: { select: { id: true, title: true } },
          },
        },
      },
    });
  }
}

export const returnOffersRepository = new ReturnOffersRepository();
