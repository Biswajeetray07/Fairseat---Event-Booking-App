import { createServer } from "node:http";
import app from "./app.js";
import { env } from "./config/env.js";
import { closeEventStreams } from "./lib/event-stream.js";
import { logger } from "./lib/logger.js";
import { prisma } from "./lib/prisma.js";
import { startRetentionCleanup } from "./lib/retention-cleanup.js";
import { demoService } from "./modules/demo/demo.service.js";
import { startPaymentJobs } from "./modules/payments/payments.jobs.js";
import { startReturnOffers } from "./modules/return-offers/return-offers.jobs.js";
import { startWaitingRooms } from "./modules/waiting-room/waiting-room.jobs.js";
import { cache } from "./service/cache/cache.service.js";
import { pubSub } from "./service/pubsub/pubsub.service.js";
import { rateLimits } from "./service/rate-limit/rate-limit.service.js";

const SHUTDOWN_TIMEOUT_MS = 10_000;

const server = createServer(app);
// Longer than the 60 seconds that load balancers usually keep a connection. With Node's own
// 5 seconds, a busy server can close a connection just as a request arrives on it.
server.keepAliveTimeout = 65_000;

server.listen(env.PORT, () => {
  logger.info(`API listening on http://localhost:${env.PORT}`);
});

const stopRetentionCleanup = startRetentionCleanup();
const stopPaymentJobs = startPaymentJobs();
const stopReturnOffers = startReturnOffers();
const stopWaitingRooms = startWaitingRooms();

/** Lets requests that are already running finish, then closes the connections. */
function shutdown(signal: NodeJS.Signals): void {
  logger.info(`${signal} received, shutting down`);
  stopRetentionCleanup();
  stopPaymentJobs();
  stopReturnOffers();
  demoService.stop();
  const handedOver = stopWaitingRooms();
  closeEventStreams();
  setTimeout(() => process.exit(1), SHUTDOWN_TIMEOUT_MS).unref();
  server.close(() => {
    cache.close();
    pubSub.close();
    rateLimits.close();
    void handedOver.then(() => prisma.$disconnect()).finally(() => process.exit(0));
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
