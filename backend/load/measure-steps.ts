import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { verifyAccessToken } from "../src/lib/jwt.js";
import { prisma } from "../src/lib/prisma.js";
import { bookingsRepository } from "../src/modules/bookings/bookings.repository.js";
import { eventsRepository } from "../src/modules/events/events.repository.js";
import { userRepository } from "../src/modules/user/user.repository.js";
import { checkInvariants, prepareBuyers, withLocalApi } from "./local-api.js";
import { runRush } from "./rush.js";

// In a rush, almost everyone is told that the seat is taken. This finds out which step of that
// answer uses the most processor time in the API.
//
//   npm run load:steps               1,000 buyers
//   npm run load:steps -- 200        200 buyers

const buyerCount = Number(process.argv[2] ?? 1000);

/** As many as there are database connections, like in a rush. */
const AT_ONCE = 10;
/** The middle one counts, so one slow moment on the computer does not change the result. */
const ROUNDS = 3;

interface Step {
  name: string;
  run: () => unknown;
  /** Enough to take a good part of a second, because Windows counts in steps of 16 ms. */
  times: number;
  /** Buyers who ask at the same moment share one answer. */
  isShared?: boolean;
}

/** The processor time this process used since `before`, which includes the API. */
function cpuMsSince(before: NodeJS.CpuUsage): number {
  const { user, system } = process.cpuUsage(before);
  return (user + system) / 1000;
}

/** The processor time per buyer, from the moment that everyone asks for the seat. */
async function measureRush() {
  await prepareBuyers(buyerCount);

  let before: Promise<NodeJS.CpuUsage> | undefined;
  const result = await runRush({
    onRush: (rushAt) => {
      before = sleep(Math.max(0, rushAt - Date.now())).then(() => process.cpuUsage());
    },
  });
  if (!before) throw new Error("k6 did not say when the rush started");
  return { result, cpuMs: cpuMsSince(await before) / buyerCount };
}

async function measureStep({ run, times }: Step): Promise<number> {
  let started = 0;
  async function worker(): Promise<void> {
    while (started < times) {
      started += 1;
      await run();
    }
  }

  const before = process.cpuUsage();
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return cpuMsSince(before) / times;
}

/** The seat is already gone after the rush, so these steps do what they do for a late buyer. */
async function describeSteps(): Promise<Step[]> {
  const file = await readFile(new URL("./.data/one-seat.json", import.meta.url), "utf8");
  const { eventId, seatId, tokens } = JSON.parse(file) as {
    eventId: string;
    seatId: number;
    tokens: string[];
  };
  const { userId: winnerId } = await prisma.booking.findFirstOrThrow({
    where: { eventId, status: "PENDING" },
    select: { userId: true },
  });
  const token = tokens.find((candidate) => verifyAccessToken(candidate).userId !== winnerId);
  if (!token) throw new Error("There is no buyer without the seat");
  const { userId } = verifyAccessToken(token);

  return [
    { name: "Check the sign in token", times: 10_000, run: () => verifyAccessToken(token) },
    { name: "Load the user", times: 1_000, run: () => userRepository.findById(userId) },
    {
      name: "Load the event",
      times: 1_000,
      isShared: true,
      run: () => eventsRepository.findSaleDetails(eventId),
    },
    {
      name: "Check the seat",
      times: 1_000,
      isShared: true,
      run: () => bookingsRepository.findSeatHolders(eventId, [seatId]),
    },
  ];
}

async function measureSteps(steps: Step[]): Promise<Map<Step, number>> {
  const results = new Map<Step, number[]>(steps.map((step) => [step, []]));
  // The first round is a warm-up
  for (let round = 0; round <= ROUNDS; round += 1) {
    for (const step of steps) {
      const cpuMs = await measureStep(step);
      if (round > 0) results.get(step)?.push(cpuMs);
    }
  }
  return new Map(
    [...results].map(([step, times]) => [
      step,
      times.sort((a, b) => a - b)[Math.floor(ROUNDS / 2)],
    ]),
  );
}

await withLocalApi(async () => {
  console.log("\nWarm-up rush. It does not count, because a server that just started is slower.");
  await measureRush();
  console.log("\nThe rush that counts");
  const { result, cpuMs: total } = await measureRush();

  console.log("\nEach step on its own");
  const steps = await describeSteps();
  const measured = await measureSteps(steps);

  const toRow = (step: string, cpuMs: number, share: string) => ({
    step,
    "processor ms": Number(cpuMs.toFixed(2)),
    share,
  });
  const shareOfTotal = (cpuMs: number) => `${Math.round((cpuMs / total) * 100)}%`;

  // Each buyer pays for the other steps, so what remains is the rest of the request
  let rest = total;
  const rows = steps.map((step) => {
    const cpuMs = measured.get(step) ?? 0;
    if (step.isShared) return toRow(step.name, cpuMs, "shared by many buyers");
    rest -= cpuMs;
    return toRow(step.name, cpuMs, shareOfTotal(cpuMs));
  });

  console.log("\nProcessor time in the API to answer one buyer");
  console.table([
    ...rows,
    toRow("Everything else (HTTP, JSON, logs, shared steps)", rest, shareOfTotal(rest)),
    toRow("Whole request, measured in the rush", total, "100%"),
  ]);

  const isDataCorrect = await checkInvariants();
  return result.gotSeat === 1 && result.failed === 0 && isDataCorrect;
});
