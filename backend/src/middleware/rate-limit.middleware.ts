import type { Request, RequestHandler, Response } from "express";
import { env } from "../config/env.js";
import { TooManyRequestsError } from "../errors/app.error.js";
import { clientNetwork } from "../lib/client-network.js";
import { logger } from "../lib/logger.js";
import { waitTime } from "../lib/wait-time.js";
import { rateLimits, type RateLimit } from "../service/rate-limit/rate-limit.service.js";

/** The name is also shown in the logs. */
interface RateLimitOptions extends RateLimit {
  /** Who the request is counted against. Null means the request is not counted. */
  key: (req: Request, res: Response) => string | null;
}

export function rateLimit({ key, ...limit }: RateLimitOptions): RequestHandler {
  return async (req, res, next) => {
    const id = env.RATE_LIMIT_ENABLED ? key(req, res) : null;
    const refused = id === null ? null : await rateLimits.hit(limit, id);
    if (!refused) {
      next();
      return;
    }

    // The key can contain an email address, so only the limit's name is logged
    logger.warn({ limit: limit.name }, "Rate limit reached");
    next(
      new TooManyRequestsError(
        refused.retryAfterMs / 1000,
        `Too many requests. Please try again in ${waitTime(refused.retryAfterMs)}.`,
      ),
    );
  };
}

/** Behind a proxy this is only correct when TRUST_PROXY is set. */
export function clientIp(req: Request): string {
  return clientNetwork(req.ip ?? "unknown");
}

/** For limits per person. Only works after authenticate. */
export function signedInUser(req: Request): string | null {
  return req.user ? `user|${req.user.id}` : null;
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
