import { readFile } from "node:fs/promises";
import { checkInvariants, prepareBuyers, runAlongside, withLocalApi } from "./local-api.js";
import { countUndoneBookings, useLockingMethod, type LockingMethod } from "./optimistic-hold.js";

// Compares two ways to stop double bookings, under the same load:
//
//   npm run load:compare             1,000 buyers
//   npm run load:compare -- 200      200 buyers

const buyerCount = Number(process.argv[2] ?? 1000);

/** They take turns, so anything that slows the computer down affects both. */
const ROUNDS: LockingMethod[] = [
  "row locks",
  "optimistic",
  "optimistic",
  "row locks",
  "row locks",
  "optimistic",
];

/** k6 ends with this code when a buyer count is wrong, and with others when it cannot run. */
const K6_TEST_FAILED = 99;

interface RushResult {
  gotSeat: number;
  refused: number;
  failed: number;
  p95Ms: number;
}

async function runRound(method: LockingMethod) {
  useLockingMethod(method);
  await prepareBuyers(buyerCount);

  const exitCode = await runAlongside("k6 run --quiet load/one-seat.js");
  if (exitCode !== 0 && exitCode !== K6_TEST_FAILED) throw new Error("k6 could not run");

  const file = new URL("./.data/one-seat-result.json", import.meta.url);
  const result = JSON.parse(await readFile(file, "utf8")) as RushResult;
  const isDataCorrect = await checkInvariants();
  return { method, ...result, undoneBookings: countUndoneBookings(), isDataCorrect };
}

await withLocalApi(async () => {
  console.log("\nWarm-up round. It does not count, because a server that just started is slower.");
  await runRound("row locks");

  const rounds = [];
  for (const [index, method] of ROUNDS.entries()) {
    console.log(`\nRound ${index + 1} of ${ROUNDS.length}: ${method}`);
    rounds.push(await runRound(method));
  }

  console.table(rounds);
  return rounds.every((round) => round.gotSeat === 1 && round.failed === 0 && round.isDataCorrect);
});
