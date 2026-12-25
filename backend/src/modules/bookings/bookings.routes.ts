import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { validate, validateQuery } from "../../middleware/validate.middleware.js";
import { bookingsController } from "./bookings.controller.js";
import { holdLimit } from "./bookings.rate-limits.js";
import { holdSeatsSchema, listBookingsQuerySchema } from "./bookings.validator.js";

/** /api/events/:id/holds: any signed-in user. */
export const holdsRouter = Router();

holdsRouter.post(
  "/:id/holds",
  authenticate,
  holdLimit,
  validate(holdSeatsSchema),
  bookingsController.hold,
);

/** /api/bookings: a signed-in user's own bookings. */
export const bookingsRouter = Router();

bookingsRouter.use(authenticate);

bookingsRouter.get("/", validateQuery(listBookingsQuerySchema), bookingsController.listOwn);
bookingsRouter.get("/:id", bookingsController.getOwn);
bookingsRouter.delete("/:id", bookingsController.cancel);
