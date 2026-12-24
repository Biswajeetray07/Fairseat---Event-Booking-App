import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { assertTestDatabaseSafety } from "../../test/assert-test-database.js";
import {
  createAccount,
  createEventOnSale,
  deleteAccounts,
  holdSeats,
  payForBooking,
  SEAT_PRICE,
} from "../../test/booking-fixtures.js";

const TEST_PREFIX = "integ-event-stats-";

function getStats(eventId: string, authorization: string) {
  return request(app)
    .get(`/api/organizer/events/${eventId}/stats`)
    .set("Authorization", authorization);
}

beforeAll(async () => {
  assertTestDatabaseSafety();
  await deleteAccounts(TEST_PREFIX);
}, 30_000);

afterAll(() => deleteAccounts(TEST_PREFIX), 30_000);

describe("an event's sales numbers", { timeout: 60_000 }, () => {
  it("count sold, held and free seats, and only the money of paid bookings", async () => {
    const organizer = await createAccount(TEST_PREFIX, "ORGANIZER");
    const event = await createEventOnSale(organizer.id);
    const [paying, holding, tooLate] = await Promise.all([
      createAccount(TEST_PREFIX, "BUYER"),
      createAccount(TEST_PREFIX, "BUYER"),
      createAccount(TEST_PREFIX, "BUYER"),
    ]);

    await payForBooking(await holdSeats(paying.authorization, event.id, event.seatIds.slice(0, 2)));
    await holdSeats(holding.authorization, event.id, [event.seatIds[2]]);
    // A hold that has run out counts as a free seat again
    await holdSeats(tooLate.authorization, event.id, [event.seatIds[3]]);
    await prisma.seat.update({
      where: { id: event.seatIds[3] },
      data: { holdExpiresAt: new Date(Date.now() - 60_000) },
    });

    const res = await getStats(event.id, organizer.authorization);

    expect(res.status).toBe(200);
    const totals = {
      seatCount: 4,
      soldCount: 2,
      heldCount: 1,
      availableCount: 1,
      revenue: 2 * SEAT_PRICE,
    };
    expect(res.body.data).toEqual({
      ...totals,
      currency: "INR",
      tiers: [{ ...totals, tierId: expect.any(String), name: "Standard", price: SEAT_PRICE }],
    });
  });

  it("are all zero for an event nobody has booked yet", async () => {
    const organizer = await createAccount(TEST_PREFIX, "ORGANIZER");
    const event = await createEventOnSale(organizer.id);

    const res = await getStats(event.id, organizer.authorization);

    expect(res.body.data).toMatchObject({
      seatCount: 4,
      soldCount: 0,
      heldCount: 0,
      availableCount: 4,
      revenue: 0,
    });
  });

  it("are hidden from other organizers and from buyers", async () => {
    const organizer = await createAccount(TEST_PREFIX, "ORGANIZER");
    const otherOrganizer = await createAccount(TEST_PREFIX, "ORGANIZER");
    const buyer = await createAccount(TEST_PREFIX, "BUYER");
    const event = await createEventOnSale(organizer.id);

    expect((await getStats(event.id, otherOrganizer.authorization)).status).toBe(404);
    expect((await getStats(event.id, buyer.authorization)).status).toBe(403);
    expect((await request(app).get(`/api/organizer/events/${event.id}/stats`)).status).toBe(401);
  });
});
