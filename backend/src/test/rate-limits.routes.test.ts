import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import app from "../app.js";
import { signAccessToken } from "../lib/jwt.js";
import { userRepository } from "../modules/user/user.repository.js";
import { rateLimits } from "../service/rate-limit/rate-limit.service.js";

// The limits outside of signing in, over HTTP. No database is needed: the searches and the user
// are mocked, and every other request is refused before it gets that far.

vi.mock("../config/env.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../config/env.js")>();
  return {
    ...actual,
    env: { ...actual.env, RATE_LIMIT_ENABLED: true, REDIS_URL: undefined },
  };
});

vi.mock("../modules/events/events.service.js", () => ({
  eventsService: { listUpcoming: vi.fn(() => Promise.resolve('{"events":[],"nextCursor":null}')) },
}));

const EVENT_ID = "00000000-0000-4000-8000-000000000001";
const tokenOf = (userId: string) => `Bearer ${signAccessToken({ userId })}`;

/** Sends the same request again and again, and returns how many had each status. */
async function repeat(times: number, send: () => request.Test): Promise<Record<number, number>> {
  const counts: Record<number, number> = {};
  for (let count = 0; count < times; count += 1) {
    const { status } = await send();
    counts[status] = (counts[status] ?? 0) + 1;
  }
  return counts;
}

beforeEach(() => {
  rateLimits.resetOwnCounts();
  vi.spyOn(userRepository, "findById").mockImplementation((id) =>
    Promise.resolve({
      id,
      email: "someone@example.com",
      name: null,
      role: "ORGANIZER" as const,
      tokenVersion: 0,
      createdAt: new Date(),
    }),
  );
});

describe("rate limits", { timeout: 30_000 }, () => {
  it("allows 120 searches a minute, and does not count browsing", async () => {
    expect(await repeat(130, () => request(app).get("/api/events"))).toEqual({ 200: 130 });
    expect(await repeat(125, () => request(app).get("/api/events?q=jazz"))).toEqual({
      200: 120,
      429: 5,
    });
    expect((await request(app).get("/api/events")).status).toBe(200);
  });

  it.each([
    ["holding seats", "post", `/api/events/${EVENT_ID}/holds`, 30],
    ["paying", "post", `/api/bookings/${EVENT_ID}/payment`, 30],
    ["claiming a ticket", "post", "/api/ticket-claims", 30],
    ["creating an event", "post", "/api/organizer/events", 60],
    ["uploading a poster", "post", `/api/organizer/events/${EVENT_ID}/poster/upload`, 30],
  ] as const)("limits %s for each person", async (_name, method, path, max) => {
    const send = (userId: string) => () =>
      request(app)[method](path).set("Authorization", tokenOf(userId)).send({});

    // Empty requests are refused with a 400, but they count
    expect(await repeat(max + 2, send("first"))).toEqual({ 400: max, 429: 2 });
    expect((await send("second")()).status).toBe(400);
  });
});
