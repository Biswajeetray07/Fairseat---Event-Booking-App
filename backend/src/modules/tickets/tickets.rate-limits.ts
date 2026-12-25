import { rateLimit, signedInUser } from "../../middleware/rate-limit.middleware.js";

/** Making a PDF keeps the server busy for longer than most other requests. */
export const pdfLimit = rateLimit({
  name: "ticket-pdf:user",
  windowMs: 60 * 1000,
  max: 30,
  key: signedInUser,
});
