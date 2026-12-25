import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { env } from "../../config/env.js";
import { RateLimitService } from "./rate-limit.service.js";

// A real Redis, started with "npm run services:up". Each service stands for one API server.

const MINUTE = 60_000;
const EMAIL = "someone@example.com";

const serverA = new RateLimitService(env.REDIS_URL);
const serverB = new RateLimitService(env.REDIS_URL);

/** Every test uses its own limit, so they never see each other's counts. */
const newLimit = (max: number, windowMs = MINUTE) => ({
  name: `test-${randomUUID()}`,
  max,
  windowMs,
});

beforeAll(async () => {
  await vi.waitFor(
    () => {
      const isRunning = serverA.isReady() && serverB.isReady();
      expect(isRunning, 'Redis is not running. Start it with "npm run services:up".').toBe(true);
    },
    { timeout: 5000 },
  );
});

afterAll(() => {
  serverA.close();
  serverB.close();
});

describe("rate limits shared by two servers", () => {
  it("allows the same number of requests as one server would", async () => {
    const limit = newLimit(4);
    for (const server of [serverA, serverB, serverA, serverB]) {
      expect(await server.hit(limit, EMAIL)).toBeNull();
    }

    for (const server of [serverA, serverB]) {
      const refusal = await server.hit(limit, EMAIL);
      expect(refusal?.retryAfterMs).toBeGreaterThan(0);
      expect(refusal?.retryAfterMs).toBeLessThanOrEqual(MINUTE);
    }
  });

  it("counts correctly when many requests arrive at once", async () => {
    const limit = newLimit(10);

    const answers = await Promise.all(
      Array.from({ length: 60 }, (_, index) => (index % 2 ? serverA : serverB).hit(limit, EMAIL)),
    );

    expect(answers.filter((answer) => answer === null)).toHaveLength(10);
  });

  it("counts every person and every limit separately", async () => {
    const [limit, otherLimit] = [newLimit(1), newLimit(1)];
    await serverA.hit(limit, EMAIL);

    expect(await serverB.hit(limit, EMAIL)).not.toBeNull();
    expect(await serverB.hit(limit, "someone.else@example.com")).toBeNull();
    expect(await serverB.hit(otherLimit, EMAIL)).toBeNull();
  });

  it("allows requests again once the time is over", async () => {
    const limit = newLimit(1, 300);
    await serverA.hit(limit, EMAIL);
    expect(await serverB.hit(limit, EMAIL)).not.toBeNull();

    await sleep(400);

    expect(await serverB.hit(limit, EMAIL)).toBeNull();
  });

  it("keeps no email address in Redis, and no count that never expires", async () => {
    const limit = newLimit(1);
    await serverA.hit(limit, EMAIL);

    const redis = new Redis(env.REDIS_URL ?? "");
    try {
      const keys = await redis.keys(`limit:${limit.name}:*`);
      expect(keys).toHaveLength(1);
      expect(keys[0]).not.toContain(EMAIL);
      expect(await redis.pttl(keys[0])).toBeGreaterThan(0);
    } finally {
      redis.disconnect();
    }
  });
});

describe("without Redis", () => {
  it.each([
    ["when none is set up", undefined],
    ["when it cannot be reached", "redis://127.0.0.1:1"],
  ])("still limits requests %s", async (_label, url) => {
    const server = new RateLimitService(url);
    const limit = newLimit(2);

    expect(await server.hit(limit, EMAIL)).toBeNull();
    expect(await server.hit(limit, EMAIL)).toBeNull();
    expect((await server.hit(limit, EMAIL))?.retryAfterMs).toBeGreaterThan(0);

    server.close();
  });

  it("goes on from its own count when Redis stops", async () => {
    const server = new RateLimitService(env.REDIS_URL);
    await vi.waitFor(() => expect(server.isReady()).toBe(true), { timeout: 5000 });
    const limit = newLimit(2);
    await server.hit(limit, EMAIL);
    await server.hit(limit, EMAIL);

    server.close();

    expect(await server.hit(limit, EMAIL)).not.toBeNull();
  });
});
