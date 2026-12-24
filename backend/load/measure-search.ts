import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { prisma } from "../src/lib/prisma.js";
import { createCursor, type EventCursor } from "../src/modules/events/events.cursor.js";
import { withLocalApi } from "./local-api.js";
import { createManyEvents, RARE_EVENTS, RARE_WORD } from "./many-events.js";
import { recordPlan, startRecordingPlans } from "./query-plans.js";

// Times event searches through the API, one at a time, on a temporary local database:
//
//   npm run load:search               1,000,000 events
//   npm run load:search -- 10000      10,000 events, for a quick try

const ROUNDS = 10;
/** The same as the events page in the web app. */
const PAGE_SIZE = 12;
const DAY = 24 * 60 * 60 * 1000;
const OUTPUT_FOLDER = new URL("./.data/", import.meta.url);

interface Search {
  name: string;
  query: Record<string, string>;
  /** How many events the first page must show, to prove that the search really worked. */
  expected: number;
  /** With enough events, the API stops this search at its time limit. */
  mayBeStopped?: boolean;
}

function readEventCount(): number {
  const count = Number(process.argv[2] ?? 1_000_000);
  if (!Number.isInteger(count) || count < 10_000 || count > 1_000_000) {
    throw new Error("The number of events must be between 10000 and 1000000");
  }
  return count;
}

async function chooseSearches(eventCount: number): Promise<Search[]> {
  const [middle] = await prisma.$queryRaw<EventCursor[]>`
    SELECT "startsAt", id FROM events ORDER BY "startsAt", id LIMIT 1 OFFSET ${Math.floor(eventCount / 2)}
  `;
  const in90Days = new Date(Date.now() + 90 * DAY).toISOString();

  return [
    { name: "No search, first page", query: {}, expected: PAGE_SIZE },
    {
      name: "No search, halfway down",
      query: { cursor: createCursor(middle) },
      expected: PAGE_SIZE,
    },
    { name: "Common word (mumbai)", query: { q: "mumbai" }, expected: PAGE_SIZE },
    { name: "Two words (jazz kochi)", query: { q: "jazz kochi" }, expected: PAGE_SIZE },
    {
      name: "Comedy in goa, next 90 days",
      query: { q: "goa", category: "COMEDY", before: in90Days },
      expected: PAGE_SIZE,
    },
    { name: `Rare word (${RARE_WORD})`, query: { q: RARE_WORD }, expected: RARE_EVENTS },
    { name: "No match (zzzz)", query: { q: "zzzz" }, expected: 0 },
    // The index works with groups of three letters, so it cannot help here
    {
      name: "No match, two letters (qx)",
      query: { q: "qx" },
      expected: 0,
      mayBeStopped: true,
    },
    // Both words are common, so PostgreSQL expects to find a page of matches soon
    {
      name: "Two cities (mumbai delhi)",
      query: { q: "mumbai delhi" },
      expected: 0,
      mayBeStopped: true,
    },
  ];
}

async function timeSearch({ name, query, expected, mayBeStopped }: Search) {
  const params = new URLSearchParams({ limit: String(PAGE_SIZE), ...query });
  const startedAt = performance.now();
  const res = await fetch(`${process.env.BASE_URL}/api/events?${params.toString()}`);
  const body = (await res.json()) as { data?: { events: unknown[] } };
  const durationMs = performance.now() - startedAt;

  const wasStopped = res.status === 422;
  const found = body.data?.events.length;
  if (found !== expected && !(wasStopped && mayBeStopped)) {
    throw new Error(`"${name}" showed ${found} events instead of ${expected} (HTTP ${res.status})`);
  }
  return { durationMs, wasStopped };
}

function median(sorted: number[]): number {
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** The searches take turns, so anything that slows the computer down affects all of them. */
async function timeAll(searches: Search[]) {
  console.log("\nWarm-up round. It does not count, because nothing is in memory yet.");
  for (const search of searches) await timeSearch(search);

  const answers = searches.map((): Awaited<ReturnType<typeof timeSearch>>[] => []);
  for (let round = 1; round <= ROUNDS; round += 1) {
    console.log(`Round ${round} of ${ROUNDS}`);
    for (const [index, search] of searches.entries()) answers[index].push(await timeSearch(search));
  }

  return searches.map(({ name, expected }, index) => {
    const sorted = answers[index].map((answer) => answer.durationMs).toSorted((a, b) => a - b);
    return {
      search: name,
      eventsShown: expected,
      timesStopped: answers[index].filter((answer) => answer.wasStopped).length,
      medianMs: Math.round(median(sorted)),
      slowestMs: Math.round(sorted[sorted.length - 1]),
    };
  });
}

/** An index makes reading faster, but takes space and has to be updated with every change. */
async function findIndexSizes() {
  return prisma.$queryRaw<{ index: string; size: string }[]>`
    SELECT indexrelid::regclass::text AS index, pg_size_pretty(pg_relation_size(indexrelid)) AS size
    FROM pg_index WHERE indrelid = 'events'::regclass
    ORDER BY pg_relation_size(indexrelid) DESC
  `;
}

async function savePlans(searches: Search[]): Promise<string> {
  await startRecordingPlans();
  const sections: string[] = [];
  for (const search of searches) {
    const plan = await recordPlan(() => timeSearch(search));
    sections.push(`=== ${search.name} ===\n\n${plan ?? "No plan. It was probably stopped."}\n`);
  }

  await mkdir(OUTPUT_FOLDER, { recursive: true });
  const file = new URL("search-plans.txt", OUTPUT_FOLDER);
  await writeFile(file, sections.join("\n"));
  return fileURLToPath(file);
}

const eventCount = readEventCount();

await withLocalApi(async () => {
  console.log(`\nCreating ${eventCount.toLocaleString("en-IN")} events`);
  await createManyEvents(eventCount);

  const searches = await chooseSearches(eventCount);
  console.table(await timeAll(searches));
  console.table(await findIndexSizes());
  console.log(`Query plans saved in ${await savePlans(searches)}`);
  return true;
});
