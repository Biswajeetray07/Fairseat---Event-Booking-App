import { pinoHttp } from "pino-http";
import { logger } from "../lib/logger.js";

const QUIET_PATHS = new Set(["/healthz", "/metrics"]);

export const requestLogger = pinoHttp({
  logger,
  autoLogging: { ignore: (req) => QUIET_PATHS.has(req.url ?? "") },
});
