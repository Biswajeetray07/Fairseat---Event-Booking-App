import { fork, type ChildProcess } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { prisma } from "../src/lib/prisma.js";
import { bookingsService } from "../src/modules/bookings/bookings.service.js";
import { eventsService } from "../src/modules/events/events.service.js";
import { seatsRepository } from "../src/modules/seats/seats.repository.js";
import { seatsService, type SeatMap } from "../src/modules/seats/seats.service.js";
import { withLocalApi } from "./local-api.js";
import type { Arrival, Opened, ViewerMessage, ViewerSettings } from "./seat-viewers.js";

// Everyone opens the live seat map of one event at the same moment and keeps it open, while
// seats are being booked. Finds out how long they wait for the map and for each change, first with
// one read of the seats for each person, and then with the shared reads of the real code.
//
//   npm run load:seat-maps                 up to 1,000 people, 1,000 seats
//   npm run load:seat-maps -- 100          up to 100 people, for a quick try
//   npm run load:seat-maps -- 1000 5000    5,000 seats, the most an event can have

const maxViewers = Number(process.argv[2] ?? 1000);
const seatCount = Number(process.argv[3] ?? 1000);
const baseUrl = process.env.BASE_URL ?? "";

const LEVELS = [Math.ceil(maxViewers / 2), maxViewers];
const SEATS_PER_ROW = 50;
/** How many seats are booked while everyone is watching, each by another buyer. */
const BOOKINGS = 20;
const BOOKING_EVERY_MS = 100;
/** After the last booking, for changes that are still on their way. */
const WAIT_FOR_CHANGES_MS = 2_000;
const DAY = 24 * 60 * 60 * 1000;

let seatReads = 0;
const findByEvent = seatsRepository.findByEvent.bind(seatsRepository);
seatsRepository.findByEvent = (eventId) => {
  seatReads += 1;
  return findByEvent(eventId);
};

type FindSeatMap = (eventId: string) => Promise<SeatMap>;

/** Private in the service, because the app should only use the shared version. */
const service = seatsService as unknown as { findSeatMap: FindSeatMap; loadSeatMap: FindSeatMap };
const READS = {
  "one each": service.loadSeatMap.bind(service),
  shared: service.findSeatMap,
};

async function createAccounts(): Promise<{ organizerId: string; buyerIds: string[] }> {
  const [organizer, ...buyers] = await prisma.user.createManyAndReturn({
    data: Array.from({ length: BOOKINGS + 1 }, (_, index) => ({
      email: `load-test-map-${index}@fairseat.local`,
      passwordHash: "cannot-sign-in",
      isEmailVerified: true,
      role: index === 0 ? ("ORGANIZER" as const) : ("BUYER" as const),
    })),
    select: { id: true },
  });
  return { organizerId: organizer.id, buyerIds: buyers.map((buyer) => buyer.id) };
}

async function createEvent(organizerId: string) {
  const { id } = await eventsService.create(organizerId, {
    title: "Everyone Is Watching",
    category: "CONCERT",
    venue: "Load Test Hall",
    city: "Nowhere",
    startsAt: new Date(Date.now() + 30 * DAY),
    salesOpenAt: new Date(Date.now() - DAY),
    layout: {
      priceTiers: [{ name: "Only", price: 100_000 }],
      sections: [
        {
          name: "Main",
          tier: "Only",
          rows: Math.ceil(seatCount / SEATS_PER_ROW),
          seatsPerRow: SEATS_PER_ROW,
        },
      ],
    },
  });
  await eventsService.publish(id, organizerId);
  const seats = await prisma.seat.findMany({
    where: { eventId: id },
    orderBy: { id: "asc" },
    take: BOOKINGS,
    select: { id: true },
  });
  return { eventId: id, seatIds: seats.map((seat) => seat.id) };
}

function startViewers(settings: ViewerSettings): ChildProcess {
  const file = fileURLToPath(new URL("./seat-viewers.ts", import.meta.url));
  return fork(file, [JSON.stringify(settings)]);
}

function nextMessage(viewers: ChildProcess): Promise<ViewerMessage> {
  return new Promise((resolve, reject) => {
    viewers.once("message", (message) => resolve(message as ViewerMessage));
    viewers.once("exit", () => reject(new Error("The viewers stopped too early")));
  });
}

async function waitUntilOpened(viewers: ChildProcess): Promise<Opened> {
  const message = await nextMessage(viewers);
  if (message.type !== "opened") throw new Error("The viewers sent an unexpected message");
  return message.result;
}

async function readArrivals(viewers: ChildProcess): Promise<Arrival[]> {
  const answer = nextMessage(viewers);
  viewers.send("finish");
  const message = await answer;
  if (message.type !== "finished") throw new Error("The viewers sent an unexpected message");
  return message.arrivals;
}

/** Returns when each seat was booked. */
async function bookSeats(eventId: string, seatIds: number[], buyerIds: string[]) {
  const bookedAt = new Map<number, number>();
  for (const [index, seatId] of seatIds.entries()) {
    await bookingsService.holdSeats(buyerIds[index], eventId, [seatId]);
    bookedAt.set(seatId, Date.now());
    await sleep(BOOKING_EVERY_MS);
  }
  await sleep(WAIT_FOR_CHANGES_MS);
  return bookedAt;
}

/** The time within which this share of them was done. */
function percentile(times: number[], share: number): number {
  const sorted = [...times].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * share) - 1)] ?? NaN;
}

/** Notes the most memory this process uses, which includes the API. */
function watchMemory(): () => number {
  let peak = process.memoryUsage.rss();
  const timer = setInterval(() => (peak = Math.max(peak, process.memoryUsage.rss())), 20);
  return () => {
    clearInterval(timer);
    return Math.round(peak / 1024 / 1024);
  };
}

async function runLevel(viewerCount: number, organizerId: string, buyerIds: string[]) {
  const { eventId, seatIds } = await createEvent(organizerId);
  seatReads = 0;
  const cpuBefore = process.cpuUsage();
  const stopWatching = watchMemory();

  const viewers = startViewers({ baseUrl, eventId, viewers: viewerCount });
  const { failed, openMs, snapshotBytes } = await waitUntilOpened(viewers);
  const { user, system } = process.cpuUsage(cpuBefore);
  const peakMemoryMb = stopWatching();

  const bookedAt = await bookSeats(eventId, seatIds, buyerIds);
  const arrivals = await readArrivals(viewers);
  const delays = arrivals.map(([seatId, at]) => Math.max(0, at - (bookedAt.get(seatId) ?? at)));

  return {
    viewers: viewerCount,
    failed,
    "map: 95% within ms": percentile(openMs, 0.95),
    "map: slowest ms": percentile(openMs, 1),
    "full seat reads": seatReads,
    "API processor s": Number(((user + system) / 1_000_000).toFixed(1)),
    "API memory MB": peakMemoryMb,
    "map size KB": Math.round(snapshotBytes / 1024),
    "change: 95% within ms": percentile(delays, 0.95),
    "changes lost": (viewerCount - failed) * BOOKINGS - arrivals.length,
  };
}

await withLocalApi(async () => {
  const { organizerId, buyerIds } = await createAccounts();

  console.log("\nWarm-up. It does not count, because a server that just started is slower.");
  await runLevel(Math.ceil(maxViewers / 10), organizerId, buyerIds);

  const results = [];
  for (const [reads, findSeatMap] of Object.entries(READS)) {
    service.findSeatMap = findSeatMap;
    for (const viewers of LEVELS) {
      console.log(`People with the seat map open: ${viewers}, reads of the seats: ${reads}`);
      results.push({ reads, ...(await runLevel(viewers, organizerId, buyerIds)) });
    }
  }

  console.table(results);
  // The old way is only here to compare, and may fail
  return results.every(
    (result) => result.reads !== "shared" || (result.failed === 0 && result["changes lost"] === 0),
  );
});
