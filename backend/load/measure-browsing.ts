import { mkdir, readFile, writeFile } from "node:fs/promises";
import { prisma } from "../src/lib/prisma.js";
import { runAlongside, withLocalApi } from "./local-api.js";
import { addSeats, CITIES, createManyEvents, RARE_WORD } from "./many-events.js";

// Finds out how many requests per second the API can answer while people browse and search:
//
//   npm run load:browse              1,000,000 events
//   npm run load:browse -- 10000     10,000 events, for a quick try

/** How many visitors ask at the same time. Each level runs on its own. */
const LEVELS = [1, 10, 50, 200];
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
  const count = Number(process.argv[2] ?? 1_000_000);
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

/** These would keep the database busy for seconds without a time limit. */
async function checkSlowSearches(): Promise<void> {
  for (const search of ["qx", "mumbai delhi"]) {
    const startedAt = performance.now();
    const res = await fetch(`${process.env.BASE_URL}/api/events?q=${encodeURIComponent(search)}`);
    await res.text();
    const outcome = res.status === 422 ? "stopped" : `answered with HTTP ${res.status}`;
    console.log(
      `Slow search "${search}": ${outcome} in ${Math.round(performance.now() - startedAt)} ms`,
    );
  }
}

async function runLevel(visitors: number, seconds: number) {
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
  return { visitors, ...(JSON.parse(file) as BrowseResult), apiCpu };
}

const eventCount = readEventCount();

await withLocalApi(async () => {
  console.log(`\nCreating ${eventCount.toLocaleString("en-IN")} events`);
  await createManyEvents(eventCount);
  await prepareVisitors();
  await checkSlowSearches();

  console.log("\nWarm-up. It does not count, because a server that just started is slower.");
  await runLevel(10, 10);

  const results = [];
  for (const visitors of LEVELS) {
    console.log(`Visitors at the same time: ${visitors}`);
    results.push(await runLevel(visitors, 20));
  }

  console.table(results);
  return results.every((result) => result.failed === 0);
});
