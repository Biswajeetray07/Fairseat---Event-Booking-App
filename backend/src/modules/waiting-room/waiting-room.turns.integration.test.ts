import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import app from "../../app.js";
import { Lease } from "../../lib/lease.js";
import { prisma } from "../../lib/prisma.js";
import { assertTestDatabaseSafety } from "../../test/assert-test-database.js";
import {
  createAccount,
  deleteAccounts,
  holdSeats,
  payForBooking,
} from "../../test/booking-fixtures.js";
import { eventsService } from "../events/events.service.js";
import { LEADER_JOB } from "./waiting-room.constants.js";
import { runWaitingRooms } from "./waiting-room.jobs.js";
import { waitingRoomService } from "./waiting-room.service.js";

// What happens once sales are open. Every Lease object stands for one API server. The job is
// started by hand, so the tests decide when people are let in.

const TEST_PREFIX = "integ-turns-";
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

type Account = Awaited<ReturnType<typeof createAccount>>;

let organizer: Account;
let server: Lease;

/** An event with a waiting room whose sale opened a minute ago. */
async function createEvent(seatCount: number) {
  const { id } = await eventsService.create(organizer.id, {
    title: "Mumbai Nights",
    category: "CONCERT",
    venue: "Harbour Arena",
    city: "Mumbai",
    startsAt: new Date(Date.now() + 30 * DAY),
    salesOpenAt: new Date(Date.now() - MINUTE),
    layout: {
      priceTiers: [{ name: "Standard", price: 150_000 }],
      sections: [{ name: "Main", tier: "Standard", rows: 1, seatsPerRow: seatCount }],
    },
  });
  await eventsService.setWaitingRoom(id, organizer.id, true);
  await eventsService.publish(id, organizer.id);
  const seats = await prisma.seat.findMany({ where: { eventId: id }, orderBy: { id: "asc" } });
  return { id, seatIds: seats.map((seat) => seat.id) };
}

/** Adds people who have been waiting since before the sale, one second after each other. */
async function addWaiting(eventId: string, count: number): Promise<string[]> {
  const users = await prisma.user.createManyAndReturn({
    data: Array.from({ length: count }, () => ({
      email: `${TEST_PREFIX}${randomUUID()}@test.local`,
      passwordHash: "not-used",
      isEmailVerified: true,
    })),
  });
  const firstJoin = Date.now() - 30 * MINUTE;
  await prisma.waitingRoomEntry.createMany({
    data: users.map(({ id: userId }, index) => ({
      eventId,
      userId,
      joinedAt: new Date(firstJoin + index * 1000),
    })),
  });
  return users.map((user) => user.id);
}

function send(method: "get" | "post" | "delete", eventId: string, who: Account, suffix = "") {
  const path = `/api/events/${eventId}/waiting-room${suffix}`;
  return request(app)[method](path).set("Authorization", who.authorization);
}

async function statusOf(eventId: string, who: Account): Promise<string> {
  return (await send("get", eventId, who)).body.data.status;
}

function hold(eventId: string, seatIds: number[], who: Account) {
  return request(app)
    .post(`/api/events/${eventId}/holds`)
    .set("Authorization", who.authorization)
    .send({ seatIds });
}

const countInvited = (eventId: string) =>
  prisma.waitingRoomEntry.count({ where: { eventId, status: "INVITED" } });

/** Makes a person's time to come in or to pick seats run out. */
async function runOutOfTime(eventId: string, { id: userId }: Account): Promise<void> {
  await prisma.waitingRoomEntry.update({
    where: { eventId_userId: { eventId, userId } },
    data: { expiresAt: new Date(Date.now() - MINUTE) },
  });
}

/** A new buyer who has joined, was let in and came in. Needs a free place. */
async function createBuyerInside(eventId: string): Promise<Account> {
  const buyer = await createAccount(TEST_PREFIX, "BUYER");
  await send("post", eventId, buyer);
  await runWaitingRooms(server);
  expect((await send("post", eventId, buyer, "/enter")).body.data.status).toBe("INSIDE");
  return buyer;
}

beforeAll(async () => {
  assertTestDatabaseSafety();
  await deleteAccounts(TEST_PREFIX);
  organizer = await createAccount(TEST_PREFIX, "ORGANIZER");
}, 30_000);

beforeEach(async () => {
  await prisma.lease.deleteMany({ where: { name: LEADER_JOB } });
  server = new Lease(LEADER_JOB, 30);
});

afterAll(async () => {
  await prisma.lease.deleteMany({ where: { name: LEADER_JOB } });
  await deleteAccounts(TEST_PREFIX);
}, 30_000);

describe("places in line", { timeout: 60_000 }, () => {
  it("are drawn at random for everyone who came before the sale", async () => {
    const { id } = await createEvent(1);
    const arrivalOrder = await addWaiting(id, 40);

    await runWaitingRooms(server);

    const entries = await prisma.waitingRoomEntry.findMany({
      where: { eventId: id },
      orderBy: { place: "asc" },
    });
    expect(entries.map((entry) => entry.place)).toEqual(arrivalOrder.map((_, index) => index + 1));
    // The chance that a fair draw gives exactly this order is one in 40!
    expect(entries.map((entry) => entry.userId)).not.toEqual(arrivalOrder);
  });

  it("put later arrivals behind everyone else, in the order they came", async () => {
    const { id } = await createEvent(1);
    await addWaiting(id, 5);
    await runWaitingRooms(server);

    const [first, second] = [
      await createAccount(TEST_PREFIX, "BUYER"),
      await createAccount(TEST_PREFIX, "BUYER"),
    ];
    await send("post", id, first);
    await send("post", id, second);
    await runWaitingRooms(server);

    expect((await send("get", id, first)).body.data).toMatchObject({ status: "WAITING", place: 6 });
    // Place 1 was let in, so 2 to 6 are ahead of place 7
    expect((await send("get", id, second)).body.data).toMatchObject({ place: 7, peopleAhead: 5 });
  });

  it("stay the same when someone joins again", async () => {
    const { id } = await createEvent(1);
    await addWaiting(id, 3);
    const buyer = await createAccount(TEST_PREFIX, "BUYER");
    await send("post", id, buyer);
    await runWaitingRooms(server);

    await Promise.all(Array.from({ length: 5 }, () => send("post", id, buyer)));
    await runWaitingRooms(server);

    expect((await send("get", id, buyer)).body.data.place).toBe(4);
  });
});

describe("letting people in", { timeout: 60_000 }, () => {
  it("never invites more people than there are free seats, even with 5 servers at once", async () => {
    const { id } = await createEvent(4);
    await addWaiting(id, 20);

    const servers = Array.from({ length: 5 }, () => new Lease(LEADER_JOB, 30));
    for (let round = 0; round < 3; round += 1) await Promise.all(servers.map(runWaitingRooms));

    expect(await countInvited(id)).toBe(4);
    const invited = await prisma.waitingRoomEntry.findMany({
      where: { eventId: id, status: "INVITED" },
      orderBy: { place: "asc" },
    });
    expect(invited.map((entry) => entry.place)).toEqual([1, 2, 3, 4]);
  });

  it("makes room when someone holds seats, leaves, or runs out of time", async () => {
    const { id, seatIds } = await createEvent(3);
    const [holder, leaver, sleeper] = [
      await createBuyerInside(id),
      await createBuyerInside(id),
      await createBuyerInside(id),
    ];
    await addWaiting(id, 10);
    await runWaitingRooms(server);
    expect(await countInvited(id)).toBe(0);

    // One seat fewer is free, but one person fewer is looking
    await holdSeats(holder.authorization, id, [seatIds[0]]);
    await runWaitingRooms(server);
    expect(await countInvited(id)).toBe(0);

    expect((await send("delete", id, leaver)).body.data.status).toBe("LEFT");
    await runWaitingRooms(server);
    expect(await countInvited(id)).toBe(1);

    await runOutOfTime(id, sleeper);
    await runWaitingRooms(server);
    expect(await countInvited(id)).toBe(2);
  });

  it("invites nobody while every seat is held, and goes on when a hold runs out", async () => {
    const { id, seatIds } = await createEvent(1);
    const buyer = await createBuyerInside(id);
    await holdSeats(buyer.authorization, id, seatIds);
    await addWaiting(id, 3);

    await runWaitingRooms(server);
    expect(await countInvited(id)).toBe(0);

    const past = new Date(Date.now() - MINUTE);
    await prisma.booking.updateMany({ where: { eventId: id }, data: { expiresAt: past } });
    await prisma.seat.updateMany({ where: { eventId: id }, data: { holdExpiresAt: past } });
    // The buyer who let the hold run out is still inside, and could pick the seat again
    await runWaitingRooms(server);
    expect(await countInvited(id)).toBe(0);

    await runOutOfTime(id, buyer);
    await runWaitingRooms(server);
    expect(await countInvited(id)).toBe(1);
  });
});

describe("a turn", { timeout: 60_000 }, () => {
  it("is needed to hold seats", async () => {
    const { id, seatIds } = await createEvent(2);
    const buyer = await createAccount(TEST_PREFIX, "BUYER");
    const expectRefused = async () => {
      const res = await hold(id, [seatIds[0]], buyer);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("NOT_YOUR_TURN");
    };

    await expectRefused();
    await send("post", id, buyer);
    await expectRefused();
    expect((await send("post", id, buyer, "/enter")).status).toBe(403);

    await runWaitingRooms(server);
    expect(await statusOf(id, buyer)).toBe("INVITED");
    await expectRefused();

    await send("post", id, buyer, "/enter");
    expect((await hold(id, [seatIds[0]], buyer)).status).toBe(201);
  });

  it("only counts for its own event and its own person", async () => {
    const [first, second] = [await createEvent(2), await createEvent(2)];
    const buyer = await createBuyerInside(first.id);
    const other = await createAccount(TEST_PREFIX, "BUYER");

    expect((await hold(second.id, [second.seatIds[0]], buyer)).status).toBe(403);
    expect((await hold(first.id, [first.seatIds[0]], other)).status).toBe(403);
  });

  it("does not get longer by coming in again", async () => {
    const { id } = await createEvent(1);
    const buyer = await createBuyerInside(id);
    const { expiresAt } = (await send("get", id, buyer)).body.data;

    const again = await send("post", id, buyer, "/enter");

    expect(again.status).toBe(200);
    expect(again.body.data.expiresAt).toBe(expiresAt);
  });

  it("can be missed, and then starts again at the back", async () => {
    const { id } = await createEvent(1);
    const buyer = await createAccount(TEST_PREFIX, "BUYER");
    await send("post", id, buyer);
    await runWaitingRooms(server);
    await runOutOfTime(id, buyer);

    expect(await statusOf(id, buyer)).toBe("MISSED_TURN");
    expect((await send("post", id, buyer, "/enter")).status).toBe(403);

    await addWaiting(id, 3);
    await runWaitingRooms(server);
    await send("post", id, buyer);
    await runWaitingRooms(server);
    expect((await send("get", id, buyer)).body.data).toMatchObject({ status: "WAITING", place: 5 });
  });

  it("ends when the time to pick is over, and when the seats are paid for", async () => {
    const { id, seatIds } = await createEvent(3);
    const slow = await createBuyerInside(id);
    await runOutOfTime(id, slow);
    expect(await statusOf(id, slow)).toBe("TIME_OVER");
    expect((await hold(id, [seatIds[0]], slow)).status).toBe(403);

    const buyer = await createBuyerInside(id);
    await payForBooking(await holdSeats(buyer.authorization, id, [seatIds[1]]));
    expect(await statusOf(id, buyer)).toBe("LEFT");
    expect((await hold(id, [seatIds[2]], buyer)).status).toBe(403);
  });
});

describe("a leader that froze and wakes up", { timeout: 60_000 }, () => {
  it("cannot let anyone in once another server has taken over", async () => {
    const { id } = await createEvent(2);
    await addWaiting(id, 5);
    const oldToken = await server.acquire();
    await prisma.lease.update({
      where: { name: LEADER_JOB },
      data: { expiresAt: new Date(Date.now() - MINUTE) },
    });
    const newToken = await new Lease(LEADER_JOB, 30).acquire();

    expect(await waitingRoomService.letPeopleIn(id, oldToken!)).toBe(false);
    expect(await countInvited(id)).toBe(0);
    expect(await prisma.waitingRoomEntry.count({ where: { eventId: id, place: null } })).toBe(5);

    expect(await waitingRoomService.letPeopleIn(id, newToken!)).toBe(true);
    expect(await countInvited(id)).toBe(2);
  });
});
