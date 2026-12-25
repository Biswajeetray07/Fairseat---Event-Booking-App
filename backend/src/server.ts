import { createServer } from "node:http";
import app from "./app.js";
import { env } from "./config/env.js";
import { startJobs } from "./jobs.js";
import { closeEventStreams } from "./lib/event-stream.js";
import { logger } from "./lib/logger.js";
import { prisma } from "./lib/prisma.js";
import { demoService } from "./modules/demo/demo.service.js";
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

const stopJobs = env.RUN_JOBS ? startJobs() : undefined;
// Always here and not in the worker, because it keeps the line moving every second
const stopWaitingRooms = startWaitingRooms();

/** Lets requests and jobs that are already running finish, then closes the connections. */
function shutdown(signal: NodeJS.Signals): void {
  logger.info(`${signal} received, shutting down`);
  demoService.stop();
  const jobsDone = Promise.all([stopJobs?.(), stopWaitingRooms()]);
  closeEventStreams();
  setTimeout(() => process.exit(1), SHUTDOWN_TIMEOUT_MS).unref();
  server.close(() => {
    void jobsDone.then(closeConnections).finally(() => process.exit(0));
  });
}

async function closeConnections(): Promise<void> {
  cache.close();
  pubSub.close();
  rateLimits.close();
  await prisma.$disconnect();
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
