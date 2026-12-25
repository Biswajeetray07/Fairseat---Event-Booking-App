import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { assertTestDatabaseSafety } from "../../test/assert-test-database.js";
import { createAccount, deleteAccounts } from "../../test/booking-fixtures.js";
import { eventsService } from "../events/events.service.js";

const TEST_PREFIX = "integ-waiting-room-";
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

type Account = Awaited<ReturnType<typeof createAccount>>;

let organizer: Account;
let buyer: Account;

/** Sales open this many minutes from now, or opened that long ago if it is negative. */
async function createEvent({ salesOpenIn = 30, waitingRoom = true, publish = true } = {}) {
  const { id } = await eventsService.create(organizer.id, {
    title: "Mumbai Nights",
    category: "CONCERT",
    venue: "Harbour Arena",
    city: "Mumbai",
    startsAt: new Date(Date.now() + 30 * DAY),
    salesOpenAt: new Date(Date.now() + salesOpenIn * MINUTE),
    layout: {
      priceTiers: [{ name: "Standard", price: 150_000 }],
      sections: [{ name: "Main", tier: "Standard", rows: 1, seatsPerRow: 4 }],
    },
  });
  await eventsService.setWaitingRoom(id, organizer.id, waitingRoom);
  if (publish) await eventsService.publish(id, organizer.id);
  return id;
}

function join(eventId: string, { authorization } = buyer) {
  return request(app)
    .post(`/api/events/${eventId}/waiting-room`)
    .set("Authorization", authorization);
}

function getPlace(eventId: string, { authorization } = buyer) {
  return request(app)
    .get(`/api/events/${eventId}/waiting-room`)
    .set("Authorization", authorization);
}

function turn(eventId: string, enabled: unknown, { authorization } = organizer) {
  return request(app)
    .put(`/api/organizer/events/${eventId}/waiting-room`)
    .set("Authorization", authorization)
    .send({ enabled });
}

async function publicWaitingRoom(eventId: string) {
  return (await request(app).get(`/api/events/${eventId}`)).body.data.waitingRoom;
}

beforeAll(async () => {
  assertTestDatabaseSafety();
  await deleteAccounts(TEST_PREFIX);
  organizer = await createAccount(TEST_PREFIX, "ORGANIZER");
  buyer = await createAccount(TEST_PREFIX, "BUYER");
}, 30_000);

afterAll(() => deleteAccounts(TEST_PREFIX), 30_000);

describe("joining the waiting room", { timeout: 30_000 }, () => {
  it("gives a person one place, even if they ask 10 times at once", async () => {
    const eventId = await createEvent();
    expect((await getPlace(eventId)).body.data.joinedAt).toBeNull();

    const responses = await Promise.all(Array.from({ length: 10 }, () => join(eventId)));

    expect(responses.map((res) => res.status)).toEqual(Array(10).fill(200));
    expect(new Set(responses.map((res) => res.body.data.joinedAt)).size).toBe(1);
    expect(await prisma.waitingRoomEntry.count({ where: { eventId } })).toBe(1);
  });

  it("does not move a person who joins again later", async () => {
    const eventId = await createEvent();
    const { joinedAt } = (await join(eventId)).body.data;
    const other = await createAccount(TEST_PREFIX, "BUYER");
    await join(eventId, other);

    expect((await join(eventId)).body.data.joinedAt).toBe(joinedAt);

    const entries = await prisma.waitingRoomEntry.findMany({
      where: { eventId },
      orderBy: { id: "asc" },
    });
    expect(entries.map((entry) => entry.userId)).toEqual([buyer.id, other.id]);
  });

  it("opens an hour before ticket sales, and stays open during the sale", async () => {
    const tooEarly = await join(await createEvent({ salesOpenIn: 61 }));
    expect(tooEarly.status).toBe(403);
    expect(tooEarly.body.error.code).toBe("WAITING_ROOM_NOT_OPEN");

    expect((await join(await createEvent({ salesOpenIn: 59 }))).status).toBe(200);
    expect((await join(await createEvent({ salesOpenIn: -10 }))).status).toBe(200);
  });

  it("is refused without a waiting room, for a draft, and without signing in", async () => {
    const without = await join(await createEvent({ waitingRoom: false }));
    expect(without.status).toBe(409);
    expect(without.body.error.code).toBe("NO_WAITING_ROOM");

    expect((await join(await createEvent({ publish: false }))).status).toBe(404);

    const eventId = await createEvent();
    expect((await request(app).post(`/api/events/${eventId}/waiting-room`)).status).toBe(401);
  });
});

describe("the organizer's switch", { timeout: 30_000 }, () => {
  it("can be changed until sales open, and buyers see it at once", async () => {
    const eventId = await createEvent({ waitingRoom: false });
    expect(await publicWaitingRoom(eventId)).toBeNull();

    const on = await turn(eventId, true);
    expect(on.status).toBe(200);
    const { salesOpenAt } = on.body.data;
    const anHourEarlier = new Date(Date.parse(salesOpenAt) - 60 * MINUTE).toISOString();
    expect(await publicWaitingRoom(eventId)).toEqual({ opensAt: anHourEarlier });

    await turn(eventId, false);
    expect(await publicWaitingRoom(eventId)).toBeNull();
  });

  it("is locked once sales are open, but not for a draft", async () => {
    const published = await createEvent({ salesOpenIn: -10 });
    const res = await turn(published, false);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("SALE_STARTED");
    expect(await publicWaitingRoom(published)).not.toBeNull();

    const draft = await createEvent({ salesOpenIn: -10, publish: false });
    expect((await turn(draft, false)).body.data.waitingRoom).toBeNull();
  });

  it("only works for the event's own organizer, with a real yes or no", async () => {
    const eventId = await createEvent();
    const otherOrganizer = await createAccount(TEST_PREFIX, "ORGANIZER");

    expect((await turn(eventId, false, otherOrganizer)).status).toBe(404);
    expect((await turn(eventId, false, buyer)).status).toBe(403);
    expect((await turn(eventId, "no")).status).toBe(400);
    expect(await publicWaitingRoom(eventId)).not.toBeNull();
  });
});
