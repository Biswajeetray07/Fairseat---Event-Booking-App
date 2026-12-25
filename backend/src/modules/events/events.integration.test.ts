import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import app from "../../app.js";
import type { Role } from "../../generated/prisma/client.js";
import { signAccessToken } from "../../lib/jwt.js";
import { prisma } from "../../lib/prisma.js";
import { cache } from "../../service/cache/cache.service.js";
import { assertTestDatabaseSafety } from "../../test/assert-test-database.js";
import { MAX_OPEN_EVENTS } from "./events.service.js";

// The real app and a real PostgreSQL database. Nothing is mocked.

const TEST_PREFIX = "integ-events-";
const DAY = 24 * 60 * 60 * 1000;
const OWN_EVENTS = "/api/organizer/events";

let organizer: string;
let otherOrganizer: string;
let buyer: string;

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Creates an account and returns its Authorization header. */
async function createAccount(role: Role): Promise<string> {
  return (await createUser(role)).authorization;
}

async function createUser(role: Role): Promise<{ id: string; authorization: string }> {
  const user = await prisma.user.create({
    data: {
      email: `${TEST_PREFIX}${randomUUID()}@test.local`,
      passwordHash: "not-used",
      isEmailVerified: true,
      role,
    },
  });
  return { id: user.id, authorization: `Bearer ${signAccessToken({ userId: user.id })}` };
}

function daysFromNow(days: number): string {
  return new Date(Date.now() + days * DAY).toISOString();
}

/** Valid details for a new event with 10 seats. */
function eventInput(overrides: Record<string, unknown> = {}) {
  return {
    title: "Mumbai Nights",
    category: "CONCERT",
    venue: "Harbour Arena",
    city: "Mumbai",
    startsAt: daysFromNow(30),
    salesOpenAt: daysFromNow(1),
    layout: {
      priceTiers: [
        { name: "Gold", price: 300_000 },
        { name: "Silver", price: 150_000 },
      ],
      sections: [
        { name: "Front", tier: "Gold", rows: 1, seatsPerRow: 4 },
        { name: "Back", tier: "Silver", rows: 2, seatsPerRow: 3 },
      ],
    },
    ...overrides,
  };
}

function postEvent(authorization: string, input: Record<string, unknown> = eventInput()) {
  return request(app).post(OWN_EVENTS).set("Authorization", authorization).send(input);
}

async function createDraft(overrides?: Record<string, unknown>): Promise<string> {
  const res = await postEvent(organizer, eventInput(overrides));
  expect(res.status).toBe(201);
  return res.body.data.id as string;
}

function publish(id: string, authorization = organizer) {
  return request(app).post(`${OWN_EVENTS}/${id}/publish`).set("Authorization", authorization);
}

function patch(id: string, changes: Record<string, unknown>, authorization = organizer) {
  return request(app)
    .patch(`${OWN_EVENTS}/${id}`)
    .set("Authorization", authorization)
    .send(changes);
}

async function deleteTestData(): Promise<void> {
  const email = { startsWith: TEST_PREFIX };
  // Also deletes their price tiers and seats
  await prisma.event.deleteMany({ where: { organizer: { email } } });
  await prisma.user.deleteMany({ where: { email } });
}

beforeAll(async () => {
  assertTestDatabaseSafety();
  await deleteTestData();
  organizer = await createAccount("ORGANIZER");
  otherOrganizer = await createAccount("ORGANIZER");
  buyer = await createAccount("BUYER");
}, 30_000);

afterAll(deleteTestData, 30_000);

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("creating an event", { timeout: 30_000 }, () => {
  it("saves a draft with every seat and its price", async () => {
    const res = await postEvent(organizer);

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      title: "Mumbai Nights",
      status: "DRAFT",
      ticketLimit: 5,
      seatCount: 10,
      startingPrice: 150_000,
      currency: "INR",
    });

    const frontSeats = await prisma.seat.findMany({
      where: { eventId: res.body.data.id, section: "Front" },
      include: { tier: true },
      orderBy: { id: "asc" },
    });
    expect(frontSeats.map((seat) => `${seat.rowLabel}${seat.number}`)).toEqual([
      "A1",
      "A2",
      "A3",
      "A4",
    ]);
    expect(frontSeats.every((seat) => seat.tier.price === 300_000)).toBe(true);
  });

  it("saves the largest allowed event", async () => {
    const id = await createDraft({
      layout: {
        priceTiers: [{ name: "All", price: 100_000 }],
        sections: [{ name: "Floor", tier: "All", rows: 50, seatsPerRow: 100 }],
      },
    });

    expect(await prisma.seat.count({ where: { eventId: id } })).toBe(5000);
  });

  it("remembers the time zone of the venue, and uses India's without one", async () => {
    const abroad = await postEvent(organizer, eventInput({ timeZone: "Europe/London" }));
    const atHome = await postEvent(organizer);

    expect(abroad.body.data.timeZone).toBe("Europe/London");
    expect(atHome.body.data.timeZone).toBe("Asia/Kolkata");
  });

  it("stops at 100 drafts and upcoming events, also for requests at the same moment", async () => {
    const { id: organizerId, authorization } = await createUser("ORGANIZER");
    const upcoming = { organizerId, category: "FEST" as const, venue: "Hall", city: "Pune" };
    await prisma.event.createMany({
      data: Array.from({ length: MAX_OPEN_EVENTS - 1 }, (_, index) => ({
        ...upcoming,
        title: `Event ${index}`,
        startsAt: daysFromNow(9),
        salesOpenAt: daysFromNow(1),
      })),
    });

    const answers = await Promise.all([1, 2, 3].map(() => postEvent(authorization)));

    expect(answers.map((res) => res.status).sort()).toEqual([201, 422, 422]);
    expect(answers.find((res) => res.status === 422)?.body.error.code).toBe("EVENT_LIMIT");

    // An event that is over makes room for a new one
    const past = await prisma.event.findFirstOrThrow({ where: { organizerId, title: "Event 0" } });
    await prisma.event.update({
      where: { id: past.id },
      data: { status: "PUBLISHED", startsAt: daysFromNow(-1) },
    });
    expect((await postEvent(authorization)).status).toBe(201);
  });

  it("is only for signed-in organizers", async () => {
    expect((await request(app).post(OWN_EVENTS).send(eventInput())).status).toBe(401);
    expect((await postEvent(buyer)).status).toBe(403);
  });

  it.each([
    [
      "sales that open after the start",
      { startsAt: daysFromNow(1), salesOpenAt: daysFromNow(2) },
      "salesOpenAt",
    ],
    ["a time without a time zone", { startsAt: "2030-01-01T19:00:00" }, "startsAt"],
    ["a time zone that does not exist", { timeZone: "Asia/Nowhere" }, "timeZone"],
    ["an offset in place of a time zone", { timeZone: "+05:30" }, "timeZone"],
    [
      "a section with an unknown price tier",
      {
        layout: {
          priceTiers: [{ name: "Gold", price: 300_000 }],
          sections: [{ name: "Front", tier: "Bronze", rows: 1, seatsPerRow: 1 }],
        },
      },
      "layout.sections.0.tier",
    ],
    [
      "too many seats",
      {
        layout: {
          priceTiers: [{ name: "Gold", price: 300_000 }],
          sections: [
            { name: "Front", tier: "Gold", rows: 50, seatsPerRow: 100 },
            { name: "Back", tier: "Gold", rows: 1, seatsPerRow: 1 },
          ],
        },
      },
      "layout.sections",
    ],
  ])("refuses %s", async (_label, overrides, field) => {
    const res = await postEvent(organizer, eventInput(overrides));

    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual([{ field, message: expect.any(String) }]);
  });
});

describe("editing and publishing", { timeout: 30_000 }, () => {
  it("replaces the seats of a draft when it gets a new layout", async () => {
    const id = await createDraft();

    const res = await patch(id, {
      title: "Mumbai Nights 2",
      layout: {
        priceTiers: [{ name: "Gold", price: 200_000 }],
        sections: [{ name: "Front", tier: "Gold", rows: 1, seatsPerRow: 3 }],
      },
    });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      title: "Mumbai Nights 2",
      city: "Mumbai",
      seatCount: 3,
      startingPrice: 200_000,
    });
  });

  it("checks a changed date against the date that stays the same", async () => {
    const id = await createDraft();

    const res = await patch(id, { salesOpenAt: daysFromNow(31) });

    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe("salesOpenAt");
  });

  it("hides a draft from everyone except its organizer", async () => {
    const id = await createDraft();

    expect((await request(app).get(`/api/events/${id}`)).status).toBe(404);
    expect((await patch(id, { title: "Stolen" }, otherOrganizer)).status).toBe(404);
    expect((await publish(id, otherOrganizer)).status).toBe(404);

    const own = await request(app).get(`${OWN_EVENTS}/${id}`).set("Authorization", organizer);
    expect(own.body.data).toMatchObject({ title: "Mumbai Nights", status: "DRAFT" });
  });

  it("shows a published event to everyone and refuses further changes", async () => {
    const id = await createDraft();

    expect((await publish(id)).status).toBe(200);
    // Publishing again has no extra effect
    expect((await publish(id)).body.data.status).toBe("PUBLISHED");

    const shown = await request(app).get(`/api/events/${id}`);
    expect(shown.status).toBe(200);
    expect(shown.body.data).toMatchObject({ seatCount: 10, salesPaused: false });
    // This organizer has not set a name
    expect(shown.body.data.organizerName).toBeNull();

    const edited = await patch(id, { title: "Too late" });
    expect(edited.status).toBe(409);
    expect(edited.body.error.code).toBe("EVENT_PUBLISHED");
  });

  it("deletes a draft with its seats, but only for its organizer", async () => {
    const id = await createDraft();
    const remove = (authorization: string) =>
      request(app).delete(`${OWN_EVENTS}/${id}`).set("Authorization", authorization);

    expect((await remove(otherOrganizer)).status).toBe(404);
    expect((await remove(organizer)).status).toBe(200);

    expect(await prisma.seat.count({ where: { eventId: id } })).toBe(0);
    expect((await remove(organizer)).status).toBe(404);
  });

  it("never deletes a published event", async () => {
    const id = await createDraft();
    await publish(id);

    const res = await request(app).delete(`${OWN_EVENTS}/${id}`).set("Authorization", organizer);

    expect([res.status, res.body.error.code]).toEqual([409, "EVENT_PUBLISHED"]);
    expect((await request(app).get(`/api/events/${id}`)).status).toBe(200);
  });

  it("refuses to publish an event that has already started", async () => {
    const id = await createDraft({ startsAt: daysFromNow(-1), salesOpenAt: daysFromNow(-2) });

    expect((await publish(id)).status).toBe(400);
  });
});

describe("browsing events", { timeout: 60_000 }, () => {
  it("lists published events page by page, soonest first", async () => {
    const later = await createDraft({ startsAt: daysFromNow(12) });
    const sooner = await createDraft({ startsAt: daysFromNow(11) });
    const draft = await createDraft({ startsAt: daysFromNow(10) });
    await publish(later);
    await publish(sooner);

    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const res = await request(app)
        .get("/api/events")
        .query({ limit: 1, ...(cursor && { cursor }) });
      expect(res.status).toBe(200);
      expect(res.body.data.events.length).toBeLessThanOrEqual(1);
      seen.push(...res.body.data.events.map((event: { id: string }) => event.id));
      cursor = res.body.data.nextCursor;
    } while (cursor);

    expect(seen.filter((id) => id === later || id === sooner)).toEqual([sooner, later]);
    expect(seen).not.toContain(draft);
  });

  it("refuses a page size that is too large", async () => {
    expect((await request(app).get("/api/events").query({ limit: 1000 })).status).toBe(400);
  });
});

describe("saved answers", { timeout: 60_000 }, () => {
  beforeAll(() => vi.waitFor(() => expect(cache.isReady()).toBe(true), { timeout: 5000 }));

  it("shows a newly published event in a list that was already saved", async () => {
    const word = `new${randomUUID().slice(0, 8)}`;
    const search = async (q: string) => {
      const res = await request(app).get("/api/events").query({ q });
      return res.body.data.events.map((event: { title: string }) => event.title);
    };
    await publish(await createDraft({ title: `${word} one`, startsAt: daysFromNow(3) }));
    expect(await search(word)).toEqual([`${word} one`]);

    // Straight into the database, so the app does not know about it and shows the saved list
    await prisma.event.updateMany({
      where: { title: `${word} one` },
      data: { title: `${word} renamed` },
    });
    expect(await search(` ${word.toUpperCase()} `)).toEqual([`${word} one`]);

    await publish(await createDraft({ title: `${word} two`, startsAt: daysFromNow(4) }));
    expect(await search(word)).toEqual([`${word} renamed`, `${word} two`]);
  });

  it("does not remember that an event was still a draft", async () => {
    const id = await createDraft();
    expect((await request(app).get(`/api/events/${id}`)).status).toBe(404);
    await publish(id);

    expect((await request(app).get(`/api/events/${id}`)).status).toBe(200);
  });
});

describe("searching events", { timeout: 60_000 }, () => {
  // Part of every title, so events from other tests never show up in the results
  const tag = `tag${randomUUID().slice(0, 8)}`;
  const jazz = `${tag} Jazz 100% Live`;
  const comedy = `${tag} Comedy 100 Laughs`;
  const derby = `${tag} Derby`;

  function search(query: Record<string, unknown>) {
    return request(app).get("/api/events").query(query);
  }

  async function titlesFor(query: Record<string, unknown>): Promise<string[]> {
    const res = await search(query);
    expect(res.status).toBe(200);
    return res.body.data.events.map((event: { title: string }) => event.title);
  }

  beforeAll(async () => {
    const events = [
      { title: jazz, venue: "Blue Hall", city: "Pune", startsAt: daysFromNow(5) },
      {
        title: comedy,
        category: "COMEDY",
        venue: "Laugh House",
        city: "Mumbai",
        startsAt: daysFromNow(6),
      },
      {
        title: derby,
        category: "SPORTS",
        venue: "Blue Stadium",
        city: "Mumbai",
        startsAt: daysFromNow(40),
      },
    ];
    for (const event of events) {
      expect((await publish(await createDraft(event))).status).toBe(200);
    }
    await createDraft({ title: `${tag} Secret draft` });
  }, 60_000);

  it("finds words in the title, venue and city, in any case and order", async () => {
    expect(await titlesFor({ q: tag })).toEqual([jazz, comedy, derby]);
    expect(await titlesFor({ q: `  JAZZ   ${tag} ` })).toEqual([jazz]);
    expect(await titlesFor({ q: `blue ${tag}` })).toEqual([jazz, derby]);
    expect(await titlesFor({ q: `mumbai ${tag} blue` })).toEqual([derby]);
    expect(await titlesFor({ q: `${tag} opera` })).toEqual([]);
  });

  it("treats % and _ as ordinary characters", async () => {
    expect(await titlesFor({ q: `${tag} 100%` })).toEqual([jazz]);
    expect(await titlesFor({ q: `${tag} d_rby` })).toEqual([]);
  });

  it("combines words with a category and a date", async () => {
    expect(await titlesFor({ q: tag, category: "SPORTS" })).toEqual([derby]);
    expect(await titlesFor({ q: tag, before: daysFromNow(30) })).toEqual([jazz, comedy]);
    expect(await titlesFor({ q: tag, before: daysFromNow(30), category: "SPORTS" })).toEqual([]);
  });

  it("keeps to the search on the next page", async () => {
    const first = await search({ q: `${tag} mumbai`, limit: 1 });
    expect(first.body.data.events[0].title).toBe(comedy);

    const { nextCursor } = first.body.data;
    const second = await search({ q: `${tag} mumbai`, limit: 1, cursor: nextCursor });
    expect(second.body.data.events[0].title).toBe(derby);
    expect(second.body.data.nextCursor).toBeNull();
  });

  it("shows events that start at the same moment exactly once", async () => {
    const word = `tie${randomUUID().slice(0, 8)}`;
    const startsAt = daysFromNow(20);
    const ids: string[] = [];
    for (const number of [1, 2, 3]) {
      const id = await createDraft({ title: `${word} ${number}`, startsAt });
      expect((await publish(id)).status).toBe(200);
      ids.push(id);
    }

    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const res = await search({ q: word, limit: 1, ...(cursor && { cursor }) });
      expect(res.status).toBe(200);
      seen.push(...res.body.data.events.map((event: { id: string }) => event.id));
      cursor = res.body.data.nextCursor;
    } while (cursor && seen.length < 10);

    expect(seen).toEqual(ids.toSorted());
  });

  it.each([
    ["an unknown category", { category: "OPERA" }, "category"],
    ["a date without a time zone", { before: "2030-01-01T19:00:00" }, "before"],
    ["a search that is too long", { q: "a".repeat(101) }, "q"],
    ["a cursor we did not create", { cursor: "somewhere" }, "cursor.startsAt"],
  ])("refuses %s", async (_label, query, field) => {
    const res = await search(query);

    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe(field);
  });
});
