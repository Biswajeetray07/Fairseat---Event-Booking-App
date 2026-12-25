import { randomUUID } from "node:crypto";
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
} from "../../test/booking-fixtures.js";
import type { TicketDTO } from "../tickets/tickets.dto.js";

const TEST_PREFIX = "integ-check-in-";
/** Half a day before the event, so check-in is open. */
const SOON = 0.5;

type Account = Awaited<ReturnType<typeof createAccount>>;

let organizer: Account;
let buyer: Account;
let friend: Account;

const pathOf = (eventId: string) => `/api/organizer/events/${eventId}/check-ins`;

function checkIn(eventId: string, code: string, checkInId: string = randomUUID(), by = organizer) {
  return request(app)
    .post(pathOf(eventId))
    .set("Authorization", by.authorization)
    .send({ code, checkInId });
}

async function getProgress(eventId: string) {
  const res = await request(app).get(pathOf(eventId)).set("Authorization", organizer.authorization);
  return res.body.data;
}

async function getTicket(id: string, owner = buyer): Promise<TicketDTO> {
  const res = await request(app)
    .get(`/api/tickets/${id}`)
    .set("Authorization", owner.authorization);
  return res.body.data;
}

/** Buys tickets for a new event, and returns them in the order of their seats. */
async function buyTickets({ count = 1, startsInDays = SOON } = {}) {
  const event = await createEventOnSale(organizer.id, startsInDays);
  await payForBooking(
    await holdSeats(buyer.authorization, event.id, event.seatIds.slice(0, count)),
  );
  const res = await request(app).get("/api/tickets").set("Authorization", buyer.authorization);
  const tickets = (res.body.data as TicketDTO[]).filter((ticket) => ticket.event.id === event.id);
  return { eventId: event.id, tickets };
}

function share(ticketId: string) {
  return request(app)
    .post(`/api/tickets/${ticketId}/share`)
    .set("Authorization", buyer.authorization);
}

async function createLink(ticketId: string): Promise<string> {
  const { url } = (await share(ticketId)).body.data;
  return new URL(url).hash.slice(1);
}

function claim(token: string) {
  return request(app)
    .post("/api/ticket-claims")
    .set("Authorization", friend.authorization)
    .send({ token });
}

function countCheckIns(ticketId: string): Promise<number> {
  return prisma.ticketHistoryEntry.count({ where: { ticketId, change: "CHECKED_IN" } });
}

beforeAll(async () => {
  assertTestDatabaseSafety();
  await deleteAccounts(TEST_PREFIX);
  organizer = await createAccount(TEST_PREFIX, "ORGANIZER");
  buyer = await createAccount(TEST_PREFIX, "BUYER");
  friend = await createAccount(TEST_PREFIX, "BUYER");
}, 30_000);

afterAll(() => deleteAccounts(TEST_PREFIX), 30_000);

describe("checking in", { timeout: 60_000 }, () => {
  it("lets a person in, and counts them", async () => {
    const { eventId, tickets } = await buyTickets({ count: 2 });
    expect(await getProgress(eventId)).toMatchObject({ ticketCount: 2, checkedInCount: 0 });

    const res = await checkIn(eventId, tickets[0].qrCode);

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ section: "Main", rowLabel: "A", number: 1 });
    expect((await getTicket(tickets[0].id)).checkedInAt).toBe(res.body.data.checkedInAt);
    expect((await getTicket(tickets[1].id)).checkedInAt).toBeNull();
    expect(await getProgress(eventId)).toMatchObject({ ticketCount: 2, checkedInCount: 1 });
    expect(await countCheckIns(tickets[0].id)).toBe(1);
  });

  it("also works with the code to type", async () => {
    const { eventId, tickets } = await buyTickets();
    const typed = tickets[0].manualCode.toLowerCase().replace(/(.{4})/g, "$1 ");

    expect((await checkIn(eventId, typed)).status).toBe(201);
    expect((await checkIn(eventId, tickets[0].qrCode)).body.error.code).toBe("TICKET_USED");
  });

  it("lets one person in when 5 doors scan the same ticket at once", async () => {
    const { eventId, tickets } = await buyTickets();

    const answers = await Promise.all(
      Array.from({ length: 5 }, () => checkIn(eventId, tickets[0].qrCode)),
    );

    const accepted = answers.filter((res) => res.status === 201);
    const refused = answers.filter((res) => res.status === 409);
    expect([accepted.length, refused.length]).toEqual([1, 4]);
    for (const res of refused) {
      expect(res.body.error).toMatchObject({ code: "TICKET_USED", details: accepted[0].body.data });
    }
    expect(await countCheckIns(tickets[0].id)).toBe(1);
  });

  it("gives the same answer when the app repeats a scan", async () => {
    const { eventId, tickets } = await buyTickets();
    const checkInId = randomUUID();

    const first = await checkIn(eventId, tickets[0].qrCode, checkInId);
    const second = await checkIn(eventId, tickets[0].qrCode, checkInId);

    expect([first.status, second.status]).toEqual([201, 201]);
    expect(second.body.data).toEqual(first.body.data);
    expect(await countCheckIns(tickets[0].id)).toBe(1);
  });

  it("refuses the codes from before a friend got the ticket", async () => {
    const { eventId, tickets } = await buyTickets();
    const [old] = tickets;
    expect((await claim(await createLink(old.id))).status).toBe(200);

    for (const code of [old.qrCode, old.manualCode]) {
      const res = await checkIn(eventId, code);
      expect([res.status, res.body.error.code]).toEqual([409, "TICKET_OUTDATED"]);
    }
    const { qrCode } = await getTicket(old.id, friend);
    expect((await checkIn(eventId, qrCode)).status).toBe(201);
  });

  it("refuses a ticket that was returned and sold", async () => {
    const { eventId, tickets } = await buyTickets();
    await prisma.ticket.update({ where: { id: tickets[0].id }, data: { status: "RETURNED" } });

    const res = await checkIn(eventId, tickets[0].qrCode);
    expect([res.status, res.body.error.code]).toEqual([409, "TICKET_RETURNED"]);
  });

  it("refuses codes that we did not make, and tickets for another event", async () => {
    const { eventId, tickets } = await buyTickets();
    const other = await buyTickets();
    const forged = `${tickets[0].id}.1.${"A".repeat(43)}`;

    for (const code of ["hello", forged, other.tickets[0].manualCode]) {
      const res = await checkIn(eventId, code);
      expect([res.status, res.body.error.code]).toEqual([422, "TICKET_INVALID"]);
    }
    const res = await checkIn(eventId, other.tickets[0].qrCode);
    expect([res.status, res.body.error.code]).toEqual([409, "TICKET_FOR_OTHER_EVENT"]);
  });

  it("opens 24 hours before the event", async () => {
    const { eventId, tickets } = await buyTickets({ startsInDays: 1.1 });

    const res = await checkIn(eventId, tickets[0].qrCode);

    expect([res.status, res.body.error.code]).toEqual([403, "CHECK_IN_NOT_OPEN"]);
    expect((await getTicket(tickets[0].id)).checkedInAt).toBeNull();
  });

  it("is only for the organizer of the event", async () => {
    const { eventId, tickets } = await buyTickets();
    const { qrCode } = tickets[0];
    const otherOrganizer = await createAccount(TEST_PREFIX, "ORGANIZER");

    expect((await checkIn(eventId, qrCode, randomUUID(), otherOrganizer)).status).toBe(404);
    expect((await checkIn(eventId, qrCode, randomUUID(), buyer)).status).toBe(403);
    expect((await request(app).get(pathOf(eventId))).status).toBe(401);
  });
});

describe("a used ticket", { timeout: 60_000 }, () => {
  it("can no longer be given to a friend", async () => {
    const { eventId, tickets } = await buyTickets();
    const token = await createLink(tickets[0].id);
    expect((await checkIn(eventId, tickets[0].qrCode)).status).toBe(201);

    expect((await claim(token)).body.error.code).toBe("TICKET_USED");
    expect((await share(tickets[0].id)).body.error.code).toBe("TICKET_USED");
    expect((await getTicket(tickets[0].id)).share).toBeNull();
  });

  it("belongs to one person, also if a friend claims it during the scan", async () => {
    for (let round = 0; round < 5; round += 1) {
      const { eventId, tickets } = await buyTickets();
      const token = await createLink(tickets[0].id);

      const [scan, claimed] = await Promise.all([
        checkIn(eventId, tickets[0].qrCode),
        claim(token),
      ]);

      if (scan.status === 201) expect(claimed.body.error.code).toBe("TICKET_USED");
      else {
        expect(scan.body.error.code).toBe("TICKET_OUTDATED");
        expect(claimed.status).toBe(200);
      }
    }
  });
});
