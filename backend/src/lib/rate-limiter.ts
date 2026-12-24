interface Window {
  count: number;
  resetsAt: number;
}

/**
 * Counts requests per key in fixed time windows. The counts live in this process's memory,
 * so with several API servers each one counts separately. Move them to Redis then.
 */
export class RateLimiter {
  private readonly windows = new Map<string, Window>();
  private nextCleanupAt = 0;

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  /** Counts one request. Returns null if it is allowed, or how long to wait if it is not. */
  hit(key: string): { retryAfterMs: number } | null {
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

  reset(): void {
    this.windows.clear();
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
