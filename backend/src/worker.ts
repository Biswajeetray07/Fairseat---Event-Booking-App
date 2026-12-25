import { startJobs } from "./jobs.js";
import { logger } from "./lib/logger.js";
import { prisma } from "./lib/prisma.js";
import { pubSub } from "./service/pubsub/pubsub.service.js";

// Runs only the background jobs, without the API. Give the API servers RUN_JOBS=false, and slow
// background work no longer takes processor time from the people who are waiting for an answer.

const SHUTDOWN_TIMEOUT_MS = 10_000;

const stopJobs = startJobs();
logger.info("Worker started");
if (!pubSub.isEnabled) {
  logger.warn("Without Redis, open seat maps do not show what this worker changes");
}

/** Lets the current work finish. Whatever is cut off is picked up again by the next worker. */
async function shutdown(signal: NodeJS.Signals): Promise<void> {
  logger.info(`${signal} received, shutting down`);
  setTimeout(() => process.exit(1), SHUTDOWN_TIMEOUT_MS).unref();
  await stopJobs();
  pubSub.close();
  await prisma.$disconnect();
  process.exit(0);
}

process.once("SIGINT", (signal) => void shutdown(signal));
process.once("SIGTERM", (signal) => void shutdown(signal));
