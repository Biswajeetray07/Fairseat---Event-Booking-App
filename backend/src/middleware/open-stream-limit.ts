import type { RequestHandler } from "express";
import { env } from "../config/env.js";
import { ServiceUnavailableError, TooManyRequestsError } from "../errors/app.error.js";
import { logger } from "../lib/logger.js";
import { clientIp } from "./rate-limit.middleware.js";

const RETRY_AFTER_SECONDS = 30;

interface OpenStreamLimits {
  perAddress: number;
  perServer: number;
}

/**
 * A rate limit counts how often someone connects, but a stream can stay open for hours. Without
 * this, one computer could slowly collect connections until the server has none left. Every server
 * counts its own connections, because those are what it runs out of.
 */
export function limitOpenStreams({ perAddress, perServer }: OpenStreamLimits): RequestHandler {
  const openByAddress = new Map<string, number>();
  let openCount = 0;

  return (req, res, next) => {
    // They left while the rate limit was being checked. "close" has already happened, so nothing
    // that waits for it would ever be cleaned up.
    if (res.destroyed) return;

    if (openCount >= perServer) {
      logger.warn({ openCount }, "No more live connections on this server");
      next(
        new ServiceUnavailableError(
          "Too many people are watching right now. Please try again shortly.",
          RETRY_AFTER_SECONDS,
          "TOO_MANY_STREAMS",
        ),
      );
      return;
    }

    const address = env.RATE_LIMIT_ENABLED ? clientIp(req) : null;
    if (address !== null) {
      const openHere = openByAddress.get(address) ?? 0;
      if (openHere >= perAddress) {
        next(
          new TooManyRequestsError(
            RETRY_AFTER_SECONDS,
            "Too many live pages are open on your network. Please close some and try again.",
            { code: "TOO_MANY_STREAMS" },
          ),
        );
        return;
      }
      openByAddress.set(address, openHere + 1);
    }

    openCount += 1;
    res.on("close", () => {
      openCount -= 1;
      if (address === null) return;
      const openHere = (openByAddress.get(address) ?? 1) - 1;
      if (openHere > 0) openByAddress.set(address, openHere);
      else openByAddress.delete(address);
    });
    next();
  };
}

/**
 * Shared by every kind of stream. An address can stand for a whole campus, so its limit is high.
 * Both numbers are first guesses and have not been measured.
 */
export const openStreamLimit = limitOpenStreams({ perAddress: 500, perServer: 10_000 });
