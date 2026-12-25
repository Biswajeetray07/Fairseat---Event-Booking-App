import { rateLimit, signedInUser } from "../../middleware/rate-limit.middleware.js";

export const updateAccountLimit = rateLimit({
  name: "update-account:user",
  windowMs: 15 * 60 * 1000,
  max: 30,
  key: signedInUser,
});
