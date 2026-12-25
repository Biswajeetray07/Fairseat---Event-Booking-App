import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import app from "../../app.js";
import { Lease } from "../../lib/lease.js";
import { prisma } from "../../lib/prisma.js";
import { assertTestDatabaseSafety } from "../../test/assert-test-database.js";
import {
  createAccount,
  createEventOnSale,
  deleteAccounts,
  holdSeats,
  payForBooking,
} from "../../test/booking-fixtures.js";
import { LEADER_JOB } from "../waiting-room/waiting-room.constants.js";
import { runWaitingRooms } from "../waiting-room/waiting-room.jobs.js";

const TEST_PREFIX = "integ-pause-";

type Account = Awaited<ReturnType<typeof createAccount>>;

let organizer: Account;
let buyer: Account;
let event: Awaited<ReturnType<typeof createEventOnSale>>;

function setPaused(paused: boolean, by = organizer, id = event.id) {
  return request(app)
    .put(`/api/organizer/events/${id}/sales`)
    .set("Authorization", by.authorization)
    .send({ paused });
}

function hold(seatId: number, by = buyer) {
  return request(app)
    .post(`/api/events/${event.id}/holds`)
    .set("Authorization", by.authorization)
    .send({ seatIds: [seatId] });
}

beforeAll(async () => {
  assertTestDatabaseSafety();
  await deleteAccounts(TEST_PREFIX);
  organizer = await createAccount(TEST_PREFIX, "ORGANIZER");
}, 30_000);

beforeEach(async () => {
  buyer = await createAccount(TEST_PREFIX, "BUYER");
  event = await createEventOnSale(organizer.id);
}, 30_000);

afterAll(async () => {
  await prisma.lease.deleteMany({ where: { name: LEADER_JOB } });
  await deleteAccounts(TEST_PREFIX);
}, 30_000);

describe("pausing ticket sales", { timeout: 60_000 }, () => {
  it("stops new holds, shows it to everyone, and can be undone", async () => {
    expect((await setPaused(true)).body.data.salesPaused).toBe(true);

    const refused = await hold(event.seatIds[0]);
    expect([refused.status, refused.body.error.code]).toEqual([403, "SALES_PAUSED"]);
    const shown = await request(app).get(`/api/events/${event.id}`);
    expect(shown.body.data.salesPaused).toBe(true);

    await setPaused(false);
    expect((await hold(event.seatIds[0])).status).toBe(201);
  });

  it("lets someone who is holding seats pay for them", async () => {
    const bookingId = await holdSeats(buyer.authorization, event.id, [event.seatIds[0]]);
    await setPaused(true);

    await payForBooking(bookingId);

    expect(await prisma.ticket.count({ where: { ownerId: buyer.id } })).toBe(1);
  });

  it("lets nobody in from the waiting room until sales go on", async () => {
    await prisma.event.update({ where: { id: event.id }, data: { waitingRoom: true } });
    await prisma.waitingRoomEntry.create({ data: { eventId: event.id, userId: buyer.id } });
    const lease = new Lease(LEADER_JOB, 30);
    const statusAfterRun = async () => {
      await runWaitingRooms(lease);
      const entry = await prisma.waitingRoomEntry.findFirst({ where: { userId: buyer.id } });
      return entry?.status;
    };

    await setPaused(true);
    expect(await statusAfterRun()).toBe("WAITING");

    await setPaused(false);
    expect(await statusAfterRun()).toBe("INVITED");
  });

  it("is only for the organizer, and only after publishing", async () => {
    const stranger = await createAccount(TEST_PREFIX, "ORGANIZER");
    expect((await setPaused(true, stranger)).status).toBe(404);
    expect((await setPaused(true, buyer)).status).toBe(403);

    await prisma.event.update({ where: { id: event.id }, data: { status: "DRAFT" } });
    const res = await setPaused(true);
    expect([res.status, res.body.error.code]).toEqual([409, "EVENT_NOT_PUBLISHED"]);
  });
});
