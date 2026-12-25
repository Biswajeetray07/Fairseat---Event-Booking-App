import { mkdir, writeFile } from "node:fs/promises";
import { env } from "../src/config/env.js";
import { signAccessToken } from "../src/lib/jwt.js";
import { prisma } from "../src/lib/prisma.js";
import { eventsService } from "../src/modules/events/events.service.js";
import { cache } from "../src/service/cache/cache.service.js";

// Gets the database ready for one-seat.js: an event with a single seat, and many buyers who
// are already signed in. Running it again starts over.
//
//   npm run load:prepare             100 buyers
//   npm run load:prepare -- 1000     1,000 buyers

const EMAIL_PREFIX = "load-test-";
const DAY = 24 * 60 * 60 * 1000;
const OUTPUT_FOLDER = new URL("./.data/", import.meta.url);

function readBuyerCount(): number {
  const count = Number(process.argv[2] ?? 100);
  if (!Number.isInteger(count) || count < 2 || count > 5000) {
    throw new Error("The number of buyers must be between 2 and 5000");
  }
  return count;
}

async function deleteOldData(): Promise<void> {
  const email = { startsWith: EMAIL_PREFIX };
  // Also deletes the seats and bookings of those events
  await prisma.event.deleteMany({ where: { organizer: { email } } });
  await prisma.user.deleteMany({ where: { email } });
}

async function createOneSeatEvent() {
  const organizer = await prisma.user.create({
    data: {
      email: `${EMAIL_PREFIX}organizer@fairseat.local`,
      passwordHash: "cannot-sign-in",
      role: "ORGANIZER",
    },
  });
  const event = await eventsService.create(organizer.id, {
    title: "One Seat Only",
    category: "CONCERT",
    venue: "Load Test Hall",
    city: "Nowhere",
    startsAt: new Date(Date.now() + 30 * DAY),
    salesOpenAt: new Date(Date.now() - DAY),
    layout: {
      priceTiers: [{ name: "Only", price: 100_000 }],
      sections: [{ name: "Only", tier: "Only", rows: 1, seatsPerRow: 1 }],
    },
  });
  await eventsService.publish(event.id, organizer.id);
  return prisma.seat.findFirstOrThrow({ where: { eventId: event.id } });
}

async function createBuyers(count: number): Promise<string[]> {
  const buyers = await prisma.user.createManyAndReturn({
    data: Array.from({ length: count }, (_, index) => ({
      email: `${EMAIL_PREFIX}buyer-${index}@fairseat.local`,
      passwordHash: "cannot-sign-in",
      isEmailVerified: true,
    })),
    select: { id: true },
  });
  return buyers.map((buyer) => signAccessToken({ userId: buyer.id }));
}

async function prepare(): Promise<void> {
  if (env.NODE_ENV === "production") throw new Error("Do not load test a production database");

  const buyerCount = readBuyerCount();
  await deleteOldData();
  const seat = await createOneSeatEvent();
  const tokens = await createBuyers(buyerCount);

  await mkdir(OUTPUT_FOLDER, { recursive: true });
  await writeFile(
    new URL("one-seat.json", OUTPUT_FOLDER),
    JSON.stringify({ eventId: seat.eventId, seatId: seat.id, tokens }),
  );
  console.log(
    `Ready: ${buyerCount} buyers and 1 seat. The sign-ins last ${env.JWT_ACCESS_EXPIRES_IN}.`,
  );
}

try {
  await prepare();
} finally {
  // An open connection would keep this script running
  cache.close();
  await prisma.$disconnect();
}
