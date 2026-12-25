import { env } from "../src/config/env.js";
import type { Role } from "../src/generated/prisma/client.js";
import { hashPassword } from "../src/lib/password.js";
import { prisma } from "../src/lib/prisma.js";
import { eventsService } from "../src/modules/events/events.service.js";
import type { CreateEventInput } from "../src/modules/events/events.validator.js";
import { cache } from "../src/service/cache/cache.service.js";

// Fills the development database with demo accounts and events. Running it again replaces
// the demo organizer's events, except for those that someone has bought tickets for.

/** Everyone can read this one on GitHub, so set DEMO_PASSWORD for a database that is online. */
const PUBLIC_PASSWORD = "Demo-Pass-123";
const PASSWORD = process.env.DEMO_PASSWORD ?? PUBLIC_PASSWORD;
const DAY = 24 * 60 * 60 * 1000;

function daysFromNow(days: number): Date {
  return new Date(Date.now() + days * DAY);
}

const events: CreateEventInput[] = [
  {
    title: "Mumbai Nights Live",
    description: "The big one: 5,000 seats, and everyone wants the front row.",
    category: "CONCERT",
    venue: "Harbour Arena",
    city: "Mumbai",
    startsAt: daysFromNow(45),
    salesOpenAt: daysFromNow(-1),
    layout: {
      priceTiers: [
        { name: "Platinum", price: 750_000 },
        { name: "Gold", price: 400_000 },
        { name: "Silver", price: 150_000 },
      ],
      sections: [
        { name: "Floor", tier: "Platinum", rows: 10, seatsPerRow: 50 },
        { name: "Lower Stand", tier: "Gold", rows: 30, seatsPerRow: 50 },
        { name: "Upper Stand", tier: "Silver", rows: 60, seatsPerRow: 50 },
      ],
    },
  },
  {
    title: "Stand-up Saturday",
    description: "Four comedians, one microphone and a very small room.",
    category: "COMEDY",
    venue: "The Brick Room",
    city: "Bengaluru",
    startsAt: daysFromNow(14),
    salesOpenAt: daysFromNow(-1),
    layout: {
      priceTiers: [{ name: "Standard", price: 79_900 }],
      sections: [{ name: "Main", tier: "Standard", rows: 8, seatsPerRow: 10 }],
    },
  },
  {
    title: "City Derby Final",
    description: "Ticket sales have not opened yet for this one.",
    category: "SPORTS",
    venue: "Lakeside Stadium",
    city: "Kolkata",
    startsAt: daysFromNow(60),
    salesOpenAt: daysFromNow(7),
    ticketLimit: 4,
    layout: {
      priceTiers: [
        { name: "Pavilion", price: 250_000 },
        { name: "General", price: 60_000 },
      ],
      sections: [
        { name: "Pavilion", tier: "Pavilion", rows: 10, seatsPerRow: 20 },
        { name: "North Stand", tier: "General", rows: 20, seatsPerRow: 30 },
        { name: "South Stand", tier: "General", rows: 20, seatsPerRow: 30 },
      ],
    },
  },
];

async function saveAccount(email: string, name: string, role: Role, passwordHash: string) {
  const details = { name, role, passwordHash, isEmailVerified: true, verifiedAt: new Date() };
  return prisma.user.upsert({
    where: { email },
    create: { email, ...details },
    update: details,
  });
}

async function seed(): Promise<void> {
  if (env.NODE_ENV === "production" && PASSWORD === PUBLIC_PASSWORD) {
    throw new Error("Set DEMO_PASSWORD to a private password before seeding in production");
  }

  const passwordHash = await hashPassword(PASSWORD);
  const organizer = await saveAccount(
    "organizer@fairseat.local",
    "Demo Organizer",
    "ORGANIZER",
    passwordHash,
  );
  const buyer = await saveAccount("buyer@fairseat.local", "Demo Buyer", "BUYER", passwordHash);

  await prisma.event.deleteMany({
    where: { organizerId: organizer.id, bookings: { none: { status: "CONFIRMED" } } },
  });
  const keptCount = await prisma.event.count({ where: { organizerId: organizer.id } });
  if (keptCount > 0) console.log(`Kept ${keptCount} older events that have paid bookings`);
  for (const input of events) {
    const { id } = await eventsService.create(organizer.id, input);
    const event = await eventsService.publish(id, organizer.id);
    console.log(`${event.title}: ${event.seatCount} seats`);
  }

  const shownPassword = PASSWORD === PUBLIC_PASSWORD ? PASSWORD : "the one in DEMO_PASSWORD";
  console.log(`\nSign in as ${organizer.email} or ${buyer.email}. Password: ${shownPassword}`);
}

try {
  await seed();
} finally {
  // An open connection would keep this script running
  cache.close();
  await prisma.$disconnect();
}
