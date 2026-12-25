interface Window {
  count: number;
  resetsAt: number;
}

/** Set when a request is over the limit. */
export interface Refusal {
  retryAfterMs: number;
}

/**
 * Counts requests per key in fixed time windows, in this process's memory. The rate limit service
 * uses it while Redis is away.
 */
export class RateLimiter {
  private readonly windows = new Map<string, Window>();
  private nextCleanupAt = 0;

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  /** Counts one request. Returns null if it is allowed, or how long to wait if it is not. */
  hit(key: string): Refusal | null {
    const now = Date.now();
    this.removeExpired(now);

    const current = this.windows.get(key);
    if (!current || current.resetsAt <= now) {
      this.windows.set(key, { count: 1, resetsAt: now + this.windowMs });
      return null;
    }

    current.count += 1;
    return current.count > this.max ? { retryAfterMs: current.resetsAt - now } : null;
  }

  /** Runs at most once per window, so old keys do not fill up the memory. */
  private removeExpired(now: number): void {
    if (now < this.nextCleanupAt) return;
    this.nextCleanupAt = now + this.windowMs;
    for (const [key, window] of this.windows) {
      if (window.resetsAt <= now) this.windows.delete(key);
    }
  }
}
