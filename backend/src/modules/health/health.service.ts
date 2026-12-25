import { setTimeout as sleep } from "node:timers/promises";
import { logger } from "../../lib/logger.js";
import { prisma } from "../../lib/prisma.js";
import { shareInProgress } from "../../lib/share-in-progress.js";

export interface Health {
  status: "ok" | "degraded";
  database: "up" | "busy" | "down";
}

/** Load balancers give up after a few seconds, so the answer has to be there before. */
const ANSWER_WITHIN_MS = 2000;

// While all connections are in use, the checks share one place in the queue for the next one
const askDatabase = shareInProgress(() => prisma.$queryRaw`SELECT 1`);

/**
 * In a rush, every connection can be in use for a while. That is not a reason to restart the
 * server or to send its visitors to another one, which would only be busier. So a slow answer is
 * fine, and only an error is not.
 */
export async function getHealth(): Promise<Health> {
  const stopWaiting = new AbortController();
  try {
    const database = await Promise.race([
      askDatabase("health").then(() => "up" as const),
      sleep(ANSWER_WITHIN_MS, "busy" as const, { signal: stopWaiting.signal }),
    ]);
    return { status: "ok", database };
  } catch (err) {
    logger.warn({ err }, "Database health check failed");
    return { status: "degraded", database: "down" };
  } finally {
    stopWaiting.abort();
  }
}
