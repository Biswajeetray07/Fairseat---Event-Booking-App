import { rateLimit, signedInUser } from "../../middleware/rate-limit.middleware.js";

/** Each of these can ask the payment provider for a page. */
export const payLimit = rateLimit({
  name: "pay:user",
  windowMs: 60 * 1000,
  max: 30,
  key: signedInUser,
});
