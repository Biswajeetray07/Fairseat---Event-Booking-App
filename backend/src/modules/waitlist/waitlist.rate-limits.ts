import { rateLimit, signedInUser } from "../../middleware/rate-limit.middleware.js";

/** Asking more often never gives a better place, so this only saves work. */
export const joinWaitlistLimit = rateLimit({
  name: "waitlist:user",
  windowMs: 60 * 1000,
  max: 30,
  key: signedInUser,
});
