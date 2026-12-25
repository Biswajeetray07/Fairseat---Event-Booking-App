import { rateLimit, signedInUser } from "../../middleware/rate-limit.middleware.js";

/** Each of these can ask the payment provider about a payment. */
export const checkPaymentLimit = rateLimit({
  name: "check-payment:user",
  windowMs: 60 * 1000,
  max: 30,
  key: signedInUser,
});

/** Each of these can ask the payment provider for a page. */
export const payLimit = rateLimit({
  name: "pay:user",
  windowMs: 60 * 1000,
  max: 30,
  key: signedInUser,
});
