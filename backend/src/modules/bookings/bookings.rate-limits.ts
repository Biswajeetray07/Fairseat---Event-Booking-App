import { rateLimit, signedInUser } from "../../middleware/rate-limit.middleware.js";

/**
 * Counts per person and not per address, because many buyers can share one address. A person who
 * keeps losing seats to others needs a few tries, but not dozens a minute.
 */
export const holdLimit = rateLimit({
  name: "hold:user",
  windowMs: 60 * 1000,
  max: 30,
  key: signedInUser,
});
