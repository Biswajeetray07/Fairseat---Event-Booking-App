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
