import { Redis, type RedisOptions } from "ioredis";
import { logger } from "./logger.js";

/** `usedFor` is shown in the logs. The connection keeps trying for as long as it is open. */
export function connectRedis(url: string, usedFor: string, options: RedisOptions = {}): Redis {
  const redis = new Redis(url, options);

  // Every failed attempt is an error, so only the first one in a row is logged
  let isDown = false;
  redis.on("error", (err: Error) => {
    if (!isDown) logger.warn({ err, usedFor }, "Redis cannot be reached. The app works without it");
    isDown = true;
  });
  redis.on("ready", () => {
    if (isDown) logger.info({ usedFor }, "Redis is back");
    isDown = false;
  });
  return redis;
}
