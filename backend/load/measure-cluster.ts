import { setTimeout as sleep } from "node:timers/promises";
import {
  prepareCrash,
  readCpuSeconds,
  removeCluster,
  startServices,
  useServers,
} from "./cluster.js";
import { checkInvariants, prepareBuyers } from "./local-api.js";
import { runRush, type RushResult } from "./rush.js";

// Many buyers want one seat: with one API server, with three, and with three while one of them
// crashes. Nginx, PgBouncer, PostgreSQL and the servers all run in Docker on this computer.
//
//   npm run load:cluster             1,000 buyers
//   npm run load:cluster -- 200      200 buyers

const buyerCount = Number(process.argv[2] ?? 1000);
const baseUrl = process.env.BASE_URL;
if (!baseUrl) throw new Error("Start this through its npm script, so it uses the right settings");

const CRASHING_SERVER = "api-2";
/** Long enough for every request to have arrived, and short enough for most to be waiting. */
const CRASH_AFTER_MS = 400;
/** A buyer who gets an error asks again, up to this many times. */
const RETRIES = 5;

async function runRound(servers: string[]) {
  await prepareBuyers(buyerCount);

  const [apiBefore, databaseBefore] = await Promise.all([
    readCpuSeconds(servers),
    readCpuSeconds(["load-db"]),
  ]);
  const result = await runRush({ retries: RETRIES });
  const [apiAfter, databaseAfter] = await Promise.all([
    readCpuSeconds(servers),
    readCpuSeconds(["load-db"]),
  ]);

  return {
    servers: String(servers.length),
    ...result,
    apiCpuSeconds: Number((apiAfter - apiBefore).toFixed(1)),
    databaseCpuSeconds: Number((databaseAfter - databaseBefore).toFixed(1)),
    isDataCorrect: await checkInvariants(),
  };
}

async function runRoundWithCrash() {
  await prepareBuyers(buyerCount);
  const crash = await prepareCrash(CRASHING_SERVER);

  let crashed: Promise<number> | undefined;
  const result = await runRush({
    retries: RETRIES,
    onRush: (rushAt) => {
      crashed = sleep(Math.max(0, rushAt + CRASH_AFTER_MS - Date.now()))
        .then(crash)
        .then(() => Date.now() - rushAt);
      // Handled below. Without this, a failure would end the script before it cleans up.
      crashed.catch(() => undefined);
    },
  });
  if (!crashed) throw new Error("k6 did not say when the rush started");

  const crashedAfterMs = await crashed;
  console.log(`${CRASHING_SERVER} crashed ${crashedAfterMs} ms after the rush started`);
  return {
    servers: "3, one crashes",
    ...result,
    crashedAfterMs,
    isDataCorrect: await checkInvariants(),
  };
}

const rounds: (RushResult & { servers: string; isDataCorrect: boolean })[] = [];
let passed = false;
try {
  startServices();

  const allServers = ["api-1", "api-2", "api-3"];
  for (const servers of [allServers.slice(0, 1), allServers]) {
    await useServers(servers.length, baseUrl);
    console.log(`\nWarm-up with ${servers.length} running. It does not count.`);
    await runRound(servers);
    for (const round of [1, 2]) {
      console.log(`\nServers: ${servers.length}, round ${round} of 2`);
      rounds.push(await runRound(servers));
    }
  }

  console.log(`\nServers: 3, and ${CRASHING_SERVER} crashes during the rush`);
  const crashRound = await runRoundWithCrash();
  rounds.push(crashRound);

  console.table(rounds);
  if (crashRound.crashedAfterMs >= crashRound.slowestMs) {
    console.log("The crash came after the rush was over, so the last round proves nothing.");
  } else {
    passed = rounds.every(
      (round) => round.gotSeat === 1 && round.failed === 0 && round.isDataCorrect,
    );
  }
  console.log(passed ? "PASS" : "FAIL");
} catch (error) {
  console.error(error);
} finally {
  removeCluster();
}
process.exit(passed ? 0 : 1);
