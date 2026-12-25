import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { env } from "../../config/env.js";
import { CacheService } from "./cache.service.js";

// A real Redis, started with "npm run services:up".

const cache = new CacheService(env.REDIS_URL);
const shortCache = new CacheService(env.REDIS_URL, 1);

/** Every test uses its own group, so they never see each other's answers. */
const newGroup = () => `test-${randomUUID()}`;

beforeAll(async () => {
  await vi.waitFor(
    () => {
      const isRunning = cache.isReady() && shortCache.isReady();
      expect(isRunning, 'Redis is not running. Start it with "npm run services:up".').toBe(true);
    },
    { timeout: 5000 },
  );
});

afterAll(() => {
  cache.close();
  shortCache.close();
});

describe("the cache", () => {
  it("creates an answer once and then returns the saved one", async () => {
    const group = newGroup();
    const create = vi.fn().mockResolvedValue({ price: 100 });

    expect(await cache.getOrCreate(group, "a", create)).toBe('{"price":100}');
    expect(await cache.getOrCreate(group, "a", create)).toBe('{"price":100}');
    expect(create).toHaveBeenCalledTimes(1);

    await cache.getOrCreate(group, "b", create);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("creates an answer once when many requests need it at the same moment", async () => {
    const group = newGroup();
    const create = vi.fn(async () => {
      await sleep(100);
      return "answer";
    });

    const answers = await Promise.all(
      Array.from({ length: 50 }, () => cache.getOrCreate(group, "a", create)),
    );

    expect(new Set(answers)).toEqual(new Set(['"answer"']));
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("forgets every answer in a group when it is cleared", async () => {
    const [group, otherGroup] = [newGroup(), newGroup()];
    await cache.getOrCreate(group, "a", async () => "old");
    await cache.getOrCreate(group, "b", async () => "old");
    await cache.getOrCreate(otherGroup, "a", async () => "old");

    await cache.clear(group);

    expect(await cache.getOrCreate(group, "a", async () => "new")).toBe('"new"');
    expect(await cache.getOrCreate(group, "b", async () => "new")).toBe('"new"');
    expect(await cache.getOrCreate(otherGroup, "a", async () => "new")).toBe('"old"');
  });

  it("never shows data that was read before a change but saved after it", async () => {
    const group = newGroup();
    let finishReading = (_data: string): void => undefined;
    const create = vi.fn(() => new Promise<string>((resolve) => (finishReading = resolve)));

    const slowRequest = cache.getOrCreate(group, "a", create);
    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    await cache.clear(group);
    finishReading("old");
    await slowRequest;

    expect(await cache.getOrCreate(group, "a", async () => "new")).toBe('"new"');
  });

  it("does not save a failure", async () => {
    const group = newGroup();
    const failure = cache.getOrCreate(group, "a", () => Promise.reject(new Error("Not found")));

    await expect(failure).rejects.toThrow("Not found");
    expect(await cache.getOrCreate(group, "a", async () => "found")).toBe('"found"');
  });

  it("creates the answer again once it has expired", async () => {
    const group = newGroup();
    await shortCache.getOrCreate(group, "a", async () => "old");
    await sleep(1200);

    expect(await shortCache.getOrCreate(group, "a", async () => "new")).toBe('"new"');
  });
});

describe("without Redis", () => {
  it.each([
    ["when none is set up", undefined],
    ["when it cannot be reached", "redis://127.0.0.1:1"],
  ])("still answers %s", async (_label, url) => {
    const withoutRedis = new CacheService(url);
    const create = vi.fn().mockResolvedValue("answer");

    expect(await withoutRedis.getOrCreate("group", "a", create)).toBe('"answer"');
    expect(await withoutRedis.getOrCreate("group", "a", create)).toBe('"answer"');
    expect(create).toHaveBeenCalledTimes(2);
    await expect(withoutRedis.clear("group")).resolves.toBeUndefined();

    withoutRedis.close();
  });
});
