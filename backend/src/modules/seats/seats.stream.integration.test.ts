import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import app from "../../app.js";
import { closeEventStreams } from "../../lib/event-stream.js";
import { assertTestDatabaseSafety } from "../../test/assert-test-database.js";
import {
  createAccount,
  createEventOnSale,
  deleteAccounts,
  holdSeats,
  payForBooking,
} from "../../test/booking-fixtures.js";

// Connects over real HTTP, like a browser does with EventSource.

const TEST_PREFIX = "integ-seat-stream-";

let server: Server;
let baseUrl: string;
let organizerId: string;
let buyer: string;
let event: Awaited<ReturnType<typeof createEventOnSale>>;
let connections: AbortController[] = [];

async function watch(eventId: string) {
  const connection = new AbortController();
  connections.push(connection);
  const res = await fetch(`${baseUrl}/api/events/${eventId}/seats/stream`, {
    signal: connection.signal,
  });
  expect(res.headers.get("content-type")).toContain("text/event-stream");

  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let received = "";

  /** Waits for the next message. An empty line ends each one. */
  async function next() {
    for (;;) {
      const end = received.indexOf("\n\n");
      if (end === -1) {
        const { done, value } = await reader.read();
        if (done) throw new Error("The stream was closed");
        received += decoder.decode(value, { stream: true });
        continue;
      }
      const message = received.slice(0, end);
      received = received.slice(end + 2);
      const match = /^event: (.+)\ndata: (.+)$/.exec(message);
      if (match) return { event: match[1], data: JSON.parse(match[2]) };
    }
  }

  return { next };
}

beforeAll(async () => {
  assertTestDatabaseSafety();
  await deleteAccounts(TEST_PREFIX);
  organizerId = (await createAccount(TEST_PREFIX, "ORGANIZER")).id;

  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 30_000);

beforeEach(async () => {
  buyer = (await createAccount(TEST_PREFIX, "BUYER")).authorization;
  event = await createEventOnSale(organizerId);
}, 30_000);

afterEach(() => {
  for (const connection of connections) connection.abort();
  connections = [];
});

afterAll(async () => {
  server?.close();
  await deleteAccounts(TEST_PREFIX);
}, 30_000);

describe("the live seat map", { timeout: 60_000 }, () => {
  it("starts with every seat, and does not say who holds them", async () => {
    await holdSeats(buyer, event.id, [event.seatIds[0]]);

    const { event: name, data } = await (await watch(event.id)).next();

    expect(name).toBe("snapshot");
    expect(Math.abs(Date.parse(data.serverTime) - Date.now())).toBeLessThan(60_000);
    expect(data.seats.map((seat: { status: string }) => seat.status)).toEqual([
      "HELD",
      "AVAILABLE",
      "AVAILABLE",
      "AVAILABLE",
    ]);
    expect(Object.keys(data.seats[0]).sort()).toEqual([
      "holdExpiresAt",
      "id",
      "number",
      "rowLabel",
      "section",
      "status",
      "tierId",
      "version",
    ]);
  });

  it("shows a seat being held, released, held again and sold", async () => {
    const [seatId] = event.seatIds;
    const stream = await watch(event.id);
    await stream.next();

    const firstBooking = await holdSeats(buyer, event.id, [seatId]);
    const held = await stream.next();
    expect(held).toMatchObject({ event: "changes", data: [{ id: seatId, status: "HELD" }] });
    expect(held.data[0].holdExpiresAt).not.toBeNull();

    await request(app).delete(`/api/bookings/${firstBooking}`).set("Authorization", buyer);
    const released = await stream.next();
    expect(released.data).toMatchObject([{ status: "AVAILABLE", holdExpiresAt: null }]);

    const secondBooking = await holdSeats(buyer, event.id, [seatId]);
    const heldAgain = await stream.next();
    await payForBooking(secondBooking);
    const sold = await stream.next();
    expect(sold.data).toMatchObject([{ id: seatId, status: "SOLD", holdExpiresAt: null }]);

    const versions = [held, released, heldAgain, sold].map((message) => message.data[0].version);
    expect(versions).toEqual([...versions].sort((a, b) => a - b));
    expect(new Set(versions).size).toBe(4);
  });

  it("reaches everyone watching, but only for their own event", async () => {
    const otherEvent = await createEventOnSale(organizerId);
    const [first, second, elsewhere] = await Promise.all([
      watch(event.id),
      watch(event.id),
      watch(otherEvent.id),
    ]);
    await Promise.all([first.next(), second.next(), elsewhere.next()]);

    await holdSeats(buyer, event.id, [event.seatIds[2]]);
    await holdSeats(buyer, otherEvent.id, [otherEvent.seatIds[0]]);

    expect((await first.next()).data).toMatchObject([{ id: event.seatIds[2] }]);
    expect((await second.next()).data).toMatchObject([{ id: event.seatIds[2] }]);
    // Would be the other event's seat if messages were mixed up
    expect((await elsewhere.next()).data).toMatchObject([{ id: otherEvent.seatIds[0] }]);
  });

  it("misses nothing when people open the map while seats are being booked", async () => {
    // Everyone shares a few reads of the seats. Whoever got a read from before they were
    // listening would wait here forever for a change that was already sent.
    const buyers = await Promise.all(event.seatIds.map(() => createAccount(TEST_PREFIX, "BUYER")));
    async function waitUntilAllAreHeld(): Promise<void> {
      const stream = await watch(event.id);
      const held = new Set<number>();
      while (held.size < event.seatIds.length) {
        const { event: name, data } = await stream.next();
        const seats: { id: number; status: string }[] = name === "snapshot" ? data.seats : data;
        for (const seat of seats) if (seat.status === "HELD") held.add(seat.id);
      }
    }

    await Promise.all([
      ...buyers.map(({ authorization }, index) =>
        holdSeats(authorization, event.id, [event.seatIds[index]]),
      ),
      ...Array.from({ length: 30 }, async (_, index) => {
        await sleep(index * 20);
        await waitUntilAllAreHeld();
      }),
    ]);
  });

  it("answers 404 for an event that does not exist", async () => {
    const res = await request(app).get(`/api/events/${randomUUID()}/seats/stream`);

    expect(res.status).toBe(404);
  });

  it("is closed when the server shuts down", async () => {
    const stream = await watch(event.id);
    await stream.next();

    closeEventStreams();

    await expect(stream.next()).rejects.toThrow("The stream was closed");
  });
});
