import { createHash } from "node:crypto";
import type { Redis } from "ioredis";
import { env } from "../../config/env.js";
import { RateLimiter, type Refusal } from "../../lib/rate-limiter.js";
import { connectRedis } from "../../lib/redis.js";

// Counts requests in Redis, so a limit is the same no matter how many API servers there are.
// While Redis is away, every server counts for itself. The limits are then looser, but never off.

export interface RateLimit {
  /** Every limit needs its own name. */
  name: string;
  max: number;
  windowMs: number;
}

/** Redis normally answers within a millisecond. After this, we use our own count. */
const COMMAND_TIMEOUT_MS = 250;

// One script, so a crash can never leave a count behind that does not expire
const COUNT_REQUEST = `
  local count = redis.call("INCR", KEYS[1])
  if count == 1 then redis.call("PEXPIRE", KEYS[1], ARGV[1]) end
  return { count, redis.call("PTTL", KEYS[1]) }
`;

export class RateLimitService {
  private readonly redis: Redis | null;
  private readonly ownCounts = new Map<string, RateLimiter>();

  /** Without an address, this server only counts for itself. */
  constructor(url: string | undefined) {
    this.redis = url
      ? connectRedis(url, "rate limits", {
          keyPrefix: "limit:",
          commandTimeout: COMMAND_TIMEOUT_MS,
          // While Redis is away, fail at once instead of waiting for it to come back
          enableOfflineQueue: false,
          maxRetriesPerRequest: 0,
        })
      : null;
  }

  isReady(): boolean {
    return this.redis?.status === "ready";
  }

  /** Counts one request. Returns null if it is allowed, or how long to wait if it is not. */
  async hit(limit: RateLimit, key: string): Promise<Refusal | null> {
    // Also counted here while Redis works, so nobody starts at zero when it stops
    const ownAnswer = this.ownCount(limit).hit(key);
    if (!this.redis) return ownAnswer;

    try {
      // Keys can contain an email address, which has no business in Redis
      const redisKey = `${limit.name}:${createHash("sha256").update(key).digest("hex")}`;
      const [count, retryAfterMs] = (await this.redis.eval(
        COUNT_REQUEST,
        1,
        redisKey,
        limit.windowMs,
      )) as [number, number];
      return count > limit.max ? { retryAfterMs } : null;
    } catch {
      return ownAnswer;
    }
  }

  /** Forgets this server's own counts. Only for tests. */
  resetOwnCounts(): void {
    this.ownCounts.clear();
  }

  close(): void {
    this.redis?.disconnect();
  }

  private ownCount({ name, max, windowMs }: RateLimit): RateLimiter {
    let limiter = this.ownCounts.get(name);
    if (!limiter) {
      limiter = new RateLimiter(max, windowMs);
      this.ownCounts.set(name, limiter);
    }
    return limiter;
  }
}

export const rateLimits = new RateLimitService(env.REDIS_URL);
