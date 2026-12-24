import { createServer } from "node:http";
import app from "./app.js";
import { env } from "./config/env.js";
import { closeEventStreams } from "./lib/event-stream.js";
import { logger } from "./lib/logger.js";
import { prisma } from "./lib/prisma.js";
import { startRetentionCleanup } from "./lib/retention-cleanup.js";
import { startPaymentJobs } from "./modules/payments/payments.jobs.js";

const SHUTDOWN_TIMEOUT_MS = 10_000;

const server = createServer(app);

server.listen(env.PORT, () => {
  logger.info(`API listening on http://localhost:${env.PORT}`);
});

const stopRetentionCleanup = startRetentionCleanup();
const stopPaymentJobs = startPaymentJobs();

/** Lets requests that are already running finish, then closes the database connection. */
function shutdown(signal: NodeJS.Signals): void {
  logger.info(`${signal} received, shutting down`);
  stopRetentionCleanup();
  stopPaymentJobs();
  closeEventStreams();
  setTimeout(() => process.exit(1), SHUTDOWN_TIMEOUT_MS).unref();
  server.close(() => {
    void prisma.$disconnect().finally(() => process.exit(0));
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
