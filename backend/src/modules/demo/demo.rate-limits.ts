import { clientIp, rateLimit } from "../../middleware/rate-limit.middleware.js";

/** The time between two runs protects the server. This only stops pointless requests. */
export const startLimit = rateLimit({
  name: "demo-start:ip",
  windowMs: 60 * 1000,
  max: 20,
  key: clientIp,
});

/** The page asks once a second. High, because many people can share one address. */
export const watchLimit = rateLimit({
  name: "demo-watch:ip",
  windowMs: 60 * 1000,
  max: 1200,
  key: clientIp,
});
