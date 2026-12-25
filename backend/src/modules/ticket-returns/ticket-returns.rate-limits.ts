import { rateLimit, signedInUser } from "../../middleware/rate-limit.middleware.js";

export const returnLimit = rateLimit({
  name: "ticket-returns:user",
  windowMs: 60 * 1000,
  max: 30,
  key: signedInUser,
});
