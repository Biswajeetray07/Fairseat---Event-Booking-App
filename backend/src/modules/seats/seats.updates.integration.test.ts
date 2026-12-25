import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../../app.js";
import { env } from "../../config/env.js";
import { PubSubService } from "../../service/pubsub/pubsub.service.js";
import { assertTestDatabaseSafety } from "../../test/assert-test-database.js";
import {
  createAccount,
  createEventOnSale,
  deleteAccounts,
  holdSeats,
} from "../../test/booking-fixtures.js";
import type { SeatChangeDTO } from "./seats.dto.js";
import { SeatUpdates } from "./seats.updates.js";

// The app under test is one server. Every other server is a second SeatUpdates with its own
// connections, so the two can only reach each other through Redis.

const TEST_PREFIX = "integ-seat-updates-";

const connections: PubSubService[] = [];
let organizerId: string;
let buyer: string;
let event: Awaited<ReturnType<typeof createEventOnSale>>;

function startServer(url = env.REDIS_URL): SeatUpdates {
  const connection = new PubSubService(url);
  connections.push(connection);
  return new SeatUpdates(connection);
}

function watch(server: SeatUpdates, eventId: string) {
  const messages: SeatChangeDTO[][] = [];
  server.subscribe(eventId, (json) => messages.push(JSON.parse(json)));
  return {
    messages,
    receives: (count: number) =>
      vi.waitFor(() => expect(messages).toHaveLength(count), { timeout: 5000 }),
  };
}

beforeAll(async () => {
  assertTestDatabaseSafety();
  await deleteAccounts(TEST_PREFIX);
  organizerId = (await createAccount(TEST_PREFIX, "ORGANIZER")).id;
}, 30_000);

beforeEach(async () => {
  buyer = (await createAccount(TEST_PREFIX, "BUYER")).authorization;
  event = await createEventOnSale(organizerId);
}, 30_000);

afterEach(() => {
  for (const connection of connections.splice(0)) connection.close();
});

afterAll(() => deleteAccounts(TEST_PREFIX), 30_000);

describe("seat updates with several servers", { timeout: 60_000 }, () => {
  it("shows a seat held and released on one server to browsers on another", async () => {
    const [seatId] = event.seatIds;
    const browser = watch(startServer(), event.id);
    // The new server first catches up, which also shows that it is connected
    await browser.receives(1);

    const bookingId = await holdSeats(buyer, event.id, [seatId]);
    await browser.receives(2);
    await request(app).delete(`/api/bookings/${bookingId}`).set("Authorization", buyer);
    await browser.receives(3);

    const [, [held], [released]] = browser.messages;
    expect(held).toMatchObject({ id: seatId, status: "HELD" });
    expect(held.holdExpiresAt).not.toBeNull();
    expect(released).toMatchObject({ id: seatId, status: "AVAILABLE", holdExpiresAt: null });
    expect(released.version).toBeGreaterThan(held.version);
  });

  it("sends every seat after connecting, to make up for missed changes", async () => {
    const [heldId, ...freeIds] = event.seatIds;
    // Once another server has the message about the hold, a new server can only have missed it
    const earlier = watch(startServer(), event.id);
    await earlier.receives(1);
    await holdSeats(buyer, event.id, [heldId]);
    await earlier.receives(2);

    const browser = watch(startServer(), event.id);
    await browser.receives(1);

    expect(browser.messages[0].map(({ id, status }) => [id, status])).toEqual([
      [heldId, "HELD"],
      ...freeIds.map((id) => [id, "AVAILABLE"]),
    ]);
  });

  it("tells browsers on the same server once, and also when Redis is away", async () => {
    const [seatId] = event.seatIds;
    const connected = startServer();
    const cutOff = startServer("redis://127.0.0.1:1");
    const browser = watch(connected, event.id);
    const cutOffBrowser = watch(cutOff, event.id);
    await browser.receives(1);

    connected.publish(event.id, [seatId]);
    cutOff.publish(event.id, [seatId]);
    await browser.receives(2);
    await cutOffBrowser.receives(1);

    // The next change comes from the app, so a second copy of ours would have arrived by now
    await holdSeats(buyer, event.id, [seatId]);
    await browser.receives(3);
    expect(browser.messages[2]).toMatchObject([{ id: seatId, status: "HELD" }]);
  });
});
