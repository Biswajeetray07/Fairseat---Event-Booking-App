import { clientIp, rateLimit, signedInUser } from "../../middleware/rate-limit.middleware.js";

/** For creating links and claiming tickets. */
export const shareLimit = rateLimit({
  name: "ticket-sharing:user",
  windowMs: 60 * 1000,
  max: 30,
  key: signedInUser,
});

/** Tokens are far too long to guess. This only saves work. */
export const previewLimit = rateLimit({
  name: "ticket-sharing:ip",
  windowMs: 60 * 1000,
  max: 120,
  key: clientIp,
});
