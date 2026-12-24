import type { Request, RequestHandler, Response } from "express";
import { env } from "../config/env.js";
import { TooManyRequestsError } from "../errors/app.error.js";
import { logger } from "../lib/logger.js";
import { RateLimiter } from "../lib/rate-limiter.js";

interface RateLimitOptions {
  /** Shown in the logs. */
  name: string;
  windowMs: number;
  max: number;
  /** Who the request is counted against. Null means the request is not counted. */
  key: (req: Request, res: Response) => string | null;
}

export type RateLimitMiddleware = RequestHandler & { limiter: RateLimiter };

export function rateLimit({ name, windowMs, max, key }: RateLimitOptions): RateLimitMiddleware {
  const limiter = new RateLimiter(max, windowMs);

  const handler: RequestHandler = (req, res, next) => {
    const id = env.RATE_LIMIT_ENABLED ? key(req, res) : null;
    const refused = id === null ? null : limiter.hit(id);
    if (!refused) {
      next();
      return;
    }

    // The key can contain an email address, so only the limit's name is logged
    logger.warn({ limit: name }, "Rate limit reached");
    next(
      new TooManyRequestsError(
        refused.retryAfterMs / 1000,
        "Too many requests. Please try again later.",
      ),
    );
  };

  return Object.assign(handler, { limiter });
}

/** Behind a proxy this is only correct when TRUST_PROXY is set. */
export function clientIp(req: Request): string {
  return req.ip ?? "unknown";
}

/** Reads a text field from the checked body. Only works after validate(). */
export function validatedBodyField(res: Response, field: string): string | null {
  const body = res.locals.validatedBody as Record<string, unknown> | undefined;
  const value = body?.[field];
  return typeof value === "string" ? value : null;
}

export function validatedEmail(res: Response): string | null {
  return validatedBodyField(res, "email");
}
