import { prisma } from "../src/lib/prisma.js";

// Fills the temporary database with made-up events. PostgreSQL creates them itself, because
// sending a million rows from here would take far longer. The titles, places and gaps between
// the dates are the same every time, so two runs can be compared.

const BATCH_SIZE = 100_000;

/** Appears in the title of exactly RARE_EVENTS events. */
export const RARE_WORD = "quillfeather";
export const RARE_EVENTS = 5;

const MOODS = ["Midnight", "Golden", "Electric", "Velvet", "Monsoon", "Silver", "Crimson", "Royal"];
const NAMES = ["Echo", "River", "Lantern", "Tiger", "Harbour", "Comet", "Banyan", "Falcon"];
const KINDS = [
  "Jazz Night",
  "Comedy Hour",
  "Cup Final",
  "Music Festival",
  "Acoustic Session",
  "Dance Party",
  "Orchestra",
  "Derby",
  "Open Mic",
  "Live",
];
const VENUES = [
  "Grand Arena",
  "City Stadium",
  "Blue Hall",
  "Lakeside Grounds",
  "Old Town Theatre",
  "Convention Centre",
  "Riverside Park",
  "Central Auditorium",
];
export const CITIES = [
  "Mumbai",
  "Delhi",
  "Bengaluru",
  "Hyderabad",
  "Chennai",
  "Kolkata",
  "Pune",
  "Ahmedabad",
  "Jaipur",
  "Lucknow",
  "Kochi",
  "Indore",
  "Bhopal",
  "Nagpur",
  "Surat",
  "Goa",
  "Chandigarh",
  "Guwahati",
  "Mysuru",
  "Vadodara",
];
const CATEGORIES = ["CONCERT", "COMEDY", "SPORTS", "FEST"];

/** About as long as a short real description, so the table is not unrealistically small. */
const DESCRIPTION =
  "An evening to remember with friends and family. Doors open one hour before the start. " +
  "Please bring a valid ID and your ticket. Food and drinks are available inside the venue.";

/** These turn a row's number into a value that looks random but never changes. */
async function createHelpers(): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE FUNCTION scatter(n int, salt int, below int) RETURNS int LANGUAGE sql IMMUTABLE AS
    $$ SELECT (abs(hashint8(n::bigint * 100 + salt)::bigint) % below)::int $$
  `);
  await prisma.$executeRawUnsafe(`
    CREATE FUNCTION pick(words text[], n int, salt int) RETURNS text LANGUAGE sql IMMUTABLE AS
    $$ SELECT words[1 + scatter(n, salt, cardinality(words))] $$
  `);
}

/** Gives each of these events 1,000 seats, because an event page counts them. */
export async function addSeats(eventIds: string[]): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO seats ("eventId", "tierId", section, "rowLabel", number)
    SELECT t."eventId", t.id, 'Main', 'R' || seat_row, seat_number
    FROM price_tiers t, generate_series(1, 20) AS seat_row, generate_series(1, 50) AS seat_number
    WHERE t."eventId" = ANY(${eventIds}::text[])
  `;
  await prisma.$executeRawUnsafe("VACUUM ANALYZE seats");
}

/** Creates published events that start within the next year, each with one price tier. */
export async function createManyEvents(count: number): Promise<void> {
  const organizer = await prisma.user.create({
    data: {
      email: "load-test-organizer@fairseat.local",
      passwordHash: "cannot-sign-in",
      role: "ORGANIZER",
    },
  });
  await createHelpers();
  const rareEvery = Math.floor(count / RARE_EVENTS);

  for (let first = 1; first <= count; first += BATCH_SIZE) {
    const last = Math.min(first + BATCH_SIZE - 1, count);
    await prisma.$executeRaw`
      WITH new_events AS (
        INSERT INTO events (
          id, "organizerId", title, description, category, venue, city,
          "startsAt", "salesOpenAt", status, "updatedAt"
        )
        SELECT
          gen_random_uuid()::text,
          ${organizer.id},
          CASE WHEN n % ${rareEvery}::int = 0 THEN 'Quillfeather ' ELSE '' END
            || pick(${MOODS}::text[], n, 1) || ' '
            || pick(${NAMES}::text[], n, 2) || ' '
            || pick(${KINDS}::text[], n, 3),
          ${DESCRIPTION},
          pick(${CATEGORIES}::text[], n, 4)::"EventCategory",
          pick(${VENUES}::text[], n, 5),
          pick(${CITIES}::text[], n, 6),
          now() + interval '1 day' + scatter(n, 7, 31536000) * interval '1 second',
          now(),
          'PUBLISHED',
          now()
        FROM generate_series(${first}::int, ${last}::int) AS n
        RETURNING id
      )
      INSERT INTO price_tiers (id, "eventId", name, price)
      SELECT gen_random_uuid()::text, id, 'Standard', 150000 FROM new_events
    `;
    console.log(`${last.toLocaleString("en-IN")} events created`);
  }

  // PostgreSQL does this by itself in a normal database, but not right after a big insert.
  // Without it, it knows nothing about the new rows and chooses poor plans.
  await prisma.$executeRawUnsafe("VACUUM ANALYZE events");
  await prisma.$executeRawUnsafe("VACUUM ANALYZE price_tiers");
}
