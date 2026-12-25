import { prisma } from "../src/lib/prisma.js";

// Looks in the database for things that must never happen. Run it after every load test.
// It only reads, and it exits with an error if it finds a problem.

interface Invariant {
  rule: string;
  /** Returns one row for every violation. */
  findViolations: () => Promise<unknown[]>;
}

const invariants: Invariant[] = [
  {
    rule: "A seat has at most one active booking",
    findViolations: () => prisma.$queryRaw<unknown[]>`
      SELECT "seatId", COUNT(*)::int AS "activeBookings"
      FROM booking_seats
      WHERE active
      GROUP BY "seatId"
      HAVING COUNT(*) > 1
      ORDER BY "seatId"
    `,
  },
  {
    rule: "Every seat and its active booking point to each other",
    findViolations: () => prisma.$queryRaw<unknown[]>`
      SELECT s.id AS "seatId", s."currentBookingId", bs."bookingId" AS "activeBookingId"
      FROM seats s
      LEFT JOIN booking_seats bs ON bs."seatId" = s.id AND bs.active
      WHERE bs."bookingId" IS DISTINCT FROM s."currentBookingId"
      ORDER BY s.id
    `,
  },
  {
    rule: "Nobody has more tickets than the event allows",
    findViolations: () => prisma.$queryRaw<unknown[]>`
      SELECT b."userId", b."eventId", COUNT(*)::int AS "tickets", e."ticketLimit"
      FROM booking_seats bs
      JOIN bookings b ON b.id = bs."bookingId"
      JOIN events e ON e.id = b."eventId"
      WHERE bs.active
        AND (b.status = 'CONFIRMED' OR (b.status = 'PENDING' AND b."expiresAt" > now()))
      GROUP BY b."userId", b."eventId", e."ticketLimit"
      HAVING COUNT(*) > e."ticketLimit"
    `,
  },
  {
    rule: "A sold seat belongs to a confirmed booking",
    findViolations: () => prisma.$queryRaw<unknown[]>`
      SELECT s.id AS "seatId", b.id AS "bookingId", b.status
      FROM seats s
      JOIN bookings b ON b.id = s."currentBookingId"
      WHERE (s.status = 'SOLD') <> (b.status = 'CONFIRMED')
      ORDER BY s.id
    `,
  },
  {
    rule: "A confirmed booking is paid for and has one ticket per seat",
    findViolations: () => prisma.$queryRaw<unknown[]>`
      SELECT b.id AS "bookingId", p.status AS "payment",
             COUNT(bs.id)::int AS "seats", COUNT(t.id)::int AS "tickets"
      FROM bookings b
      JOIN booking_seats bs ON bs."bookingId" = b.id
      LEFT JOIN tickets t ON t."bookingSeatId" = bs.id
      LEFT JOIN payments p ON p."bookingId" = b.id
      WHERE b.status = 'CONFIRMED'
      GROUP BY b.id, p.status
      HAVING p.status IS DISTINCT FROM 'SUCCEEDED' OR COUNT(bs.id) <> COUNT(t.id)
    `,
  },
  {
    rule: "Every successful payment ended in tickets or a refund, never both",
    findViolations: () => prisma.$queryRaw<unknown[]>`
      SELECT p.id AS "paymentId", b.status AS "booking", r.status AS "refund"
      FROM payments p
      JOIN bookings b ON b.id = p."bookingId"
      LEFT JOIN refunds r ON r."paymentId" = p.id
      WHERE p.status = 'SUCCEEDED' AND (b.status = 'CONFIRMED') = (r.id IS NOT NULL)
    `,
  },
  {
    rule: "Every ticket's history ends with its owner and its valid QR code",
    findViolations: () => prisma.$queryRaw<unknown[]>`
      SELECT t.id AS "ticketId", t."ownerId", t."qrVersion",
             h."userId" AS "ownerInHistory", h."qrVersion" AS "versionInHistory"
      FROM tickets t
      LEFT JOIN LATERAL (
        SELECT "userId", "qrVersion" FROM ticket_history
        WHERE "ticketId" = t.id ORDER BY id DESC LIMIT 1
      ) h ON true
      WHERE h."userId" IS DISTINCT FROM t."ownerId"
         OR h."qrVersion" IS DISTINCT FROM t."qrVersion"
    `,
  },
  {
    rule: "A ticket on offer belongs to the person who bought it, and nobody can claim it",
    findViolations: () => prisma.$queryRaw<unknown[]>`
      SELECT r."ticketId", r."sellerId", t."ownerId", b."userId" AS "buyerId",
             l.id AS "linkId"
      FROM ticket_returns r
      JOIN tickets t ON t.id = r."ticketId"
      JOIN booking_seats bs ON bs.id = t."bookingSeatId"
      JOIN bookings b ON b.id = bs."bookingId"
      LEFT JOIN ticket_transfers l ON l."ticketId" = t.id
        AND l."claimedAt" IS NULL AND l."cancelledAt" IS NULL AND l."expiresAt" > now()
      WHERE r.status = 'LISTED'
        AND (t."ownerId" <> r."sellerId" OR b."userId" <> r."sellerId" OR l.id IS NOT NULL)
    `,
  },
  {
    rule: "A returned ticket is only offered to people who are waiting, and never to its seller",
    findViolations: () => prisma.$queryRaw<unknown[]>`
      SELECT o.id AS "offerId", r.status AS "returnStatus", w.status AS "waitlistStatus"
      FROM return_offers o
      JOIN ticket_returns r ON r.id = o."returnId"
      JOIN waitlist_entries w ON w.id = o."entryId"
      WHERE o.status = 'OFFERED' AND o."expiresAt" > now()
        AND (r.status <> 'LISTED' OR w.status <> 'WAITING' OR w."userId" = r."sellerId")
    `,
  },
];

try {
  for (const { rule, findViolations } of invariants) {
    const violations = await findViolations();
    if (violations.length === 0) {
      console.log(`OK      ${rule}`);
      continue;
    }

    process.exitCode = 1;
    console.log(`BROKEN  ${rule} (${violations.length} violations)`);
    console.table(violations.slice(0, 10));
  }
} finally {
  await prisma.$disconnect();
}
