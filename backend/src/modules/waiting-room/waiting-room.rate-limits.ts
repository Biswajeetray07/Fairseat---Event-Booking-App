import { clientIp, rateLimit, signedInUser } from "../../middleware/rate-limit.middleware.js";

/** For joining and coming in. Asking more often never helps, so this only saves work. */
export const joinLimit = rateLimit({
  name: "waiting-room:user",
  windowMs: 60 * 1000,
  max: 30,
  key: signedInUser,
});

/** High for the same reason as the limit for the seat map: many people can share one address. */
export const streamLimit = rateLimit({
  name: "waiting-room:ip",
  windowMs: 60 * 1000,
  max: 300,
  key: clientIp,
});
