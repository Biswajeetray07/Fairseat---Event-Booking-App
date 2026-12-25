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

const TEST_PREFIX = "integ-tickets-";

let organizerId: string;
let otherBuyer: string;

function get(path: string, authorization: string) {
  return request(app).get(path).set("Authorization", authorization);
}

beforeAll(async () => {
  assertTestDatabaseSafety();
  await deleteAccounts(TEST_PREFIX);
  organizerId = (await createAccount(TEST_PREFIX, "ORGANIZER")).id;
  otherBuyer = (await createAccount(TEST_PREFIX, "BUYER")).authorization;
}, 30_000);

afterAll(() => deleteAccounts(TEST_PREFIX), 30_000);

describe("a buyer's tickets", { timeout: 60_000 }, () => {
  it("are listed with the soonest event first", async () => {
    const buyer = (await createAccount(TEST_PREFIX, "BUYER")).authorization;
    const later = await createEventOnSale(organizerId, 60);
    const sooner = await createEventOnSale(organizerId, 10);
    await payForBooking(await holdSeats(buyer, later.id, [later.seatIds[0]]));
    await payForBooking(await holdSeats(buyer, sooner.id, sooner.seatIds.slice(0, 2)));

    const res = await get("/api/tickets", buyer);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject([
      { event: { id: sooner.id }, rowLabel: "A", number: 1, price: SEAT_PRICE, currency: "INR" },
      { event: { id: sooner.id }, rowLabel: "A", number: 2 },
      { event: { id: later.id }, rowLabel: "A", number: 1 },
    ]);
  });

  it("do not exist before the booking is paid for", async () => {
    const buyer = (await createAccount(TEST_PREFIX, "BUYER")).authorization;
    const event = await createEventOnSale(organizerId);
    await holdSeats(buyer, event.id, [event.seatIds[0]]);

    expect((await get("/api/tickets", buyer)).body.data).toEqual([]);
  });

  it("are hidden from everyone else", async () => {
    const buyer = (await createAccount(TEST_PREFIX, "BUYER")).authorization;
    const event = await createEventOnSale(organizerId);
    await payForBooking(await holdSeats(buyer, event.id, [event.seatIds[0]]));
    const [{ id }] = (await get("/api/tickets", buyer)).body.data;

    expect((await get(`/api/tickets/${id}`, buyer)).status).toBe(200);
    expect((await get(`/api/tickets/${id}`, otherBuyer)).status).toBe(404);
    expect((await get("/api/tickets", otherBuyer)).body.data).toEqual([]);
    expect((await request(app).get(`/api/tickets/${id}`)).status).toBe(401);
  });

  it("can be downloaded as a PDF, but only by their owner", async () => {
    const buyer = (await createAccount(TEST_PREFIX, "BUYER")).authorization;
    const event = await createEventOnSale(organizerId);
    await payForBooking(await holdSeats(buyer, event.id, [event.seatIds[0]]));
    const [{ id }] = (await get("/api/tickets", buyer)).body.data;
    const path = `/api/tickets/${id}/pdf`;

    const res = await get(path, buyer);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("application/pdf");
    expect(res.headers["cache-control"]).toBe("private, no-store");
    expect((res.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-");

    expect((await get(path, otherBuyer)).status).toBe(404);
    expect((await request(app).get(path)).status).toBe(401);
  });

  it("can be downloaded together, one page for each ticket of an event", async () => {
    const buyer = (await createAccount(TEST_PREFIX, "BUYER")).authorization;
    const event = await createEventOnSale(organizerId);
    const other = await createEventOnSale(organizerId);
    await payForBooking(await holdSeats(buyer, event.id, event.seatIds.slice(0, 3)));
    await payForBooking(await holdSeats(buyer, other.id, [other.seatIds[0]]));
    const path = `/api/tickets/pdf?eventId=${event.id}`;

    const res = await get(path, buyer);

    expect(res.status).toBe(200);
    expect((res.body as Buffer).toString("latin1").match(/\/Type \/Page\b/g)).toHaveLength(3);
    expect((await get(path, otherBuyer)).status).toBe(404);
    expect((await get("/api/tickets/pdf", buyer)).status).toBe(400);
  });

  it("always show the same QR code, until the version goes up", async () => {
    const buyer = (await createAccount(TEST_PREFIX, "BUYER")).authorization;
    const event = await createEventOnSale(organizerId);
    await payForBooking(await holdSeats(buyer, event.id, [event.seatIds[0]]));
    const [{ id, qrCode }] = (await get("/api/tickets", buyer)).body.data;

    expect(qrCode.startsWith(`${id}.1.`)).toBe(true);
    expect((await get(`/api/tickets/${id}`, buyer)).body.data.qrCode).toBe(qrCode);

    await prisma.ticket.update({ where: { id }, data: { qrVersion: 2 } });
    expect((await get(`/api/tickets/${id}`, buyer)).body.data.qrCode).not.toBe(qrCode);
  });
});
