import { rateLimit, signedInUser } from "../../middleware/rate-limit.middleware.js";

/** High, because every door of an event uses the organizer's account. */
export const checkInLimit = rateLimit({
  name: "check-in:user",
  windowMs: 60 * 1000,
  max: 1200,
  key: signedInUser,
});
