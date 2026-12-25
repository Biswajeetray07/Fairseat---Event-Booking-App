import { setTimeout as sleep } from "node:timers/promises";
import { signAccessToken } from "../src/lib/jwt.js";
import { prisma } from "../src/lib/prisma.js";
import {
  BOT_HOLDS,
  BOT_JOINS,
  KEEPERS,
  RESULT_PREFIX,
  type CrowdResult,
} from "./waiting-room-plan.js";
import { Trouble, WaitingVisitor } from "./waiting-visitor.js";

// Everyone in the waiting room. measure-waiting-room.ts starts this inside Docker, next to Nginx.
// From Windows, connections were cut once about 1,000 were open, before they reached Nginx.

const ARRIVAL_MS = 2_500;

const trouble = new Trouble();

/** A few at a time, as a bot would do it. */
async function inRounds<T>(count: number, send: () => Promise<T>): Promise<T[]> {
  const answers: T[] = [];
  while (answers.length < count) {
    const size = Math.min(25, count - answers.length);
    answers.push(...(await Promise.all(Array.from({ length: size }, send))));
  }
  return answers;
}

/**
 * Lets the sale open sooner, so the test does not have to wait for half an hour. This runs on
 * the same clock as the database. Returns the time when it opens.
 */
async function openSalesIn(ms: number, eventId: string): Promise<number> {
  await prisma.$executeRaw`
    UPDATE events SET "salesOpenAt" = clock_timestamp() + ${ms}::int * interval '1 millisecond'
    WHERE id = ${eventId}
  `;
  return Date.now() + ms;
}

/** From the first look at the seats to a hold. Someone else may be faster. */
async function holdAnySeat(visitor: WaitingVisitor, seatIds: number[]): Promise<string> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    await sleep(200 + Math.random() * 800);
    const seatId = seatIds[Math.floor(Math.random() * seatIds.length)];
    const { status, data, code } = await visitor.hold(seatId);
    if (status === 201) return data.id;
    if (code !== "SEAT_TAKEN") throw new Error(`Holding a seat failed: ${status} ${code}`);
  }
  throw new Error("No seat after 50 tries");
}

async function visitSale(eventId: string, baseUrl: string): Promise<CrowdResult> {
  const users = await prisma.user.findMany({
    where: { email: { startsWith: "load-test-buyer-" } },
    select: { id: true },
  });
  const seats = await prisma.seat.findMany({ where: { eventId }, select: { id: true } });
  const seatIds = seats.map((seat) => seat.id);
  const visitors = users.map(
    (user) =>
      new WaitingVisitor(
        `${baseUrl}/api/events/${eventId}`,
        `${baseUrl}/api/bookings`,
        signAccessToken({ userId: user.id }),
        trouble,
      ),
  );
  const [bot] = visitors;

  const arrive = (action: (visitor: WaitingVisitor) => Promise<void>) =>
    Promise.all(
      visitors.map((visitor) => sleep(Math.random() * ARRIVAL_MS).then(() => action(visitor))),
    );
  await arrive((visitor) => visitor.openEventPage());
  await sleep(500);

  console.log(`\n${visitors.length} people join at once, and a bot asks ${BOT_JOINS} times`);
  const joinMs: number[] = [];
  const joinedAt = performance.now();
  await Promise.all([
    ...visitors.slice(1).map(async (visitor) => {
      await visitor.join();
      joinMs.push(performance.now() - joinedAt);
    }),
    inRounds(BOT_JOINS, () => bot.join()),
  ]);
  const repeatedWhileJoining = trouble.requestsRepeated;
  await arrive((visitor) => visitor.watch());

  const salesOpenAt = await openSalesIn(2_000, eventId);
  trouble.lines.push(`${new Date(salesOpenAt).toISOString()} --- ticket sales open`);
  console.log("Everyone is watching. Ticket sales open in 2 seconds.");

  const placeKnownMs: number[] = [];
  const keepers = new Set([...visitors.keys()].sort(() => Math.random() - 0.5).slice(0, KEEPERS));
  let botHoldsRefused = 0;

  await sleep(Math.max(0, salesOpenAt - Date.now()));
  await Promise.all(
    visitors.map(async (visitor, index) => {
      if (visitor === bot) {
        // Any earlier, it would only hear that the sale is not open yet
        await sleep(200);
        const answers = await inRounds(BOT_HOLDS, () => bot.hold(seatIds[0]));
        botHoldsRefused = answers.filter((answer) => answer.code === "NOT_YOUR_TURN").length;
      }
      await visitor.waitForTurn(() => placeKnownMs.push(Date.now() - salesOpenAt));
      const status = await visitor.enter();
      if (status !== 200) throw new Error(`Coming in failed: ${status}`);

      const bookingId = await holdAnySeat(visitor, seatIds);
      if (keepers.has(index)) return;
      await sleep(200 + Math.random() * 800);
      await visitor.release(bookingId);
      await visitor.leave();
    }),
  );
  const finishedMs = Date.now() - salesOpenAt;
  for (const visitor of visitors) visitor.close();

  return {
    botUserId: users[0].id,
    botHoldsRefused,
    joinMs,
    repeatedWhileJoining,
    placeKnownMs,
    finishedMs,
    requestsRepeated: trouble.requestsRepeated,
    streamsReopened: trouble.streamsReopened,
    reasons: [...trouble.reasons],
    troubleLines: trouble.lines,
  };
}

const eventId = process.argv[2];
const baseUrl = process.env.BASE_URL;
if (!eventId || !baseUrl) throw new Error('Start this with "npm run load:waiting-room"');

try {
  const result = await visitSale(eventId, baseUrl);
  // Only stop once everything is written
  process.stdout.write(`${RESULT_PREFIX}${JSON.stringify(result)}\n`, () => process.exit(0));
} catch (error) {
  console.error(error);
  console.error("What went wrong before that:", trouble.reasons);
  process.exit(1);
}
