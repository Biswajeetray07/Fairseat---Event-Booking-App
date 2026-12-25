import { setTimeout as sleep } from "node:timers/promises";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../../app.js";
import { Lease } from "../../lib/lease.js";
import { prisma } from "../../lib/prisma.js";
import { assertTestDatabaseSafety } from "../../test/assert-test-database.js";
import { createAccount, deleteAccounts } from "../../test/booking-fixtures.js";
import { LEADER_JOB } from "../waiting-room/waiting-room.constants.js";
import { runWaitingRooms } from "../waiting-room/waiting-room.jobs.js";
import { BOT_TRIES, DEMO_BOTS, DEMO_BUYERS, DEMO_SEATS } from "./demo.constants.js";
import type { DemoDTO } from "./demo.dto.js";

const TEST_PREFIX = "integ-demo-";
const RUN_TIMEOUT_MS = 150_000;

const start = () => request(app).post("/api/demo/rush");
const getLatest = async () => (await request(app).get("/api/demo/rush")).body.data as DemoDTO;

async function cleanUp(): Promise<void> {
  await prisma.event.deleteMany({ where: { isDemo: true } });
  await prisma.user.deleteMany({ where: { email: { endsWith: "@demo.fairseat.invalid" } } });
  await prisma.demoRun.deleteMany();
  await prisma.lease.deleteMany({ where: { name: LEADER_JOB } });
  await deleteAccounts(TEST_PREFIX);
}

beforeAll(async () => {
  assertTestDatabaseSafety();
  await cleanUp();
}, 30_000);

afterAll(cleanUp, 30_000);

describe("the rush demo", () => {
  it(
    "sells every seat once, and starts only one run at a time",
    async () => {
      expect((await getLatest()).run).toBeNull();

      const answers = await Promise.all([start(), start(), start()]);
      expect(answers.map((res) => res.status)).toEqual([202, 202, 202]);
      const startTimes = answers.map((res) => res.body.data.run.startedAt);
      expect(new Set(startTimes).size).toBe(1);

      // The job that lets people in does not run by itself in tests
      const lease = new Lease(LEADER_JOB, 30);
      let demo = await getLatest();
      while (demo.run!.isRunning) {
        await runWaitingRooms(lease);
        await sleep(300);
        demo = await getLatest();
      }

      const { eventId, stats } = demo.run!;
      expect(stats).toMatchObject({
        phase: "SOLD_OUT",
        joined: DEMO_BUYERS + DEMO_BOTS,
        seatsSold: DEMO_SEATS,
        doubleBookings: 0,
        // However often they asked
        botPlaces: DEMO_BOTS,
        botRequests: DEMO_BOTS * BOT_TRIES * 2,
        botRefused: DEMO_BOTS * BOT_TRIES,
      });
      const tickets = await prisma.ticket.count({
        where: { bookingSeat: { booking: { eventId: eventId! } } },
      });
      expect(tickets).toBe(DEMO_SEATS);

      const again = await start();
      expect(again.status).toBe(429);
      expect(again.body.error.code).toBe("DEMO_COOLDOWN");
      expect(Number(again.headers["retry-after"])).toBeGreaterThan(0);
    },
    RUN_TIMEOUT_MS,
  );

  it("is hidden from the normal app, but its seats can be watched", async () => {
    const { run } = await getLatest();
    const eventId = run!.eventId!;
    const buyer = await createAccount(TEST_PREFIX, "BUYER");

    expect((await request(app).get(`/api/events/${eventId}`)).status).toBe(404);
    const list = await request(app).get("/api/events?q=Rush");
    expect(list.body.data.events.map((event: { id: string }) => event.id)).not.toContain(eventId);
    expect((await request(app).get(`/api/events/${eventId}/seats`)).body.data).toHaveLength(
      DEMO_SEATS,
    );

    const joining = await request(app)
      .post(`/api/events/${eventId}/waiting-room`)
      .set("Authorization", buyer.authorization);
    expect(joining.status).toBe(403);
    expect(joining.body.error.code).toBe("DEMO_ONLY");
  });
});
