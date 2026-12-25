import { mkdir, readFile, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { cacheRequests } from "../src/lib/metrics.js";
import { prisma } from "../src/lib/prisma.js";
import { killRedis, runAlongside, startRedis, withLocalApi } from "./local-api.js";
import { addSeats, CITIES, createManyEvents, RARE_WORD } from "./many-events.js";

// Finds out how many requests per second the API can answer while people browse and search,
// first without Redis and then with it. At the end Redis is killed while people are browsing.
//
//   npm run load:browse                 100,000 events
//   npm run load:browse -- 1000000      1,000,000 events, which take minutes to create

/** How many visitors ask at the same time. Each level runs on its own. */
const LEVELS = [1, 50, 200];
const LEVEL_SECONDS = 10;
const WARM_UP_SECONDS = 5;
/** Most visitors want the same few events, so only these are opened. */
const POPULAR_EVENTS = 20;
const OUTPUT_FOLDER = new URL("./.data/", import.meta.url);

interface BrowseResult {
  requestsPerSecond: number;
  failed: number;
  listP95Ms: number;
  eventP95Ms: number;
  searchP95Ms: number;
}

function readEventCount(): number {
  const count = Number(process.argv[2] ?? 100_000);
  if (!Number.isInteger(count) || count < 10_000 || count > 1_000_000) {
    throw new Error("The number of events must be between 10000 and 1000000");
  }
  return count;
}

async function prepareVisitors(): Promise<void> {
  const events = await prisma.event.findMany({
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    take: POPULAR_EVENTS,
    select: { id: true },
  });
  const eventIds = events.map((event) => event.id);
  await addSeats(eventIds);

  const words = [...CITIES.map((city) => city.toLowerCase()), "jazz kochi", RARE_WORD];
  await mkdir(OUTPUT_FOLDER, { recursive: true });
  await writeFile(new URL("browse.json", OUTPUT_FOLDER), JSON.stringify({ eventIds, words }));
}

/** The share of answers that came from Redis since the last reset. */
async function readCacheShare(): Promise<string> {
  const { values } = await cacheRequests.get();
  const total = values.reduce((sum, { value }) => sum + value, 0);
  const hits = values.find(({ labels }) => labels.result === "hit")?.value ?? 0;
  return total === 0 ? "0%" : `${Math.round((hits / total) * 100)}%`;
}

async function runLevel(redis: string, visitors: number, seconds: number) {
  cacheRequests.reset();
  const cpuBefore = process.cpuUsage();
  const startedAt = performance.now();
  const exitCode = await runAlongside(
    `k6 run --quiet -e VISITORS=${visitors} -e DURATION=${seconds}s load/browse.js`,
  );
  if (exitCode !== 0) throw new Error("k6 could not run");

  // The API runs in this process, so its processor time is ours. 100% is one full core, which
  // is about all that one Node process can use.
  const { user, system } = process.cpuUsage(cpuBefore);
  const elapsedMs = performance.now() - startedAt;
  const apiCpu = `${Math.round(((user + system) / 1000 / elapsedMs) * 100)}%`;

  const file = await readFile(new URL("browse-result.json", OUTPUT_FOLDER), "utf8");
  const result = JSON.parse(file) as BrowseResult;
  return { redis, visitors, ...result, fromRedis: await readCacheShare(), apiCpu };
}

async function runLevels(redis: string) {
  console.log(`\nRedis ${redis}. The first run is a warm-up and does not count.`);
  await runLevel(redis, 10, WARM_UP_SECONDS);

  const results = [];
  for (const visitors of LEVELS) {
    console.log(`Visitors at the same time: ${visitors}`);
    results.push(await runLevel(redis, visitors, LEVEL_SECONDS));
  }
  return results;
}

async function runWhileRedisDies() {
  console.log("\nRedis is killed halfway through this run");
  const [result] = await Promise.all([
    runLevel("killed", 50, LEVEL_SECONDS),
    sleep((LEVEL_SECONDS / 2) * 1000).then(killRedis),
  ]);
  return result;
}

const eventCount = readEventCount();

await withLocalApi(async () => {
  console.log(`\nCreating ${eventCount.toLocaleString("en-IN")} events`);
  await createManyEvents(eventCount);
  await prepareVisitors();

  const results = await runLevels("off");
  await startRedis();
  results.push(...(await runLevels("on")));
  results.push(await runWhileRedisDies());

  console.table(results);
  return results.every((result) => result.failed === 0);
});
