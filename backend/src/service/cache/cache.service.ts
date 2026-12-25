import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { env } from "../../config/env.js";
import { logger } from "../../lib/logger.js";
import { cacheRequests } from "../../lib/metrics.js";

// Keeps finished answers in Redis for a short time, so popular pages are not built again for
// every visitor. Everything here is a copy: without Redis the app still works, only slower.
// Never use it to decide who gets a seat.

/** The longest an old answer can be shown if clearing it failed. */
const DEFAULT_LIFETIME_SECONDS = 30;
/** Longer than any answer lives, so an old version can never be used again. */
const VERSION_LIFETIME_SECONDS = 24 * 60 * 60;
/** Redis normally answers within a millisecond. After this, asking PostgreSQL is better. */
const COMMAND_TIMEOUT_MS = 250;

function connect(url: string): Redis {
  const redis = new Redis(url, {
    keyPrefix: "cache:",
    commandTimeout: COMMAND_TIMEOUT_MS,
    // While Redis is away, fail at once instead of waiting for it to come back
    enableOfflineQueue: false,
    maxRetriesPerRequest: 0,
  });

  // It keeps trying to connect, so only the first failure in a row is logged
  let isDown = false;
  redis.on("error", (err: Error) => {
    if (!isDown) logger.warn({ err }, "Redis cannot be reached, so nothing is cached for now");
    isDown = true;
  });
  redis.on("ready", () => {
    if (isDown) logger.info("Redis is back");
    isDown = false;
  });
  return redis;
}

export class CacheService {
  private readonly redis: Redis | null;
  private readonly inProgress = new Map<string, Promise<string>>();

  /** Without an address, every answer is simply created again. */
  constructor(
    url: string | undefined,
    private readonly lifetimeSeconds = DEFAULT_LIFETIME_SECONDS,
  ) {
    this.redis = url ? connect(url) : null;
  }

  isReady(): boolean {
    return this.redis?.status === "ready";
  }

  /**
   * Returns the saved answer as JSON, or creates and saves it. Answers in the same group can be
   * cleared together. If many requests need the same missing answer, only one creates it.
   */
  async getOrCreate(group: string, name: string, create: () => Promise<unknown>): Promise<string> {
    let key: string | null = null;

    if (this.redis) {
      try {
        const versionedKey = await this.findKey(this.redis, group, name);
        const saved = await this.redis.get(versionedKey);
        cacheRequests.inc({ result: saved === null ? "miss" : "hit" });
        if (saved !== null) return saved;
        key = versionedKey;
      } catch {
        cacheRequests.inc({ result: "unavailable" });
      }
    }

    // The version is part of the key, so nobody waits for an answer from before a change
    const id = key ?? `${group}:${name}`;
    const running = this.inProgress.get(id);
    if (running) return running;

    const creation = this.createAndSave(key, create).finally(() => this.inProgress.delete(id));
    this.inProgress.set(id, creation);
    return creation;
  }

  /**
   * Call this after the change is saved in the database. It gives the group a new version, and
   * the old answers are never looked at again. Deleting them would not be enough: a request that
   * read the old data a moment ago could still save it afterwards.
   */
  async clear(group: string): Promise<void> {
    if (!this.redis) return;
    try {
      await this.redis.set(`version:${group}`, randomUUID(), "EX", VERSION_LIFETIME_SECONDS);
    } catch (err) {
      logger.warn(
        { err, group },
        "Old answers could not be cleared, so they stay until they expire",
      );
    }
  }

  close(): void {
    this.redis?.disconnect();
  }

  private async findKey(redis: Redis, group: string, name: string): Promise<string> {
    const version = (await redis.get(`version:${group}`)) ?? "first";
    return `answer:${group}:${version}:${name}`;
  }

  private async createAndSave(key: string | null, create: () => Promise<unknown>): Promise<string> {
    const json = JSON.stringify(await create());
    if (key !== null) {
      // The answer is already here, so a failure to save it must not fail the request
      await this.redis?.set(key, json, "EX", this.lifetimeSeconds).catch(() => undefined);
    }
    return json;
  }
}

export const cache = new CacheService(env.REDIS_URL);
