import { clientIp, rateLimit } from "../../middleware/rate-limit.middleware.js";

/**
 * High, because a whole campus or office can share one address, and because opening the map is
 * cheap when many people do it at once.
 */
export const seatMapLimit = rateLimit({
  name: "seat-map:ip",
  windowMs: 60 * 1000,
  max: 300,
  key: clientIp,
});
