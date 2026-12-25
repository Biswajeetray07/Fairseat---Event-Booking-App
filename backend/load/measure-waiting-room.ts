import { writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { prisma } from "../src/lib/prisma.js";
import { eventsService } from "../src/modules/events/events.service.js";
import {
  killContainer,
  LOGS_FOLDER,
  pauseContainer,
  removeCluster,
  runPeople,
  saveClusterLogs,
  startServices,
  unpauseContainer,
  useServers,
} from "./cluster.js";
import { LineWatcher } from "./line-watcher.js";
import { checkInvariants } from "./local-api.js";
import {
  BOT_HOLDS,
  BOT_JOINS,
  KEEPERS,
  RESULT_PREFIX,
  type CrowdResult,
} from "./waiting-room-plan.js";

// A whole sale with a waiting room, on three API servers. Everyone joins at once, one of them is
// a bot, and while people are let in the leading server is killed and the next one is frozen.
// The people are in waiting-crowd.ts.
//
//   npm run load:waiting-room            1,000 people, 100 seats
//   npm run load:waiting-room -- 500     500 people

const peopleCount = Number(process.argv[2] ?? 1000);
if (!Number.isInteger(peopleCount) || peopleCount < 500 || peopleCount > 3000) {
  // With fewer, nobody would be left in line when the second server is attacked
  throw new Error("The number of people must be between 500 and 3000");
}
const baseUrl = process.env.BASE_URL;
if (!baseUrl) throw new Error("Start this through its npm script, so it uses the right settings");

// Everyone here has the same address, so the limits per address would stop the test. It also
// shows that the bot gains nothing even without them. The servers in cluster.yml read this.
process.env.RATE_LIMIT_ENABLED = "false";

const SEATS = 100;
/** Longer than a leader's time, so another server has taken over before the frozen one wakes up. */
const FREEZE_MS = 9_000;
const DAY = 24 * 60 * 60 * 1000;

/** What happened when, to compare with the logs of the servers. */
const timeline: string[] = [];
const note = (what: string): void => {
  timeline.push(`${new Date().toISOString()} --- ${what}`);
};

const percentile = (values: number[], share: number): number =>
  [...values].sort((a, b) => a - b)[Math.ceil(values.length * share) - 1] ?? 0;

const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

/** Returns the ID of the event. */
async function prepareSale(): Promise<string> {
  const organizer = await prisma.user.create({
    data: {
      email: "load-test-organizer@fairseat.local",
      passwordHash: "cannot-sign-in",
      role: "ORGANIZER",
    },
  });
  const { id } = await eventsService.create(organizer.id, {
    title: "Everyone Wants In",
    category: "CONCERT",
    venue: "Load Test Hall",
    city: "Nowhere",
    startsAt: new Date(Date.now() + 30 * DAY),
    salesOpenAt: new Date(Date.now() + 30 * 60 * 1000),
    layout: {
      priceTiers: [{ name: "Only", price: 100_000 }],
      sections: [{ name: "Main", tier: "Only", rows: 10, seatsPerRow: SEATS / 10 }],
    },
  });
  await eventsService.setWaitingRoom(id, organizer.id, true);
  await eventsService.publish(id, organizer.id);

  await prisma.user.createMany({
    data: Array.from({ length: peopleCount }, (_, index) => ({
      email: `load-test-buyer-${index}@fairseat.local`,
      passwordHash: "cannot-sign-in",
      isEmailVerified: true,
    })),
  });
  return id;
}

async function sendPeople(eventId: string): Promise<CrowdResult> {
  let result: CrowdResult | undefined;
  await runPeople(`load/waiting-crowd.ts ${eventId}`, (line) => {
    if (line.startsWith(RESULT_PREFIX)) {
      result = JSON.parse(line.slice(RESULT_PREFIX.length)) as CrowdResult;
    } else {
      console.log(line);
    }
  });
  if (!result) throw new Error("The people did not report what happened");
  timeline.push(...result.troubleLines);
  return result;
}

/** Takes out the two servers that lead, one after the other, while people are being let in. */
async function attackLeaders(line: LineWatcher) {
  const killAt = Math.round(peopleCount * 0.2);
  const first = await line.until((s) => s.hadTurn >= killAt, `${killAt} people were let in`);
  const killedAt = Date.now();
  await killContainer(first.leader.split(":")[0]);
  note("killed the leader");
  console.log(`Killed the leader (token ${first.token}) after ${first.hadTurn} people`);
  const second = await line.until((s) => s.token > first.token, "another server took over");
  const takeoverAfterKill = Date.now() - killedAt;

  const freezeAt = second.hadTurn + Math.round(peopleCount * 0.1);
  await line.until((s) => s.hadTurn >= freezeAt, `${freezeAt} people were let in`);
  const frozen = second.leader.split(":")[0];
  const frozenAt = Date.now();
  await pauseContainer(frozen);
  note("froze the new leader");
  console.log(`Froze the new leader (token ${second.token})`);
  try {
    await line.until((s) => s.token > second.token, "the last server took over");
    const takeoverAfterFreeze = Date.now() - frozenAt;
    await sleep(Math.max(0, frozenAt + FREEZE_MS - Date.now()));
    const { hadTurn } = line.latest!;
    return { takeoverAfterKill, takeoverAfterFreeze, hadTurnWhenWokenUp: hadTurn };
  } finally {
    // People whose requests it was working on would otherwise wait for a minute
    await unpauseContainer(frozen);
    note("woke it up");
    console.log("Woke it up again");
  }
}

async function runSale(): Promise<boolean> {
  const eventId = await prepareSale();
  const line = new LineWatcher(eventId);
  const [crowd, attack] = await Promise.all([sendPeople(eventId), attackLeaders(line)]);
  await line.stop();

  // ─── What is in the database now ───
  const entries = await prisma.waitingRoomEntry.findMany({
    where: { eventId },
    orderBy: [{ joinedAt: "asc" }, { id: "asc" }],
  });
  const places = entries.map((entry) => entry.place ?? 0);
  const sorted = [...places].sort((a, b) => a - b);
  const earliest = places.slice(0, Math.round(peopleCount / 10));
  const averageOfEarliest = earliest.reduce((sum, place) => sum + place, 0) / earliest.length;
  const heldSeats = await prisma.seat.count({ where: { eventId, status: "HELD" } });
  const botEntries = entries.filter((entry) => entry.userId === crowd.botUserId);

  console.log("");
  console.table({
    "Joining: 95% answered within": seconds(percentile(crowd.joinMs, 0.95)),
    "Joining: requests sent again": crowd.repeatedWhileJoining,
    "Place known after the sale opened: 95% within": seconds(percentile(crowd.placeKnownMs, 0.95)),
    "Everyone had their turn after": seconds(crowd.finishedMs),
    "Most people picking at once": line.mostPicking,
    "New leader after the kill": seconds(attack.takeoverAfterKill),
    "New leader after the freeze": seconds(attack.takeoverAfterFreeze),
    "Let in when the frozen one woke up": attack.hadTurnWhenWokenUp,
    "Requests sent again in total": crowd.requestsRepeated,
    "Live streams opened again": crowd.streamsReopened,
    "Average place of the first 10% to join": Math.round(averageOfEarliest),
    "Average place of everyone": (peopleCount + 1) / 2,
    "Place of the bot": botEntries[0]?.place ?? "none",
  });
  console.table(crowd.reasons.map(([reason, times]) => ({ reason, times })));
  console.table([...line.leaders].map(([token, server]) => ({ token, server })));

  const rules: [rule: string, isKept: boolean][] = [
    [
      "Everyone has exactly one place, from 1 to the last",
      sorted.length === peopleCount && sorted.every((p, i) => p === i + 1),
    ],
    [`${BOT_JOINS} joins gave the bot one place`, botEntries.length === 1],
    [
      `The bot's ${BOT_HOLDS} tries to skip the line were refused`,
      crowd.botHoldsRefused === BOT_HOLDS,
    ],
    [
      `People were let in in order, and never more than free seats (${line.checks} checks)`,
      line.checks > 0 && line.brokenRules.length === 0,
    ],
    ["Both leaders were replaced, and each token had one server", line.leaders.size >= 3],
    [
      "Everyone had a turn",
      places.length === peopleCount && entries.every((e) => e.status !== "WAITING"),
    ],
    [`Exactly ${KEEPERS} seats are held`, heldSeats === KEEPERS],
  ];
  for (const [rule, isKept] of rules) console.log(`${isKept ? "OK    " : "BROKEN"}  ${rule}`);
  if (line.brokenRules.length > 0) console.log(line.brokenRules.slice(0, 10).join("\n"));

  return rules.every(([, isKept]) => isKept) && (await checkInvariants());
}

let passed = false;
try {
  startServices();
  await useServers(3, baseUrl);
  passed = await runSale();
} catch (error) {
  console.error(error);
} finally {
  await prisma.$disconnect();
  saveClusterLogs();
  // Every line starts with its time
  writeFileSync(`${LOGS_FOLDER}/trouble.log`, timeline.sort().join("\n"));
  removeCluster();
}
console.log(passed ? "PASS" : "FAIL");
process.exit(passed ? 0 : 1);
