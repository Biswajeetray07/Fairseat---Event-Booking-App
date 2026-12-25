import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import app from "../../app.js";
import { Lease } from "../../lib/lease.js";
import { prisma } from "../../lib/prisma.js";
import { assertTestDatabaseSafety } from "../../test/assert-test-database.js";
import { createAccount, createEventOnSale, deleteAccounts } from "../../test/booking-fixtures.js";
import { LEADER_JOB } from "./waiting-room.constants.js";
import type { WaitingRoomProgressDTO } from "./waiting-room.dto.js";
import { runWaitingRooms } from "./waiting-room.jobs.js";
import { waitingRoomRepository } from "./waiting-room.repository.js";

const TEST_PREFIX = "integ-waiting-news-";
const WAIT = { timeout: 10_000, interval: 50 };

let server: Server;
let baseUrl: string;
let organizerId: string;

/** 4 seats, on sale, with this many people waiting who have no place yet. */
async function createRoom(peopleWaiting: number) {
  const event = await createEventOnSale(organizerId);
  await prisma.event.update({ where: { id: event.id }, data: { waitingRoom: true } });
  for (let person = 0; person < peopleWaiting; person += 1) {
    const { id: userId } = await createAccount(TEST_PREFIX, "BUYER");
    await waitingRoomRepository.join(event.id, userId);
  }
  return event;
}

/** Opens the stream like a browser does, and collects what arrives. */
async function watch(eventId: string) {
  const connection = new AbortController();
  const res = await fetch(`${baseUrl}/api/events/${eventId}/waiting-room/stream`, {
    signal: connection.signal,
  });
  const messages: WaitingRoomProgressDTO[] = [];

  const read = async () => {
    const decoder = new TextDecoder();
    let unread = "";
    for await (const chunk of res.body!) {
      unread += decoder.decode(chunk, { stream: true });
      const parts = unread.split("\n\n");
      unread = parts.pop()!;
      for (const part of parts) {
        const data = /^event: progress\ndata: (.*)$/.exec(part)?.[1];
        if (data) messages.push(JSON.parse(data) as WaitingRoomProgressDTO);
      }
    }
  };
  // Closing the connection ends the reading with an error
  if (res.ok) void read().catch(() => undefined);
  return { status: res.status, messages, close: () => connection.abort() };
}

const setSeats = (eventId: string, seats: { status: "HELD" | "SOLD"; userId: string }) =>
  prisma.$transaction(async (tx) => {
    const { status, userId } = seats;
    const isHeld = status === "HELD";
    const expiresAt = new Date(Date.now() + 60_000);
    await tx.seat.updateMany({
      where: { eventId },
      data: { status: "AVAILABLE", currentBookingId: null, holdExpiresAt: null },
    });
    await tx.booking.deleteMany({ where: { eventId } });
    const booking = await tx.booking.create({
      data: { userId, eventId, total: 0, expiresAt, status: isHeld ? "PENDING" : "CONFIRMED" },
    });
    await tx.seat.updateMany({
      where: { eventId },
      data: { status, currentBookingId: booking.id, holdExpiresAt: isHeld ? expiresAt : null },
    });
  });

beforeAll(async () => {
  assertTestDatabaseSafety();
  await deleteAccounts(TEST_PREFIX);
  organizerId = (await createAccount(TEST_PREFIX, "ORGANIZER")).id;
  server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 30_000);

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await prisma.lease.deleteMany({ where: { name: LEADER_JOB } });
  await deleteAccounts(TEST_PREFIX);
}, 30_000);

describe("live news from the waiting room", { timeout: 60_000 }, () => {
  it("tells everyone when places are given out and when the line moves", async () => {
    const { id } = await createRoom(6);
    const viewers = [await watch(id), await watch(id)];
    const latest = () => viewers.map(({ messages }) => messages.at(-1));

    const before = { nextPlace: null, lastPlace: null, seats: "FREE" };
    await vi.waitFor(() => expect(latest()).toEqual([before, before]), WAIT);

    await prisma.lease.deleteMany({ where: { name: LEADER_JOB } });
    await runWaitingRooms(new Lease(LEADER_JOB, 30));

    // 4 seats are free, so places 1 to 4 are let in
    const after = { nextPlace: 5, lastPlace: 6, seats: "FREE" };
    await vi.waitFor(() => expect(latest()).toEqual([after, after]), WAIT);
    for (const viewer of viewers) viewer.close();
  });

  it("only says sold out once no seat can come back", async () => {
    const { id } = await createRoom(1);
    const { id: userId } = await createAccount(TEST_PREFIX, "BUYER");
    const viewer = await watch(id);

    await setSeats(id, { status: "HELD", userId });
    await vi.waitFor(() => expect(viewer.messages.at(-1)?.seats).toBe("ALL_HELD"), WAIT);
    await setSeats(id, { status: "SOLD", userId });
    await vi.waitFor(() => expect(viewer.messages.at(-1)?.seats).toBe("SOLD_OUT"), WAIT);
    viewer.close();
  });

  it("asks the database once for everyone, and stops when nobody is watching", async () => {
    const { id } = await createRoom(1);
    const findProgress = vi.spyOn(waitingRoomRepository, "findProgress");
    const viewers = await Promise.all(Array.from({ length: 20 }, () => watch(id)));
    await vi.waitFor(() => {
      for (const { messages } of viewers) expect(messages).toHaveLength(1);
    }, WAIT);
    // One read a second, and not one for each of the 20 people
    expect(findProgress.mock.calls.length).toBeLessThan(10);

    for (const viewer of viewers) viewer.close();
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    findProgress.mockClear();
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect(findProgress).not.toHaveBeenCalled();
    findProgress.mockRestore();
  });

  it("answers 409 for an event without a waiting room", async () => {
    const { id } = await createEventOnSale(organizerId);
    expect((await watch(id)).status).toBe(409);
  });
});
